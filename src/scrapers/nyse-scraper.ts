import * as cheerio from 'cheerio/slim';
import type { HolidayEvent } from '../types/holiday.js';
import { buildHolidayEvent, normalizeHolidayCode } from '../utils/holiday-rules.js';

export const NYSE_CALENDAR_URL = 'https://www.nyse.com/markets/hours-calendars';

const MONTHS: Record<string, number> = {
  january: 1,
  february: 2,
  march: 3,
  april: 4,
  may: 5,
  june: 6,
  july: 7,
  august: 8,
  september: 9,
  october: 10,
  november: 11,
  december: 12,
};

const MONTH_PATTERN =
  '(January|February|March|April|May|June|July|August|September|October|November|December)';

function pad2(num: number): string {
  return String(num).padStart(2, '0');
}

function parseMonthDayToIso(text: string, year: number): string | null {
  const regex = new RegExp(`${MONTH_PATTERN}\\s+(\\d{1,2})`, 'i');
  const match = regex.exec(text);
  if (!match) {
    return null;
  }
  const month = MONTHS[match[1].toLowerCase()];
  const day = Number(match[2]);
  if (!month || day < 1 || day > 31) {
    return null;
  }
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

function parse12HourTo24Hour(hourStr: string, minuteStr: string, meridiem: string): string {
  let hour = Number(hourStr);
  const minute = Number(minuteStr);
  const isPm = meridiem.toLowerCase().startsWith('p');
  if (isPm && hour < 12) {
    hour += 12;
  } else if (!isPm && hour === 12) {
    hour = 0;
  }
  return `${pad2(hour)}:${pad2(minute)}`;
}

function inferEarlyCloseMeta(
  isoDate: string,
  paragraphText: string,
): { code: string; rawName: string } {
  const monthDay = isoDate.slice(5);
  if (monthDay === '07-03' || /independence/i.test(paragraphText)) {
    return { code: 'EARLY_CLOSE_INDEPENDENCE_EVE', rawName: 'Independence Day Eve' };
  }
  if (monthDay.startsWith('11-') || /thanksgiving/i.test(paragraphText)) {
    return { code: 'EARLY_CLOSE_BLACK_FRIDAY', rawName: 'Day After Thanksgiving' };
  }
  if (monthDay === '12-24' || /christmas/i.test(paragraphText)) {
    return { code: 'EARLY_CLOSE_CHRISTMAS_EVE', rawName: 'Christmas Eve' };
  }
  return { code: 'SPECIAL_CLOSURE', rawName: 'Early Market Closure' };
}

/**
 * 纯函数解析 NYSE 官方休市 HTML 页面，提取全天休市表与附注中的提前收盘日期。
 */
export function parseNyseCalendarHtml(html: string): { years: number[]; holidays: HolidayEvent[] } {
  const $ = cheerio.load(html);
  const eventsByDate = new Map<string, HolidayEvent>();
  let targetYears: number[] = [];

  // 1. 定位包含 Holiday 与 4 位年份列头的官方休市表格
  $('table').each((_, tableEl) => {
    if (targetYears.length > 0) {
      return;
    }

    const $table = $(tableEl);
    const headerCells = $table.find('tr').first().find('th, td');
    const yearColumns: Array<{ colIndex: number; year: number }> = [];

    headerCells.each((colIndex, cell) => {
      const text = $(cell).text().trim();
      const yearMatch = /^(20\d{2})$/.exec(text);
      if (yearMatch) {
        yearColumns.push({ colIndex, year: Number(yearMatch[1]) });
      }
    });

    if (yearColumns.length === 0) {
      return;
    }

    targetYears = yearColumns.map((c) => c.year).sort((a, b) => a - b);

    $table.find('tr').slice(1).each((__, rowEl) => {
      const cells = $(rowEl).find('th, td');
      if (cells.length < 2) {
        return;
      }

      const rawName = $(cells[0]).text().replace(/\s+/g, ' ').trim();
      if (!rawName) {
        return;
      }

      const code = normalizeHolidayCode(rawName, 'FULL_CLOSE');

      for (const { colIndex, year } of yearColumns) {
        const cellText = $(cells[colIndex]).text().replace(/\s+/g, ' ').trim();
        if (!cellText || /^[—–\-*]+$/.test(cellText)) {
          continue;
        }

        const isoDate = parseMonthDayToIso(cellText, year);
        if (!isoDate) {
          continue;
        }

        eventsByDate.set(
          isoDate,
          buildHolidayEvent({
            date: isoDate,
            code,
            rawName,
            type: 'FULL_CLOSE',
            source: 'NYSE',
          }),
        );
      }
    });
  });

  if (targetYears.length === 0) {
    throw new Error('Failed to locate NYSE holiday table with year columns in HTML');
  }

  const validYearSet = new Set(targetYears);

  // 2. 解析表格下方附注中的提前收盘日（如 "close early at 1:00 p.m. ... on Friday, November 27, 2026..."）
  const fullDateRegex = new RegExp(`${MONTH_PATTERN}\\s+(\\d{1,2}),\\s*(20\\d{2})`, 'gi');
  const closeTimeRegex = /close\s+early\s+at\s+(\d{1,2}):(\d{2})\s*(a\.?m\.?|p\.?m\.?)/i;

  $('p, li').each((_, el) => {
    const text = $(el).text().replace(/\s+/g, ' ').trim();
    const timeMatch = closeTimeRegex.exec(text);
    if (!timeMatch) {
      return;
    }

    const actualCloseEt = parse12HourTo24Hour(timeMatch[1], timeMatch[2], timeMatch[3]);
    let dateMatch: RegExpExecArray | null;
    fullDateRegex.lastIndex = 0;

    while ((dateMatch = fullDateRegex.exec(text)) !== null) {
      const month = MONTHS[dateMatch[1].toLowerCase()];
      const day = Number(dateMatch[2]);
      const year = Number(dateMatch[3]);
      if (!month || !validYearSet.has(year)) {
        continue;
      }

      const isoDate = `${year}-${pad2(month)}-${pad2(day)}`;
      // 若该日期已在全天休市表中，则不覆盖
      if (eventsByDate.has(isoDate)) {
        continue;
      }

      const meta = inferEarlyCloseMeta(isoDate, text);
      eventsByDate.set(
        isoDate,
        buildHolidayEvent({
          date: isoDate,
          code: meta.code,
          rawName: meta.rawName,
          type: 'EARLY_CLOSE',
          actualCloseEt,
          source: 'NYSE',
        }),
      );
    }
  });

  const holidays = Array.from(eventsByDate.values()).sort((a, b) => a.date.localeCompare(b.date));
  return { years: targetYears, holidays };
}

/**
 * 免 Key 抓取 NYSE 官方休市公告页面并解析。
 */
export async function fetchNyseHolidays(
  url = NYSE_CALENDAR_URL,
): Promise<{ years: number[]; holidays: HolidayEvent[] }> {
  const response = await fetch(url, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.9',
    },
    signal: AbortSignal.timeout(15_000),
  });

  if (!response.ok) {
    throw new Error(`Failed to fetch NYSE calendar (${response.status} ${response.statusText})`);
  }

  const html = await response.text();
  return parseNyseCalendarHtml(html);
}
