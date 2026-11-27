import type { BeijingSchedule, EtSchedule, HolidayEvent } from '../types/holiday.js';

export interface EtTimezoneMeta {
  isDst: boolean;
  tzAbbr: 'EDT' | 'EST';
  utcOffset: '-04:00' | '-05:00';
  offsetHoursToBeijing: 12 | 13;
}

export interface ConvertedBeijingTime {
  date: string;
  time: string;
  isNextDay: boolean;
  full: string;
}

const etOffsetFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  timeZoneName: 'shortOffset',
});

function pad2(num: number): string {
  return String(num).padStart(2, '0');
}

function parseDateParts(dateStr: string): [number, number, number] {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!match) {
    throw new Error(`Invalid date format (expected YYYY-MM-DD): ${dateStr}`);
  }
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function parseTimeParts(timeStr: string): [number, number] {
  const match = /^(\d{2}):(\d{2})$/.exec(timeStr);
  if (!match) {
    throw new Error(`Invalid time format (expected HH:MM): ${timeStr}`);
  }
  return [Number(match[1]), Number(match[2])];
}

/**
 * 判定指定美东日期（YYYY-MM-DD）是否处于夏令时（EDT, UTC-4）。
 * 取当日 UTC 17:00（美东中午 12:00/13:00），规避夏冬令时切换凌晨边界。
 */
export function isUsEasternDst(dateStr: string): boolean {
  const [year, month, day] = parseDateParts(dateStr);
  const probeUtc = new Date(Date.UTC(year, month - 1, day, 17, 0, 0));
  const tzPart = etOffsetFormatter
    .formatToParts(probeUtc)
    .find((part) => part.type === 'timeZoneName')?.value;

  if (tzPart === 'GMT-4') {
    return true;
  }
  if (tzPart === 'GMT-5') {
    return false;
  }
  throw new Error(`Unexpected America/New_York offset "${tzPart}" for date ${dateStr}`);
}

export function getEtTimezoneMeta(dateStr: string): EtTimezoneMeta {
  const isDst = isUsEasternDst(dateStr);
  return isDst
    ? { isDst: true, tzAbbr: 'EDT', utcOffset: '-04:00', offsetHoursToBeijing: 12 }
    : { isDst: false, tzAbbr: 'EST', utcOffset: '-05:00', offsetHoursToBeijing: 13 };
}

/**
 * 将美东日期+时间精确换算为北京时间（UTC+8），完全不依赖运行主机本地时区。
 */
export function convertEtToBeijing(dateStr: string, timeEt: string): ConvertedBeijingTime {
  const [year, month, day] = parseDateParts(dateStr);
  const [hour, minute] = parseTimeParts(timeEt);
  const { offsetHoursToBeijing } = getEtTimezoneMeta(dateStr);

  const targetMs =
    Date.UTC(year, month - 1, day, hour, minute, 0) + offsetHoursToBeijing * 3600_000;
  const target = new Date(targetMs);

  const bjDate = `${target.getUTCFullYear()}-${pad2(target.getUTCMonth() + 1)}-${pad2(target.getUTCDate())}`;
  const bjTime = `${pad2(target.getUTCHours())}:${pad2(target.getUTCMinutes())}`;

  return {
    date: bjDate,
    time: bjTime,
    isNextDay: bjDate !== dateStr,
    full: `${bjDate} ${bjTime}`,
  };
}

/**
 * 为事件构建美东与北京时间对照表（供 JSON API 与 .ics 备注复用）。
 */
export function buildScheduleSummary(
  event: Pick<HolidayEvent, 'date' | 'type' | 'regularOpenEt' | 'regularCloseEt' | 'actualCloseEt'>,
): { etSchedule: EtSchedule; beijingSchedule: BeijingSchedule } {
  const tzMeta = getEtTimezoneMeta(event.date);

  if (event.type === 'EARLY_CLOSE') {
    const closeEt = event.actualCloseEt ?? '13:00';
    const tradingStartBj = convertEtToBeijing(event.date, event.regularOpenEt);
    const tradingEndBj = convertEtToBeijing(event.date, closeEt);
    const closedEndBj = convertEtToBeijing(event.date, event.regularCloseEt);

    return {
      etSchedule: {
        tzAbbr: tzMeta.tzAbbr,
        utcOffset: tzMeta.utcOffset,
        closedStart: closeEt,
        closedEnd: event.regularCloseEt,
        actualTrading: `${event.regularOpenEt}-${closeEt}`,
      },
      beijingSchedule: {
        tzAbbr: 'UTC+8',
        closedRange: `${tradingEndBj.full} - ${closedEndBj.full}`,
        actualTrading: `${tradingStartBj.full} - ${tradingEndBj.full}`,
      },
    };
  }

  const closedStartBj = convertEtToBeijing(event.date, event.regularOpenEt);
  const closedEndBj = convertEtToBeijing(event.date, event.regularCloseEt);

  return {
    etSchedule: {
      tzAbbr: tzMeta.tzAbbr,
      utcOffset: tzMeta.utcOffset,
      closedStart: event.regularOpenEt,
      closedEnd: event.regularCloseEt,
      actualTrading: null,
    },
    beijingSchedule: {
      tzAbbr: 'UTC+8',
      closedRange: `${closedStartBj.full} - ${closedEndBj.full}`,
      actualTrading: null,
    },
  };
}
