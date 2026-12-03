// Run: node src/employee/pathfinder/exportFiles.check.js
import assert from 'node:assert/strict';
import { buildExportFiles } from './exportFiles.js';

const job = {
  artifacts: { scene: 'scan', scene_format: 'STL', composite: 'composite', instances: ['sb0', 'sb1', 'sb2'] },
  summary: { instances: [{ index: 0 }, { index: 1 }, { index: 2 }] },
  placeCorrectors: {
    instance_correctors: [
      { instance_index: 0, head_mesh_path: 'head0', mesh_path: 'corr0' },
      { instance_index: 1, mesh_path: 'corr1' }, // skipped head
    ],
  },
};

// Instance 2 has no tooth -> not exported. Instance 1 has no head -> scan body only.
assert.deepEqual(buildExportFiles(job, { 0: 14, 1: 21 }), [
  { zipPath: 'scan_and_corrector_heads/denture_scan.stl', path: 'scan' },
  { zipPath: 'scan_and_corrector_heads/tooth_14_corrector_head.stl', path: 'head0' },
  { zipPath: 'scan_bodies/tooth_14_scan_body.stl', path: 'sb0' },
  { zipPath: 'scan_bodies/tooth_21_scan_body.stl', path: 'sb1' },
]);

// No raw scan -> error, never the composite.
assert.throws(() => buildExportFiles({ ...job, artifacts: { ...job.artifacts, scene: null } }, { 0: 14 }), /denture scan is missing/);

console.log('exportFiles: ok');
