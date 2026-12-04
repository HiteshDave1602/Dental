// Per-instance alignment accuracy, shown on the Alignment Review step.
// fitness (0–1): share of the scan-body model matched to the scan, higher = better.
// rmse (mm): mean distance of the matched points, lower = better.

// PLACEHOLDER values — confirm with the engine team before release.
export const ACCURACY_THRESHOLDS = {
  good:   { minFitness: 0.95, maxRmse: 0.05 },
  review: { minFitness: 0.85, maxRmse: 0.10 },
};

const meets = (inst, t) => inst.fitness >= t.minFitness && inst.rmse <= t.maxRmse;

// 'good' | 'review' | 'poor' | 'unknown' (no measurements, e.g. not passed through).
// Any warning caps an otherwise good instance at 'review'; it never improves a poor one.
export function accuracyStatus(inst) {
  if (typeof inst?.fitness !== 'number' || typeof inst?.rmse !== 'number') {
    return inst?.warnings?.length ? 'review' : 'unknown';
  }
  if (!meets(inst, ACCURACY_THRESHOLDS.review)) return 'poor';
  if (inst.warnings?.length || !meets(inst, ACCURACY_THRESHOLDS.good)) return 'review';
  return 'good';
}
