import type { HolidayEvent, LocaleDictionary } from '../types/holiday.js';
import {
  buildEventDescription,
  buildEventLocation,
  buildEventTitle,
} from '../utils/i18n.js';

const CRLF = '\r\n';
const MAX_LINE_OCTETS = 75;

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

function formatIcsDate(dateStr: string): string {
  return dateStr.replace(/-/g, '');
}

/**
 * RFC 5545 全天事件的 DTEND 为独占次日日期（YYYYMMDD）。
 */
function formatNextIcsDate(dateStr: string): string {
  const [year, month, day] = dateStr.split('-').map(Number);
  const next = new Date(Date.UTC(year, month - 1, day + 1));
  const pad2 = (n: number): string => String(n).padStart(2, '0');
  return `${next.getUTCFullYear()}${pad2(next.getUTCMonth() + 1)}${pad2(next.getUTCDate())}`;
}

/**
 * 生成符合 RFC 5545 规范、完美适配 iPhone 日历订阅的 .ics 文本：
 * - 使用 VALUE=DATE 全天事件，避免跨午夜拆分与日期错位；
 * - 使用精简 SUMMARY 防止窄屏截断，并通过 LOCATION 第二行副标题直接展示美东与北京具体日期时刻。
 */
export function generateIcsCalendar(params: {
  holidays: HolidayEvent[];
  locale: LocaleDictionary;
  updatedAt: string;
  yearSuffix?: number;
}): string {
  const { holidays, locale, updatedAt, yearSuffix } = params;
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
    'REFRESH-INTERVAL;VALUE=DURATION:P1D',
    'X-PUBLISHED-TTL:PT24H',
  ];

  for (const event of holidays) {
    const summary = buildEventTitle(event, locale);
    const location = buildEventLocation(event, locale);
    const description = buildEventDescription(event, locale);

    lines.push(
      'BEGIN:VEVENT',
      `UID:${event.id}@us-stock-calendar`,
      `DTSTAMP:${dtStamp}`,
      `DTSTART;VALUE=DATE:${formatIcsDate(event.date)}`,
      `DTEND;VALUE=DATE:${formatNextIcsDate(event.date)}`,
      `SUMMARY:${escapeIcsText(summary)}`,
      `LOCATION:${escapeIcsText(location)}`,
      `DESCRIPTION:${escapeIcsText(description)}`,
      'TRANSP:TRANSPARENT',
      'STATUS:CONFIRMED',
      'CATEGORIES:US Stock Market,Holiday',
      'END:VEVENT',
    );
  }

  lines.push('END:VCALENDAR');

  return `${lines.map(foldIcsLine).join(CRLF)}${CRLF}`;
}
