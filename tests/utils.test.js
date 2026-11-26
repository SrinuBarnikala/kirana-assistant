import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatDateTimeTe } from '../js/utils.js';

test('past-bill time uses a 12-hour clock with AM/PM', () => {
  const at = (h, m) => formatDateTimeTe(new Date(2026, 10, 26, h, m).toISOString());
  assert.equal(at(16, 25), '26/11/2026 4:25 PM');
  assert.equal(at(0, 5), '26/11/2026 12:05 AM');
  assert.equal(at(12, 0), '26/11/2026 12:00 PM');
  assert.equal(at(9, 7), '26/11/2026 9:07 AM');
  assert.equal(at(23, 59), '26/11/2026 11:59 PM');
  assert.equal(formatDateTimeTe('not a date'), '');
});
