import test from 'node:test';
import assert from 'node:assert/strict';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { HolidaySnapshot } from '../src/types/holiday.js';
import { loadLocales } from '../src/utils/i18n.js';
import { buildApiFiles } from '../src/generators/json-generator.js';
import { foldIcsLine, generateIcsCalendar } from '../src/generators/ics-generator.js';

const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const LOCALES = loadLocales(resolve(ROOT_DIR, 'locales'));

const SAMPLE_SNAPSHOT: HolidaySnapshot = {
  updatedAt: '2026-11-27T02:00:00.000Z',
  source: 'NYSE',
  years: [2026],
  holidays: [
    {
      id: '2026-11-26-THANKSGIVING',
      date: '2026-11-26',
      year: 2026,
      code: 'THANKSGIVING',
      rawName: 'Thanksgiving Day',
      type: 'FULL_CLOSE',
      market: 'NYSE/NASDAQ',
      timezone: 'America/New_York',
      isDst: false,
      regularOpenEt: '09:30',
      regularCloseEt: '16:00',
      actualCloseEt: null,
      source: 'NYSE',
    },
    {
      id: '2026-11-27-EARLY_CLOSE_BLACK_FRIDAY',
      date: '2026-11-27',
      year: 2026,
      code: 'EARLY_CLOSE_BLACK_FRIDAY',
      rawName: 'Day After Thanksgiving',
      type: 'EARLY_CLOSE',
      market: 'NYSE/NASDAQ',
      timezone: 'America/New_York',
      isDst: false,
      regularOpenEt: '09:30',
      regularCloseEt: '16:00',
      actualCloseEt: '13:00',
      source: 'NYSE',
    },
    {
      id: '2026-09-10-SPECIAL_CLOSURE',
      date: '2026-09-10',
      year: 2026,
      code: 'UNKNOWN_FUTURE_CODE',
      rawName: 'National Day of Mourning',
      type: 'FULL_CLOSE',
      market: 'NYSE/NASDAQ',
      timezone: 'America/New_York',
      isDst: true,
      regularOpenEt: '09:30',
      regularCloseEt: '16:00',
      actualCloseEt: null,
      source: 'OVERRIDE',
    },
  ],
};

test('foldIcsLine folds long UTF-8 Chinese text within 75 octets without corrupting characters', () => {
  const longLine =
    'DESCRIPTION:状态：美股提前收盘（半日市，NYSE / Nasdaq）\\n当日交易（北京 UTC+8）：2026-11-27 22:30 - 次日 02:00';
  const folded = foldIcsLine(longLine);
  const parts = folded.split('\r\n');

  assert.ok(parts.length >= 2);
  for (let i = 0; i < parts.length; i += 1) {
    assert.ok(Buffer.byteLength(parts[i], 'utf-8') <= 75, `Line ${i} exceeds 75 octets`);
    if (i > 0) {
      assert.ok(parts[i].startsWith(' '), 'Continuation line must start with single space');
    }
  }
  // Unfolding restores exact original string with zero corrupted code points
  assert.equal(folded.replace(/\r\n /g, ''), longLine);
});

test('generateIcsCalendar outputs RFC 5545 timed events, VTIMEZONE, LOCATION subtitle, and dual-timezone notes', () => {
  const zhCn = LOCALES.find((l) => l.lang === 'zh-CN');
  assert.ok(zhCn);

  const ics = generateIcsCalendar({
    holidays: SAMPLE_SNAPSHOT.holidays,
    locale: zhCn,
    updatedAt: SAMPLE_SNAPSHOT.updatedAt,
    alarms: {
      fullClose: ['-PT12H'],
      earlyCloseOpen: ['-PT30M'],
      earlyCloseEnd: ['-PT30M'],
    },
  });

  // CRLF line endings
  assert.ok(ics.includes('\r\n'));
  assert.equal(ics.replace(/\r\n/g, '').includes('\n'), false);

  const unfolded = ics.replace(/\r\n /g, '');
  assert.ok(unfolded.includes('BEGIN:VTIMEZONE'));
  assert.ok(unfolded.includes('TZID:America/New_York'));
  // Full close: single point at 09:30 ET (no cross-midnight split)
  assert.ok(unfolded.includes('UID:2026-11-26-THANKSGIVING@us-stock-calendar'));
  assert.ok(unfolded.includes('DTSTART;TZID=America/New_York:20261126T093000'));
  assert.ok(unfolded.includes('DTEND;TZID=America/New_York:20261126T093000'));
  assert.ok(unfolded.includes('SUMMARY:美股休市 · 感恩节'));
  assert.ok(unfolded.includes('LOCATION:今晚不开盘（全天休市）'));
  assert.ok(unfolded.includes('2026-11-26 22:30 - 2026-11-27 05:00'));

  // Early close: opening anchor at 09:30 ET + separate closing anchor at 13:00 ET
  assert.ok(unfolded.includes('UID:2026-11-27-EARLY_CLOSE_BLACK_FRIDAY@us-stock-calendar'));
  assert.ok(unfolded.includes('DTSTART;TZID=America/New_York:20261127T093000'));
  assert.ok(unfolded.includes('DTEND;TZID=America/New_York:20261127T093000'));
  assert.ok(unfolded.includes('SUMMARY:美股半日开盘 · 感恩节次日'));
  assert.ok(unfolded.includes('LOCATION:交易 22:30 UTC+8（开盘）'));

  assert.ok(unfolded.includes('UID:2026-11-27-EARLY_CLOSE_BLACK_FRIDAY-CLOSE@us-stock-calendar'));
  assert.ok(unfolded.includes('DTSTART;TZID=America/New_York:20261127T130000'));
  assert.ok(unfolded.includes('DTEND;TZID=America/New_York:20261127T130000'));
  assert.ok(unfolded.includes('SUMMARY:美股提前收盘 · 感恩节次日'));
  assert.ok(unfolded.includes('LOCATION:半日交易 02:00 UTC+8（收盘）'));
  assert.ok(unfolded.includes('BEGIN:VALARM\r\nACTION:DISPLAY\r\nTRIGGER:-PT12H'));
  assert.ok(unfolded.includes('BEGIN:VALARM\r\nACTION:DISPLAY\r\nTRIGGER:-PT30M'));
  assert.ok(unfolded.includes('TRANSP:TRANSPARENT'));
});

test('buildApiFiles generates multi-language index, yearly, and all JSON with graceful fallback', () => {
  const files = buildApiFiles(SAMPLE_SNAPSHOT, LOCALES);
  assert.ok(files['api/index.json']);
  assert.ok(files['api/en-US/2026.json']);
  assert.ok(files['api/zh-CN/2026.json']);
  assert.ok(files['api/zh-TW/2026.json']);
  assert.ok(files['api/zh-CN/all.json']);

  const zhTw2026 = JSON.parse(files['api/zh-TW/2026.json']) as {
    holidays: Array<{ code: string; name: string; title: string }>;
  };
  const thanksgiving = zhTw2026.holidays.find((h) => h.code === 'THANKSGIVING');
  assert.equal(thanksgiving?.name, '感恩節');
  assert.equal(thanksgiving?.title, '美股休市 · 感恩節');

  // Unknown future code gracefully falls back to official rawName
  const unknown = zhTw2026.holidays.find((h) => h.code === 'UNKNOWN_FUTURE_CODE');
  assert.equal(unknown?.name, 'National Day of Mourning');
});
