// The files that go into the "Download All Results" ZIP (the PDF report is
// added separately). Kept free of React so it can be checked with plain Node:
//   node src/employee/pathfinder/exportFiles.check.js
//
// Layout:
//   scan_and_corrector_heads/denture_scan.<ext>
//   scan_and_corrector_heads/tooth_<N>_corrector_head.stl
//   scan_bodies/tooth_<N>_scan_body.stl
//
// `job` must already be scoped to the assigned teeth; only instances that have
// a tooth number in `toothInstanceMap` (instance index -> tooth number) are
// exported. Returns [{ zipPath, path }], where `path` is the backend artifact
// path (resolve it to a URL before fetching).
export function buildExportFiles(job, toothInstanceMap) {
  const scene = job?.artifacts?.scene;
  // Never fall back to `artifacts.composite`: it is processed output, not the
  // original scan this folder promises.
  if (!scene) throw new Error('The original denture scan is missing from this case.');

  const ext = String(job.artifacts.scene_format || 'ply').toLowerCase();
  const files = [{ zipPath: `scan_and_corrector_heads/denture_scan.${ext}`, path: scene }];

  for (const c of job.placeCorrectors?.instance_correctors ?? []) {
    const tooth = toothInstanceMap[c.instance_index];
    // No head = the engine skipped this tooth; the PDF says why.
    if (tooth === undefined || !c.head_mesh_path) continue;
    files.push({ zipPath: `scan_and_corrector_heads/tooth_${tooth}_corrector_head.stl`, path: c.head_mesh_path });
  }

  const instancePaths = job.artifacts.instances ?? [];
  instancePaths.forEach((path, i) => {
    const idx = job.summary?.instances?.[i]?.index ?? i;
    const tooth = toothInstanceMap[idx];
    if (tooth === undefined || !path) return;
    files.push({ zipPath: `scan_bodies/tooth_${tooth}_scan_body.stl`, path });
  });

  return files;
}
