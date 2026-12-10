// Persistent cache for the 3D meshes the review workflow displays and exports:
// the patient scan plus every engine artifact (scan bodies, analogs,
// correctors, composites).
//
// Without it the viewer downloaded each file again at every step and after
// every refresh — tens of MB per case, each time. Now a file is downloaded
// once; after that the browser only asks the server whether it changed
// (If-None-Match → empty 304) and uses its own copy.
//
// The ETag the server sends is the SHA-256 of the file's bytes. Two
// consequences:
//   * files the engine rewrites in place under the same name (scan-body swap,
//     analog rotation) get a new tag, so a stale copy is never shown;
//   * the scan a dentist uploads is put in the cache up front with the hash
//     computed here, so the server answers 304 and that scan is never
//     downloaded back at all (seedUploadedScan).
//
// URLs carry a short-lived signature (`exp`, `sig`) that changes over time;
// entries are keyed on the URL without it.
//
// These are patient scans in the browser's storage, so the cache is bounded:
//   * cleared on explicit logout, and whenever a different user logs in;
//   * entries unused for MAX_AGE_MS are dropped;
//   * total size is capped at MAX_TOTAL_BYTES, least recently used first.
// Any storage failure (quota, private mode, no IndexedDB) falls back to a
// plain download — the cache is an optimisation, never a dependency.

const DB_NAME = 'mpf-mesh-cache';
const DB_VERSION = 1;
const META = 'meta';   // { key, etag, size, lastUsed } — small, scanned when pruning
const DATA = 'data';   // { key, bytes } — only read on a hit
const OWNER_KEY = 'mpf-mesh-cache-owner';
const MAX_TOTAL_BYTES = 1024 * 1024 * 1024; // 1 GB
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000; // 7 days unused

const SIGNATURE_PARAMS = new Set(['exp', 'sig']);
const inFlight = new Map();
let dbPromise = null;

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(META)) db.createObjectStore(META, { keyPath: 'key' });
      if (!db.objectStoreNames.contains(DATA)) db.createObjectStore(DATA, { keyPath: 'key' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('IndexedDB blocked'));
  }).catch((err) => {
    dbPromise = null;
    throw err;
  });
  return dbPromise;
}

