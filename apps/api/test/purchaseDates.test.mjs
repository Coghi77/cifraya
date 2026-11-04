import assert from 'node:assert/strict';
import test from 'node:test';
import { purchaseDates, purchaseDateWhere } from '../dist/purchaseDates.js';

test('purchase dates include full Costa Rica day and exclude following midnight', () => {
  const { createdAt } = purchaseDateWhere({ dateFrom: '2026-11-04', dateTo: '2026-11-04' });
  const matches = value => new Date(value) >= createdAt.gte && new Date(value) < createdAt.lt;
  assert.equal(matches('2026-11-04T05:59:59.999Z'), false);
  assert.equal(matches('2026-11-04T06:00:00.000Z'), true);
  assert.equal(matches('2026-11-05T05:59:59.999Z'), true);
  assert.equal(matches('2026-11-05T06:00:00.000Z'), false);
});
test('reject malformed, impossible and reversed dates', () => {
  for (const input of [{ dateFrom: '2026-02-30' }, { dateTo: 'abc' }, { dateFrom: ['2026-11-04'] }, { dateFrom: '2026-11-05', dateTo: '2026-11-04' }]) assert.equal(purchaseDates.safeParse(input).success, false);
  assert.equal(purchaseDates.safeParse({ dateFrom: '2024-02-29' }).success, true);
});
test('empty and open-ended ranges remain supported', () => {
  assert.deepEqual(purchaseDateWhere({}), {});
  assert.deepEqual(Object.keys(purchaseDateWhere({ dateFrom: '2026-11-04' }).createdAt), ['gte']);
  assert.deepEqual(Object.keys(purchaseDateWhere({ dateTo: '2026-11-04' }).createdAt), ['lt']);
});
