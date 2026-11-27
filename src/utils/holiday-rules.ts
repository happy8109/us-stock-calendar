import type { ClosureType, HolidayEvent } from '../types/holiday.js';
import { isUsEasternDst } from './timezone.js';

const REGULAR_OPEN_ET = '09:30';
const REGULAR_CLOSE_ET = '16:00';
const DEFAULT_EARLY_CLOSE_ET = '13:00';

const CODE_MATCHERS: ReadonlyArray<{ pattern: RegExp; code: string; type?: ClosureType }> = [
  { pattern: /new\s*year/i, code: 'NEW_YEARS_DAY' },
  { pattern: /martin\s*luther\s*king|mlk/i, code: 'MLK_DAY' },
  { pattern: /washington|president/i, code: 'PRESIDENTS_DAY' },
  { pattern: /good\s*friday/i, code: 'GOOD_FRIDAY' },
  { pattern: /memorial\s*day/i, code: 'MEMORIAL_DAY' },
  { pattern: /juneteenth/i, code: 'JUNETEENTH' },
  { pattern: /day\s*before\s*independence|independence\s*day\s*eve/i, code: 'EARLY_CLOSE_INDEPENDENCE_EVE', type: 'EARLY_CLOSE' },
  { pattern: /independence\s*day/i, code: 'INDEPENDENCE_DAY' },
  { pattern: /labor\s*day/i, code: 'LABOR_DAY' },
  { pattern: /day\s*after\s*thanksgiving|black\s*friday/i, code: 'EARLY_CLOSE_BLACK_FRIDAY', type: 'EARLY_CLOSE' },
  { pattern: /thanksgiving/i, code: 'THANKSGIVING' },
  { pattern: /christmas\s*eve/i, code: 'EARLY_CLOSE_CHRISTMAS_EVE', type: 'EARLY_CLOSE' },
  { pattern: /christmas/i, code: 'CHRISTMAS' },
];

function pad2(num: number): string {
  return String(num).padStart(2, '0');
}

function formatUtcDate(date: Date): string {
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
}

function makeUtcDate(year: number, month: number, day: number): Date {
  return new Date(Date.UTC(year, month - 1, day));
}

function getNthWeekdayOfMonth(year: number, month: number, weekday: number, nth: number): Date {
  const firstDay = makeUtcDate(year, month, 1);
  const offset = (weekday - firstDay.getUTCDay() + 7) % 7;
  return makeUtcDate(year, month, 1 + offset + (nth - 1) * 7);
}

function getLastWeekdayOfMonth(year: number, month: number, weekday: number): Date {
  const lastDay = makeUtcDate(year, month + 1, 0);
  const offset = (lastDay.getUTCDay() - weekday + 7) % 7;
  return makeUtcDate(year, month, lastDay.getUTCDate() - offset);
}

/**
 * 将固定日期节假日按美股规则调休：周六提前至周五，周日顺延至周一。
 */
function observeFixedHoliday(year: number, month: number, day: number): Date {
  const base = makeUtcDate(year, month, day);
  const dow = base.getUTCDay();
  if (dow === 6) {
    return makeUtcDate(year, month, day - 1);
  }
  if (dow === 0) {
    return makeUtcDate(year, month, day + 1);
  }
  return base;
}

/**
 * Anonymous Gregorian Computus 算法计算耶稣受难日（复活节前 2 天）。
 */
export function calculateGoodFriday(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;

  const easterUtc = makeUtcDate(year, month, day);
  const goodFridayUtc = new Date(easterUtc.getTime() - 2 * 86_400_000);
  return formatUtcDate(goodFridayUtc);
}

/**
 * 将交易所原始英文事件名称归一化为标准事件 Code。
 */
export function normalizeHolidayCode(rawName: string, type: ClosureType): string {
  const cleaned = rawName.trim();
  for (const matcher of CODE_MATCHERS) {
    if (matcher.pattern.test(cleaned)) {
      if (type === 'EARLY_CLOSE' && matcher.code === 'INDEPENDENCE_DAY') {
        return 'EARLY_CLOSE_INDEPENDENCE_EVE';
      }
      if (type === 'EARLY_CLOSE' && matcher.code === 'THANKSGIVING') {
        return 'EARLY_CLOSE_BLACK_FRIDAY';
      }
      if (type === 'EARLY_CLOSE' && matcher.code === 'CHRISTMAS') {
        return 'EARLY_CLOSE_CHRISTMAS_EVE';
      }
      return matcher.code;
    }
  }
  return 'SPECIAL_CLOSURE';
}

