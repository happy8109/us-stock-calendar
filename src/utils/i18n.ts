import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type {
  HolidayEvent,
  LocaleDictionary,
  LocalizedHolidayItem,
} from '../types/holiday.js';
import {
  buildScheduleSummary,
  convertEtToBeijing,
  getEtTimezoneMeta,
} from './timezone.js';

export function interpolate(template: string, vars: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => vars[key] ?? `{${key}}`);
}

function toMonthDay(isoDate: string): string {
  return isoDate.slice(5);
}

/**
 * 动态扫描 locales/*.json，彻底消除语言列表硬编码。
 */
export function loadLocales(localesDir: string): LocaleDictionary[] {
  const files = readdirSync(localesDir)
    .filter((name) => name.endsWith('.json'))
    .sort();

  const locales = files.map((file) => {
    const content = readFileSync(join(localesDir, file), 'utf-8');
    return JSON.parse(content) as LocaleDictionary;
  });

  if (locales.length === 0) {
    throw new Error(`No locale JSON files found in ${localesDir}`);
  }

  return locales;
}

export function resolveHolidayName(event: HolidayEvent, locale: LocaleDictionary): string {
  return locale.holidays[event.code] ?? event.rawName;
}

function buildTemplateVars(event: HolidayEvent, locale: LocaleDictionary): Record<string, string> {
  const name = resolveHolidayName(event, locale);
  const closeEt = event.actualCloseEt ?? '13:00';
  const bjStart = convertEtToBeijing(event.date, event.regularOpenEt);
  const bjEnd = convertEtToBeijing(event.date, event.regularCloseEt);
  const bjEarlyEnd = convertEtToBeijing(event.date, closeEt);

  return {
    name,
    etDateShort: toMonthDay(event.date),
    openEt: event.regularOpenEt,
    closeRegularEt: event.regularCloseEt,
    closeEt,
    bjStartTime: bjStart.time,
    bjEndTime: bjEnd.time,
    bjEarlyEndTime: bjEarlyEnd.time,
    bjStartShort: `${toMonthDay(bjStart.date)} ${bjStart.time}`,
    bjEndShort: `${toMonthDay(bjEnd.date)} ${bjEnd.time}`,
    bjEarlyEndShort: `${toMonthDay(bjEarlyEnd.date)} ${bjEarlyEnd.time}`,
  };
}

export function buildEventTitle(event: HolidayEvent, locale: LocaleDictionary): string {
  return interpolate(locale.titleTemplates[event.type], buildTemplateVars(event, locale));
}

/**
 * 生成 iPhone 日历第二行副标题（LOCATION），直接标出具体日期与交易时段。
 */
export function buildEventLocation(event: HolidayEvent, locale: LocaleDictionary): string {
  return interpolate(locale.locationTemplates[event.type], buildTemplateVars(event, locale));
}

export function buildEarlyCloseEndTitle(event: HolidayEvent, locale: LocaleDictionary): string {
  return interpolate(locale.earlyCloseEnd.title, buildTemplateVars(event, locale));
}

export function buildEarlyCloseEndLocation(event: HolidayEvent, locale: LocaleDictionary): string {
  return interpolate(locale.earlyCloseEnd.location, buildTemplateVars(event, locale));
}

export function localizeHolidayEvent(
  event: HolidayEvent,
  locale: LocaleDictionary,
): LocalizedHolidayItem {
  const name = resolveHolidayName(event, locale);
  const title = buildEventTitle(event, locale);
  const { etSchedule, beijingSchedule } = buildScheduleSummary(event);

  return {
    id: event.id,
    date: event.date,
    code: event.code,
    name,
    type: event.type,
    statusLabel: locale.statusLabels[event.type],
    title,
    etSchedule,
    beijingSchedule,
    source: event.source,
  };
}

/**
 * 生成包含美东（EDT/EST）与北京时间（UTC+8）完整具体日期换算的日历事件备注。
 */
export function buildEventDescription(event: HolidayEvent, locale: LocaleDictionary): string {
  const labels = locale.descriptionLabels;
  const colon = locale.lang.startsWith('zh') ? '：' : ': ';
  const tzMeta = getEtTimezoneMeta(event.date);
  const sourceName = labels.sourceNames[event.source] ?? labels.defaultSourceName;

  if (event.type === 'EARLY_CLOSE') {
    const closeEt = event.actualCloseEt ?? '13:00';
    const tradingStartBj = convertEtToBeijing(event.date, event.regularOpenEt);
    const tradingEndBj = convertEtToBeijing(event.date, closeEt);
    const closedEndBj = convertEtToBeijing(event.date, event.regularCloseEt);

    const tradingEtLabel = interpolate(labels.tradingEtLabel, {
      tzAbbr: tzMeta.tzAbbr,
      utcOffset: tzMeta.utcOffset,
    });
    const earlyNote = interpolate(labels.earlyCloseNote, { closeEt });

    return [
      `${labels.statusPrefix}${colon}${labels.earlyCloseDetail}`,
      `${tradingEtLabel}${colon}${event.date} ${event.regularOpenEt} - ${closeEt} (${earlyNote})`,
      `${labels.tradingBeijingLabel}${colon}${tradingStartBj.full} - ${tradingEndBj.full}`,
      `${labels.earlyCloseBeijingLabel}${colon}${tradingEndBj.full} - ${closedEndBj.full}`,
      `${labels.sourceLabel}${colon}${sourceName}`,
    ].join('\n');
  }

  const closedStartBj = convertEtToBeijing(event.date, event.regularOpenEt);
  const closedEndBj = convertEtToBeijing(event.date, event.regularCloseEt);
  const etClosedLabel = interpolate(labels.etClosedLabel, {
    tzAbbr: tzMeta.tzAbbr,
    utcOffset: tzMeta.utcOffset,
  });

  return [
    `${labels.statusPrefix}${colon}${labels.fullCloseDetail}`,
    `${etClosedLabel}${colon}${event.date} ${event.regularOpenEt} - ${event.regularCloseEt}`,
    `${labels.beijingClosedLabel}${colon}${closedStartBj.full} - ${closedEndBj.full}`,
    `${labels.sourceLabel}${colon}${sourceName}`,
  ].join('\n');
}
