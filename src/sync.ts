import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { HolidayEvent, HolidayOverride, HolidaySnapshot } from './types/holiday.js';
import { fetchNyseHolidays } from './scrapers/nyse-scraper.js';
import {
  buildHolidayEvent,
  normalizeHolidayCode,
  validateYearlyHolidays,
} from './utils/holiday-rules.js';

const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DATA_DIR = resolve(ROOT_DIR, 'data');
const SNAPSHOT_PATH = resolve(DATA_DIR, 'holidays.json');
const OVERRIDES_PATH = resolve(DATA_DIR, 'overrides.json');

/**
 * 将 data/overrides.json 中的手工补丁（如突发全国哀悼日休市）合并到抓取结果中。
 */
export function applyOverrides(
  holidays: HolidayEvent[],
  overrides: HolidayOverride[],
): HolidayEvent[] {
  const map = new Map<string, HolidayEvent>();
  for (const item of holidays) {
    map.set(item.date, item);
  }

  for (const rule of overrides) {
    if (rule.action === 'DELETE') {
      map.delete(rule.date);
      continue;
    }

    if (rule.action === 'UPSERT') {
      const type = rule.type ?? 'FULL_CLOSE';
      const rawName = rule.rawName ?? 'Special Market Closure';
      const code = rule.code ?? normalizeHolidayCode(rawName, type);
      map.set(
        rule.date,
        buildHolidayEvent({
          date: rule.date,
          code,
          rawName,
          type,
          actualCloseEt: rule.actualCloseEt,
          source: 'OVERRIDE',
        }),
      );
    }
  }

  return Array.from(map.values()).sort((a, b) => a.date.localeCompare(b.date));
}

function loadOverrides(): HolidayOverride[] {
  if (!existsSync(OVERRIDES_PATH)) {
    return [];
  }
  const raw = readFileSync(OVERRIDES_PATH, 'utf-8').trim();
  if (!raw) {
    return [];
  }
  const parsed = JSON.parse(raw) as unknown;
  if (!Array.isArray(parsed)) {
    throw new Error('data/overrides.json must be a JSON array');
  }
  return parsed as HolidayOverride[];
}

function readExistingSnapshot(): HolidaySnapshot | null {
  if (!existsSync(SNAPSHOT_PATH)) {
    return null;
  }
  return JSON.parse(readFileSync(SNAPSHOT_PATH, 'utf-8')) as HolidaySnapshot;
}

export async function runSync(): Promise<void> {
  console.log('[sync] Fetching live NYSE holiday calendar...');
  const { years, holidays: scrapedHolidays } = await fetchNyseHolidays();

  const overrides = loadOverrides();
  const mergedHolidays = applyOverrides(scrapedHolidays, overrides);
  const allYears = Array.from(
    new Set([...years, ...mergedHolidays.map((h) => h.year)]),
  ).sort((a, b) => a - b);

  // 熔断校验：每个年份都必须通过合理性检查，否则中止写入以保护线上快照
  const allErrors: string[] = [];
  for (const year of allYears) {
    const yearItems = mergedHolidays.filter((h) => h.year === year);
    const check = validateYearlyHolidays(year, yearItems);
    if (!check.valid) {
      allErrors.push(...check.errors);
    }
  }

  if (allErrors.length > 0) {
    throw new Error(
      `[sync] Circuit breaker triggered! Refusing to overwrite data/holidays.json:\n- ${allErrors.join('\n- ')}`,
    );
  }

  const existing = readExistingSnapshot();
  if (
    existing &&
    JSON.stringify(existing.years) === JSON.stringify(allYears) &&
    JSON.stringify(existing.holidays) === JSON.stringify(mergedHolidays)
  ) {
    console.log(
      `[sync] No changes detected (${allYears.join(', ')}, ${mergedHolidays.length} events). Snapshot kept untouched.`,
    );
    return;
  }

  const snapshot: HolidaySnapshot = {
    updatedAt: new Date().toISOString(),
    source: 'NYSE',
    years: allYears,
    holidays: mergedHolidays,
  };

  mkdirSync(DATA_DIR, { recursive: true });
  writeFileSync(SNAPSHOT_PATH, `${JSON.stringify(snapshot, null, 2)}\n`, 'utf-8');

  const fullCount = mergedHolidays.filter((h) => h.type === 'FULL_CLOSE').length;
  const earlyCount = mergedHolidays.filter((h) => h.type === 'EARLY_CLOSE').length;
  console.log(
    `[sync] Updated data/holidays.json: years=[${allYears.join(', ')}], total=${mergedHolidays.length} (FULL_CLOSE=${fullCount}, EARLY_CLOSE=${earlyCount}).`,
  );
}

const isDirectExecution =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectExecution) {
  runSync().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}
