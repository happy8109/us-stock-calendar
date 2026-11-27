import type {
  HolidaySnapshot,
  LocaleDictionary,
  LocalizedHolidayItem,
} from '../types/holiday.js';
import { localizeHolidayEvent } from '../utils/i18n.js';

export interface GeneratedFileMap {
  [relativePath: string]: string;
}

function toUtf8Json(data: unknown): string {
  return `${JSON.stringify(data, null, 2)}\n`;
}

/**
 * 按语言与年份生成全量静态 JSON API 文件映射。
 */
export function buildApiFiles(
  snapshot: HolidaySnapshot,
  locales: LocaleDictionary[],
): GeneratedFileMap {
  const files: GeneratedFileMap = {};
  const languagesIndex: Array<{
    lang: string;
    displayName: string;
    calendarName: string;
    allJson: string;
    icsAll: string;
    years: Record<string, { json: string; ics: string }>;
  }> = [];

  for (const locale of locales) {
    const localizedAll: LocalizedHolidayItem[] = snapshot.holidays.map((event) =>
      localizeHolidayEvent(event, locale),
    );

    files[`api/${locale.lang}/all.json`] = toUtf8Json({
      meta: {
        lang: locale.lang,
        displayName: locale.displayName,
        years: snapshot.years,
        market: 'NYSE/NASDAQ',
        timezone: 'America/New_York',
        updatedAt: snapshot.updatedAt,
        count: localizedAll.length,
      },
      holidays: localizedAll,
    });

    const yearEndpoints: Record<string, { json: string; ics: string }> = {};

    for (const year of snapshot.years) {
      const yearHolidays = localizedAll.filter((item) => item.date.startsWith(`${year}-`));
      const jsonPath = `api/${locale.lang}/${year}.json`;
      const icsPath = `ics/${locale.lang}-${year}.ics`;

      files[jsonPath] = toUtf8Json({
        meta: {
          lang: locale.lang,
          displayName: locale.displayName,
          year,
          market: 'NYSE/NASDAQ',
          timezone: 'America/New_York',
          updatedAt: snapshot.updatedAt,
          count: yearHolidays.length,
        },
        holidays: yearHolidays,
      });

      yearEndpoints[String(year)] = {
        json: `/${jsonPath}`,
        ics: `/${icsPath}`,
      };
    }

    languagesIndex.push({
      lang: locale.lang,
      displayName: locale.displayName,
      calendarName: locale.calendarName,
      allJson: `/api/${locale.lang}/all.json`,
      icsAll: `/ics/${locale.lang}.ics`,
      years: yearEndpoints,
    });
  }

  files['api/index.json'] = toUtf8Json({
    updatedAt: snapshot.updatedAt,
    source: snapshot.source,
    market: 'NYSE/NASDAQ',
    timezone: 'America/New_York',
    years: snapshot.years,
    languages: languagesIndex,
  });

  return files;
}
