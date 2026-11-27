import type {
  CalendarAlarmConfig,
  HolidayEvent,
  LocaleDictionary,
} from '../types/holiday.js';
import {
  buildEarlyCloseEndLocation,
  buildEarlyCloseEndTitle,
  buildEventDescription,
  buildEventLocation,
  buildEventTitle,
} from '../utils/i18n.js';

const CRLF = '\r\n';
const MAX_LINE_OCTETS = 75;

const AMERICA_NEW_YORK_VTIMEZONE = [
  'BEGIN:VTIMEZONE',
  'TZID:America/New_York',
  'X-LIC-LOCATION:America/New_York',
  'BEGIN:DAYLIGHT',
  'TZOFFSETFROM:-0500',
  'TZOFFSETTO:-0400',
  'TZNAME:EDT',
  'DTSTART:19700308T020000',
  'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU',
  'END:DAYLIGHT',
  'BEGIN:STANDARD',
  'TZOFFSETFROM:-0400',
  'TZOFFSETTO:-0500',
  'TZNAME:EST',
  'DTSTART:19701101T020000',
  'RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU',
  'END:STANDARD',
  'END:VTIMEZONE',
];

/**
 * RFC 5545 文本转义。
 */
export function escapeIcsText(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

/**
 * RFC 5545 75 字节安全折行：按 UTF-8 字符边界切分，绝不截断中文等多字节字符。
 */
export function foldIcsLine(line: string): string {
  if (Buffer.byteLength(line, 'utf-8') <= MAX_LINE_OCTETS) {
    return line;
  }

  const segments: string[] = [];
  let current = '';
  let currentBytes = 0;

  for (const char of line) {
    const charBytes = Buffer.byteLength(char, 'utf-8');
    const limit = segments.length === 0 ? MAX_LINE_OCTETS : MAX_LINE_OCTETS - 1;
    if (currentBytes + charBytes > limit && current.length > 0) {
      segments.push(current);
      current = char;
      currentBytes = charBytes;
    } else {
      current += char;
      currentBytes += charBytes;
    }
  }

  if (current.length > 0) {
    segments.push(current);
  }

  return segments.join(`${CRLF} `);
}

function formatUtcTimestamp(isoTimestamp: string): string {
  const date = new Date(isoTimestamp);
  const pad2 = (n: number): string => String(n).padStart(2, '0');
  return (
    `${date.getUTCFullYear()}${pad2(date.getUTCMonth() + 1)}${pad2(date.getUTCDate())}` +
    `T${pad2(date.getUTCHours())}${pad2(date.getUTCMinutes())}${pad2(date.getUTCSeconds())}Z`
  );
}

function formatLocalDateTime(dateStr: string, timeStr: string): string {
  return `${dateStr.replace(/-/g, '')}T${timeStr.replace(/:/g, '')}00`;
}

function buildAlarmLines(triggers: string[] | undefined, description: string): string[] {
  if (!triggers || triggers.length === 0) {
    return [];
  }
  const escapedDesc = escapeIcsText(description);
  const result: string[] = [];
  for (const trigger of triggers) {
    result.push(
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      `TRIGGER:${trigger}`,
      `DESCRIPTION:${escapedDesc}`,
      'END:VALARM',
    );
  }
  return result;
}

/**
 * 生成符合 RFC 5545 规范、适配 iPhone 日历订阅的 .ics 文本：
 * - 使用带 VTIMEZONE 的单点定时节点（保留蓝色竖条、全球本地时区自动换算、绝不跨午夜拆分）；
 * - 精简 SUMMARY 防止窄屏截断，并通过 LOCATION 第二行副标题补充说明；
 * - 支持按事件类型配置 VALARM 通知提前量。
 */
export function generateIcsCalendar(params: {
  holidays: HolidayEvent[];
  locale: LocaleDictionary;
  updatedAt: string;
  yearSuffix?: number;
  alarms?: CalendarAlarmConfig;
}): string {
  const { holidays, locale, updatedAt, yearSuffix, alarms } = params;
  const calName = yearSuffix ? `${locale.calendarName} (${yearSuffix})` : locale.calendarName;
  const dtStamp = formatUtcTimestamp(updatedAt);

  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//us-stock-calendar//NYSE NASDAQ Holidays//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(calName)}`,
    `X-WR-CALDESC:${escapeIcsText(locale.calendarDescription)}`,
    'X-WR-TIMEZONE:America/New_York',
    'REFRESH-INTERVAL;VALUE=DURATION:P1D',
    'X-PUBLISHED-TTL:PT24H',
    ...AMERICA_NEW_YORK_VTIMEZONE,
  ];

  for (const event of holidays) {
    const openDt = formatLocalDateTime(event.date, event.regularOpenEt);
    const summary = buildEventTitle(event, locale);
    const location = buildEventLocation(event, locale);
    const description = buildEventDescription(event, locale);
    const primaryTriggers =
      event.type === 'EARLY_CLOSE' ? alarms?.earlyCloseOpen : alarms?.fullClose;

    // 单点开盘锚点（DTSTART = DTEND = 09:30 ET），保留蓝色竖条且绝不跨午夜拆分
    lines.push(
      'BEGIN:VEVENT',
      `UID:${event.id}@us-stock-calendar`,
      `DTSTAMP:${dtStamp}`,
      `DTSTART;TZID=America/New_York:${openDt}`,
      `DTEND;TZID=America/New_York:${openDt}`,
      `SUMMARY:${escapeIcsText(summary)}`,
      `LOCATION:${escapeIcsText(location)}`,
      `DESCRIPTION:${escapeIcsText(description)}`,
      'TRANSP:TRANSPARENT',
      'STATUS:CONFIRMED',
      'CATEGORIES:US Stock Market,Holiday',
      ...buildAlarmLines(primaryTriggers, summary),
      'END:VEVENT',
    );

    // 提前收盘日额外增加一条收盘结束时间节点（如美东 13:00 -> 北京次日 02:00）
    if (event.type === 'EARLY_CLOSE') {
      const closeEt = event.actualCloseEt ?? '13:00';
      const closeDt = formatLocalDateTime(event.date, closeEt);
      const endSummary = buildEarlyCloseEndTitle(event, locale);
      const endLocation = buildEarlyCloseEndLocation(event, locale);

      lines.push(
        'BEGIN:VEVENT',
        `UID:${event.id}-CLOSE@us-stock-calendar`,
        `DTSTAMP:${dtStamp}`,
        `DTSTART;TZID=America/New_York:${closeDt}`,
        `DTEND;TZID=America/New_York:${closeDt}`,
        `SUMMARY:${escapeIcsText(endSummary)}`,
        `LOCATION:${escapeIcsText(endLocation)}`,
        `DESCRIPTION:${escapeIcsText(description)}`,
        'TRANSP:TRANSPARENT',
        'STATUS:CONFIRMED',
        'CATEGORIES:US Stock Market,Holiday',
        ...buildAlarmLines(alarms?.earlyCloseEnd, endSummary),
        'END:VEVENT',
      );
    }
  }

  lines.push('END:VCALENDAR');

  return `${lines.map(foldIcsLine).join(CRLF)}${CRLF}`;
}
