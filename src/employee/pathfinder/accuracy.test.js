// Run: node --test src/employee/pathfinder/accuracy.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accuracyStatus } from './accuracy.js';

test('no engine warning is ok', () => {
  assert.equal(accuracyStatus({ index: 1, warnings: [] }), 'ok');
  assert.equal(accuracyStatus({ index: 1 }), 'ok');
});

test('any engine warning asks for a check', () => {
  assert.equal(accuracyStatus({ index: 1, warnings: [{ code: 'manually_placed', message: 'm' }] }), 'check');
  assert.equal(accuracyStatus({ index: 1, warnings: [{ code: 'something_new' }] }), 'check');
});
