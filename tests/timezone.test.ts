import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildScheduleSummary,
  convertEtToBeijing,
  getEtTimezoneMeta,
  isUsEasternDst,
} from '../src/utils/timezone.js';

test('isUsEasternDst accurately distinguishes EDT and EST', () => {
  // 2026-07-03 is in Daylight Saving Time (EDT, UTC-4)
  assert.equal(isUsEasternDst('2026-07-03'), true);
  assert.deepEqual(getEtTimezoneMeta('2026-07-03'), {
    isDst: true,
    tzAbbr: 'EDT',
    utcOffset: '-04:00',
    offsetHoursToBeijing: 12,
  });

  // 2026-11-26 (Thanksgiving) is in Standard Time (EST, UTC-5)
  assert.equal(isUsEasternDst('2026-11-26'), false);
  assert.deepEqual(getEtTimezoneMeta('2026-11-26'), {
    isDst: false,
    tzAbbr: 'EST',
    utcOffset: '-05:00',
    offsetHoursToBeijing: 13,
  });
});

test('convertEtToBeijing handles EDT, EST, next-day, and year-end rollovers', () => {
  // EDT (+12h)
  assert.deepEqual(convertEtToBeijing('2026-07-03', '09:30'), {
    date: '2026-07-03',
    time: '21:30',
    isNextDay: false,
    full: '2026-07-03 21:30',
  });
  assert.deepEqual(convertEtToBeijing('2026-07-03', '16:00'), {
    date: '2026-07-04',
    time: '04:00',
    isNextDay: true,
    full: '2026-07-04 04:00',
  });

  // EST (+13h)
  assert.deepEqual(convertEtToBeijing('2026-11-27', '13:00'), {
    date: '2026-11-28',
    time: '02:00',
    isNextDay: true,
    full: '2026-11-28 02:00',
  });

  // Year-end rollover (EST +13h on Dec 31)
  assert.deepEqual(convertEtToBeijing('2026-12-31', '16:00'), {
    date: '2027-01-01',
    time: '05:00',
    isNextDay: true,
    full: '2027-01-01 05:00',
  });
});

test('buildScheduleSummary computes schedules for FULL_CLOSE and EARLY_CLOSE', () => {
  const fullClose = buildScheduleSummary({
    date: '2026-11-26',
    type: 'FULL_CLOSE',
    regularOpenEt: '09:30',
    regularCloseEt: '16:00',
    actualCloseEt: null,
  });
  assert.equal(fullClose.etSchedule.tzAbbr, 'EST');
  assert.equal(fullClose.etSchedule.actualTrading, null);
  assert.equal(fullClose.beijingSchedule.closedRange, '2026-11-26 22:30 - 2026-11-27 05:00');

  const earlyClose = buildScheduleSummary({
    date: '2026-11-27',
    type: 'EARLY_CLOSE',
    regularOpenEt: '09:30',
    regularCloseEt: '16:00',
    actualCloseEt: '13:00',
  });
  assert.equal(earlyClose.etSchedule.actualTrading, '09:30-13:00');
  assert.equal(earlyClose.etSchedule.closedStart, '13:00');
  assert.equal(earlyClose.beijingSchedule.actualTrading, '2026-11-27 22:30 - 2026-11-28 02:00');
  assert.equal(earlyClose.beijingSchedule.closedRange, '2026-11-28 02:00 - 2026-11-28 05:00');
});
