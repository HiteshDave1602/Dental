// Run: node --test src/employee/pathfinder/accuracy.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accuracyStatus } from './accuracy.js';

test('accuracyStatus', () => {
  assert.equal(accuracyStatus({ fitness: 0.97, rmse: 0.05 }), 'good');
  assert.equal(accuracyStatus({ fitness: 0.97, rmse: 0.05, warnings: [{ code: 'x', message: 'm' }] }), 'review');
  assert.equal(accuracyStatus({ fitness: 0.90, rmse: 0.04 }), 'review');
  assert.equal(accuracyStatus({ fitness: 0.97, rmse: 0.08 }), 'review');
  assert.equal(accuracyStatus({ fitness: 0.50, rmse: 0.09, warnings: [{ code: 'manually_placed' }] }), 'poor');
  assert.equal(accuracyStatus({ fitness: 0.97, rmse: 0.11 }), 'poor');
  assert.equal(accuracyStatus({ index: 1 }), 'unknown');
  assert.equal(accuracyStatus({ index: 1, warnings: [{ code: 'x' }] }), 'review');
});