export function buildHolidayEvent(params: {
  date: string;
  code: string;
  rawName: string;
  type: ClosureType;
  actualCloseEt?: string | null;
  source: string;
}): HolidayEvent {
  const year = Number(params.date.slice(0, 4));
  const actualCloseEt =
    params.type === 'EARLY_CLOSE' ? (params.actualCloseEt ?? DEFAULT_EARLY_CLOSE_ET) : null;

  return {
    id: `${params.date}-${params.code}`,
    date: params.date,
    year,
    code: params.code,
    rawName: params.rawName.trim(),
    type: params.type,
    market: 'NYSE/NASDAQ',
    timezone: 'America/New_York',
    isDst: isUsEasternDst(params.date),
    regularOpenEt: REGULAR_OPEN_ET,
    regularCloseEt: REGULAR_CLOSE_ET,
    actualCloseEt,
    source: params.source,
  };
}

/**
 * 按 NYSE Rule 7.2 生成指定年份的标准美股休市与常规提前收盘列表（用于规则校验与兜底）。
 */
export function generateStandardUsMarketHolidays(
  year: number,
  source = 'RULE_FALLBACK',
): HolidayEvent[] {
  const events: HolidayEvent[] = [];

  // 1. New Year's Day（若元旦在周六，按 NYSE 规则前一年 12/31 不休市，当年亦无调休）
  const jan1 = makeUtcDate(year, 1, 1);
  if (jan1.getUTCDay() !== 6) {
    events.push(
      buildHolidayEvent({
        date: formatUtcDate(observeFixedHoliday(year, 1, 1)),
        code: 'NEW_YEARS_DAY',
        rawName: "New Year's Day",
        type: 'FULL_CLOSE',
        source,
      }),
    );
  }

  // 2. Martin Luther King, Jr. Day（1 月第 3 个周一）
  events.push(
    buildHolidayEvent({
      date: formatUtcDate(getNthWeekdayOfMonth(year, 1, 1, 3)),
      code: 'MLK_DAY',
      rawName: 'Martin Luther King, Jr. Day',
      type: 'FULL_CLOSE',
      source,
    }),
  );

  // 3. Washington's Birthday / Presidents' Day（2 月第 3 个周一）
  events.push(
    buildHolidayEvent({
      date: formatUtcDate(getNthWeekdayOfMonth(year, 2, 1, 3)),
      code: 'PRESIDENTS_DAY',
      rawName: "Washington's Birthday",
      type: 'FULL_CLOSE',
      source,
    }),
  );

  // 4. Good Friday（复活节前周五）
  events.push(
    buildHolidayEvent({
      date: calculateGoodFriday(year),
      code: 'GOOD_FRIDAY',
      rawName: 'Good Friday',
      type: 'FULL_CLOSE',
      source,
    }),
  );

  // 5. Memorial Day（5 月最后一个周一）
  events.push(
    buildHolidayEvent({
      date: formatUtcDate(getLastWeekdayOfMonth(year, 5, 1)),
      code: 'MEMORIAL_DAY',
      rawName: 'Memorial Day',
      type: 'FULL_CLOSE',
      source,
    }),
  );

  // 6. Juneteenth National Independence Day（2022 起施行，6/19 调休）
  if (year >= 2022) {
    events.push(
      buildHolidayEvent({
        date: formatUtcDate(observeFixedHoliday(year, 6, 19)),
        code: 'JUNETEENTH',
        rawName: 'Juneteenth National Independence Day',
        type: 'FULL_CLOSE',
        source,
      }),
    );
  }

  // 7. Independence Day（7/4 调休）与独立日前夕提前收盘（仅当 7/4 为周二至周五时，7/3 提前收盘）
  const jul4 = makeUtcDate(year, 7, 4);
  const jul4Dow = jul4.getUTCDay();
  if (jul4Dow >= 2 && jul4Dow <= 5) {
    events.push(
      buildHolidayEvent({
        date: formatUtcDate(makeUtcDate(year, 7, 3)),
        code: 'EARLY_CLOSE_INDEPENDENCE_EVE',
        rawName: 'Independence Day Eve',
        type: 'EARLY_CLOSE',
        actualCloseEt: DEFAULT_EARLY_CLOSE_ET,
        source,
      }),
    );
  }
  events.push(
    buildHolidayEvent({
      date: formatUtcDate(observeFixedHoliday(year, 7, 4)),
      code: 'INDEPENDENCE_DAY',
      rawName: 'Independence Day',
      type: 'FULL_CLOSE',
      source,
    }),
  );

  // 8. Labor Day（9 月第 1 个周一）
  events.push(
    buildHolidayEvent({
      date: formatUtcDate(getNthWeekdayOfMonth(year, 9, 1, 1)),
      code: 'LABOR_DAY',
      rawName: 'Labor Day',
      type: 'FULL_CLOSE',
      source,
    }),
  );

  // 9. Thanksgiving Day（11 月第 4 个周四）+ 次日黑色星期五提前收盘
  const thanksgiving = getNthWeekdayOfMonth(year, 11, 4, 4);
  const blackFriday = new Date(thanksgiving.getTime() + 86_400_000);
  events.push(
    buildHolidayEvent({
      date: formatUtcDate(thanksgiving),
      code: 'THANKSGIVING',
      rawName: 'Thanksgiving Day',
      type: 'FULL_CLOSE',
      source,
    }),
  );
  events.push(
    buildHolidayEvent({
      date: formatUtcDate(blackFriday),
      code: 'EARLY_CLOSE_BLACK_FRIDAY',
      rawName: 'Day After Thanksgiving',
      type: 'EARLY_CLOSE',
      actualCloseEt: DEFAULT_EARLY_CLOSE_ET,
      source,
    }),
  );

  // 10. Christmas Eve（仅当 12/24 为周一至周四时提前收盘）+ Christmas Day（12/25 调休）
  const dec24 = makeUtcDate(year, 12, 24);
  const dec24Dow = dec24.getUTCDay();
  if (dec24Dow >= 1 && dec24Dow <= 4) {
    events.push(
      buildHolidayEvent({
        date: formatUtcDate(dec24),
        code: 'EARLY_CLOSE_CHRISTMAS_EVE',
        rawName: 'Christmas Eve',
        type: 'EARLY_CLOSE',
        actualCloseEt: DEFAULT_EARLY_CLOSE_ET,
        source,
      }),
    );
  }
  events.push(
    buildHolidayEvent({
      date: formatUtcDate(observeFixedHoliday(year, 12, 25)),
      code: 'CHRISTMAS',
      rawName: 'Christmas Day',
      type: 'FULL_CLOSE',
      source,
    }),
  );

  return events.sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * 年度数据合理性熔断校验：防止官网改版或解析故障导致异常空数据污染线上快照。
 */
export function validateYearlyHolidays(
  year: number,
  holidays: HolidayEvent[],
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  const seenIds = new Set<string>();
  const seenDates = new Set<string>();
  let fullCloseCount = 0;

  for (const item of holidays) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(item.date)) {
      errors.push(`Invalid date format: ${item.date}`);
      continue;
    }
    if (item.year !== year || !item.date.startsWith(`${year}-`)) {
      errors.push(`Date ${item.date} does not match year ${year}`);
    }
    if (seenIds.has(item.id)) {
      errors.push(`Duplicate holiday id: ${item.id}`);
    }
    seenIds.add(item.id);

    if (seenDates.has(item.date)) {
      errors.push(`Duplicate holiday date in year ${year}: ${item.date}`);
    }
    seenDates.add(item.date);

    if (item.type === 'FULL_CLOSE') {
      fullCloseCount += 1;
    }
  }

  // NYSE 正常年份至少有 9 个全天休市日（元旦在周六时为 9 个，否则至少 10 个）
  if (fullCloseCount < 9) {
    errors.push(`Year ${year} has only ${fullCloseCount} FULL_CLOSE days (expected >= 9)`);
  }

  return { valid: errors.length === 0, errors };
}
