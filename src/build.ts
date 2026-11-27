import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CalendarConfig, HolidaySnapshot } from './types/holiday.js';
import { loadLocales } from './utils/i18n.js';
import { buildApiFiles } from './generators/json-generator.js';
import { generateIcsCalendar } from './generators/ics-generator.js';
import { generateIndexHtml } from './generators/html-generator.js';

const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SNAPSHOT_PATH = resolve(ROOT_DIR, 'data', 'holidays.json');
const CONFIG_PATH = resolve(ROOT_DIR, 'config', 'calendar.json');
const LOCALES_DIR = resolve(ROOT_DIR, 'locales');
const DIST_DIR = resolve(ROOT_DIR, 'dist');

function loadCalendarConfig(): CalendarConfig | undefined {
  if (!existsSync(CONFIG_PATH)) {
    return undefined;
  }
  return JSON.parse(readFileSync(CONFIG_PATH, 'utf-8')) as CalendarConfig;
}

function writeDistFile(relativePath: string, content: string): void {
  const fullPath = resolve(DIST_DIR, relativePath);
  mkdirSync(dirname(fullPath), { recursive: true });
  writeFileSync(fullPath, content, 'utf-8');
}

export function runBuild(): void {
  const snapshot = JSON.parse(readFileSync(SNAPSHOT_PATH, 'utf-8')) as HolidaySnapshot;
  const locales = loadLocales(LOCALES_DIR);
  const calendarConfig = loadCalendarConfig();

  rmSync(DIST_DIR, { recursive: true, force: true });
  mkdirSync(DIST_DIR, { recursive: true });

  // 1. 生成多语言静态 JSON API
  const apiFiles = buildApiFiles(snapshot, locales);
  for (const [relativePath, content] of Object.entries(apiFiles)) {
    writeDistFile(relativePath, content);
  }

  // 2. 生成全量与按年份拆分的多语言 RFC 5545 .ics 订阅文件
  let icsCount = 0;
  for (const locale of locales) {
    const allIcs = generateIcsCalendar({
      holidays: snapshot.holidays,
      locale,
      updatedAt: snapshot.updatedAt,
      alarms: calendarConfig?.alarms,
    });
    writeDistFile(`ics/${locale.lang}.ics`, allIcs);
    icsCount += 1;

    for (const year of snapshot.years) {
      const yearHolidays = snapshot.holidays.filter((h) => h.year === year);
      const yearIcs = generateIcsCalendar({
        holidays: yearHolidays,
        locale,
        updatedAt: snapshot.updatedAt,
        yearSuffix: year,
        alarms: calendarConfig?.alarms,
      });
      writeDistFile(`ics/${locale.lang}-${year}.ics`, yearIcs);
      icsCount += 1;
    }
  }

  // 3. 生成订阅导航页与 GitHub Pages .nojekyll 标识
  writeDistFile('index.html', generateIndexHtml(snapshot, locales));
  writeDistFile('.nojekyll', '');

  console.log(
    `[build] Generated dist/: locales=[${locales.map((l) => l.lang).join(', ')}], ` +
    `years=[${snapshot.years.join(', ')}], jsonFiles=${Object.keys(apiFiles).length}, icsFiles=${icsCount}.`,
  );
}

const isDirectExecution =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectExecution) {
  runBuild();
}