function done(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

function req(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/**
 * The cache key for a mesh URL: its path from `/user/` on (so the dev proxy
 * prefix and the API host don't matter) plus its query minus the signature.
 * `?v=` cache-busters are kept — they are part of the file's identity.
 */
export function cacheKeyFor(url) {
  const parsed = new URL(url, window.location.origin);
  const at = parsed.pathname.indexOf('/user/');
  const path = at >= 0 ? parsed.pathname.slice(at) : parsed.pathname;
  const params = [...parsed.searchParams.entries()]
    .filter(([k]) => !SIGNATURE_PARAMS.has(k))
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const query = params.map(([k, v]) => `${k}=${v}`).join('&');
  return query ? `${path}?${query}` : path;
}

async function readEntry(key) {
  const db = await openDb();
  const tx = db.transaction([META, DATA], 'readonly');
  const [meta, data] = await Promise.all([
    req(tx.objectStore(META).get(key)),
    req(tx.objectStore(DATA).get(key)),
  ]);
  if (!meta || !data) return null;
  return { etag: meta.etag, bytes: data.bytes };
}

async function writeEntry(key, etag, bytes) {
  const db = await openDb();
  const tx = db.transaction([META, DATA], 'readwrite');
  tx.objectStore(META).put({ key, etag, size: bytes.byteLength, lastUsed: Date.now() });
  tx.objectStore(DATA).put({ key, bytes });
  await done(tx);
  prune().catch(() => {});
}

async function touch(key) {
  const db = await openDb();
  const tx = db.transaction(META, 'readwrite');
  const store = tx.objectStore(META);
  const meta = await req(store.get(key));
  if (meta) store.put({ ...meta, lastUsed: Date.now() });
  await done(tx);
}

async function prune() {
  const db = await openDb();
  const metas = await req(db.transaction(META, 'readonly').objectStore(META).getAll());
  const now = Date.now();
  const drop = new Set(metas.filter((m) => now - m.lastUsed > MAX_AGE_MS).map((m) => m.key));
  let total = metas.filter((m) => !drop.has(m.key)).reduce((s, m) => s + m.size, 0);
  for (const m of [...metas].sort((a, b) => a.lastUsed - b.lastUsed)) {
    if (total <= MAX_TOTAL_BYTES) break;
    if (drop.has(m.key)) continue;
    drop.add(m.key);
    total -= m.size;
  }
  if (!drop.size) return;
  const tx = db.transaction([META, DATA], 'readwrite');
  for (const key of drop) {
    tx.objectStore(META).delete(key);
    tx.objectStore(DATA).delete(key);
  }
  await done(tx);
}

async function load(url, headers) {
  const key = cacheKeyFor(url);
  const cached = await readEntry(key).catch(() => null);
  const requestHeaders = { ...headers };
  if (cached?.etag) requestHeaders['If-None-Match'] = cached.etag;

  let res;
  try {
    // no-store: this module is the cache. Leaving the browser's HTTP cache in
    // the loop would turn the server's 304 into a 200 we cannot tell apart.
    res = await fetch(url, { headers: requestHeaders, cache: 'no-store' });
  } catch (err) {
    if (cached) return cached.bytes; // offline or server unreachable: show what we have
    throw err;
  }
  if (res.status === 304 && cached) {
    touch(key).catch(() => {});
    return cached.bytes;
  }
  if (!res.ok) throw new Error(`Failed to fetch ${url}: ${res.status}`);
  const bytes = await res.arrayBuffer();
  const etag = res.headers.get('ETag');
  if (etag) writeEntry(key, etag, bytes).catch(() => {});
  return bytes;
}

/**
 * Fetch a mesh's bytes, from the local cache when the server confirms the copy
 * is current. Concurrent calls for the same file share one request.
 * The returned ArrayBuffer is shared between callers: parse it, don't mutate it.
 */
export function fetchMesh(url, { headers = {} } = {}) {
  const key = cacheKeyFor(url);
  if (inFlight.has(key)) return inFlight.get(key);
  const promise = load(url, headers).finally(() => inFlight.delete(key));
  inFlight.set(key, promise);
  return promise;
}

async function sha256Tag(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `"sha256-${hex}"`;
}

/**
 * Put the scan the dentist just uploaded into the cache, tagged with the same
 * content hash the server uses — so the viewer's request for the scan gets a
 * 304 and the file is never downloaded back. Best-effort and fire-and-forget.
 */
export async function seedUploadedScan(caseId, file) {
  if (!caseId || !file) return;
  try {
    const bytes = await file.arrayBuffer();
    if (bytes.byteLength > MAX_TOTAL_BYTES) return;
    await writeEntry(`/user/cases/${caseId}/scan`, await sha256Tag(bytes), bytes);
  } catch {
    // No crypto.subtle (insecure context), quota, private mode: the scan is
    // simply downloaded on first view instead.
  }
}

/** Remove every cached mesh. Called on logout. */
export async function clearMeshCache() {
  try {
    const db = await openDb();
    const tx = db.transaction([META, DATA], 'readwrite');
    tx.objectStore(META).clear();
    tx.objectStore(DATA).clear();
    await done(tx);
  } catch {
    // Nothing cached, or storage unavailable — nothing to clear.
  }
}

/**
 * Bind the cache to the logged-in user. A different user on the same browser
 * (a shared clinic machine) starts with an empty cache, never the previous
 * user's patient scans. Only a hash of the identity is stored.
 */
export async function setMeshCacheOwner(identity) {
  if (!identity) return;
  try {
    const owner = await sha256Tag(new TextEncoder().encode(String(identity).toLowerCase()));
    if (localStorage.getItem(OWNER_KEY) !== owner) {
      await clearMeshCache();
      localStorage.setItem(OWNER_KEY, owner);
    }
  } catch {
    await clearMeshCache();
  }
}
