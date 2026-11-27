import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateGoodFriday,
  generateStandardUsMarketHolidays,
  normalizeHolidayCode,
  validateYearlyHolidays,
} from '../src/utils/holiday-rules.js';

test('calculateGoodFriday computes accurate dates across years', () => {
  assert.equal(calculateGoodFriday(2025), '2025-04-18');
  assert.equal(calculateGoodFriday(2026), '2026-04-03');
  assert.equal(calculateGoodFriday(2027), '2027-03-26');
  assert.equal(calculateGoodFriday(2028), '2028-04-14');
});

test('generateStandardUsMarketHolidays applies observed and early-close rules accurately', () => {
  // 2026: July 4 is Saturday -> observed on Friday 2026-07-03 (FULL_CLOSE, no July 3 early close)
  // Dec 24 is Thursday -> EARLY_CLOSE; Dec 25 is Friday -> FULL_CLOSE
  const holidays2026 = generateStandardUsMarketHolidays(2026);
  const validation2026 = validateYearlyHolidays(2026, holidays2026);
  assert.equal(validation2026.valid, true, validation2026.errors.join('; '));

  const jul3 = holidays2026.find((h) => h.date === '2026-07-03');
  assert.equal(jul3?.code, 'INDEPENDENCE_DAY');
  assert.equal(jul3?.type, 'FULL_CLOSE');

  const dec24 = holidays2026.find((h) => h.date === '2026-12-24');
  assert.equal(dec24?.code, 'EARLY_CLOSE_CHRISTMAS_EVE');
  assert.equal(dec24?.type, 'EARLY_CLOSE');
  assert.equal(dec24?.actualCloseEt, '13:00');

  // 2027: July 4 is Sunday -> observed on Monday 2027-07-05
  const holidays2027 = generateStandardUsMarketHolidays(2027);
  const jul5 = holidays2027.find((h) => h.date === '2027-07-05');
  assert.equal(jul5?.code, 'INDEPENDENCE_DAY');
  assert.equal(jul5?.type, 'FULL_CLOSE');
});

test('normalizeHolidayCode maps official names and falls back to SPECIAL_CLOSURE', () => {
  assert.equal(normalizeHolidayCode("Washington's Birthday", 'FULL_CLOSE'), 'PRESIDENTS_DAY');
  assert.equal(normalizeHolidayCode('Day After Thanksgiving', 'EARLY_CLOSE'), 'EARLY_CLOSE_BLACK_FRIDAY');
  assert.equal(normalizeHolidayCode('National Day of Mourning', 'FULL_CLOSE'), 'SPECIAL_CLOSURE');
});

test('validateYearlyHolidays triggers circuit breaker on empty or corrupt lists', () => {
  const res = validateYearlyHolidays(2026, []);
  assert.equal(res.valid, false);
  assert.ok(res.errors.length > 0);
});
