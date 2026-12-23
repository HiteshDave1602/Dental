// Per-instance status on the Alignment Review step: 'ok' | 'check'.
// Based only on the engine's own warnings.
export function accuracyStatus(inst) {
  return inst?.warnings?.length ? 'check' : 'ok';
}
