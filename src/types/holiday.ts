export type ClosureType = 'FULL_CLOSE' | 'EARLY_CLOSE';

export interface HolidayEvent {
  /** 确定性唯一标识，如 "2026-11-26-THANKSGIVING" */
  id: string;
  /** 美东日期，格式 YYYY-MM-DD */
  date: string;
  /** 所属年份 */
  year: number;
  /** 标准化事件代码，对应 locales/*.json 字典 Key */
  code: string;
  /** 官方英文原始名称（未知事件 Key 时作为多语言优雅回退） */
  rawName: string;
  /** 休市类型：全天休市 | 提前收盘 */
  type: ClosureType;
  /** 适用交易所 */
  market: 'NYSE/NASDAQ';
  /** 基准时区 */
  timezone: 'America/New_York';
  /** 当日美东是否处于夏令时（true=EDT UTC-4，false=EST UTC-5） */
  isDst: boolean;
  /** 常规开盘时间（美东），固定 "09:30" */
  regularOpenEt: string;
  /** 常规收盘时间（美东），固定 "16:00" */
  regularCloseEt: string;
  /** 实际收盘时间（美东）：FULL_CLOSE 为 null，EARLY_CLOSE 通常为 "13:00" */
  actualCloseEt: string | null;
  /** 数据来源标识，如 "NYSE" / "RULE_FALLBACK" / "OVERRIDE" */
  source: string;
}

export interface HolidaySnapshot {
  updatedAt: string;
  source: string;
  years: number[];
  holidays: HolidayEvent[];
}

export interface HolidayOverride {
  action: 'UPSERT' | 'DELETE';
  date: string;
  code?: string;
  rawName?: string;
  type?: ClosureType;
  actualCloseEt?: string | null;
}

export interface LocaleDescriptionLabels {
  statusPrefix: string;
  fullCloseDetail: string;
  earlyCloseDetail: string;
  etClosedLabel: string;
  beijingClosedLabel: string;
  tradingEtLabel: string;
  tradingBeijingLabel: string;
  earlyCloseBeijingLabel: string;
  earlyCloseNote: string;
  nextDayPrefix: string;
  sourceLabel: string;
  sourceNames: Record<string, string>;
  defaultSourceName: string;
}

export interface LocaleDictionary {
  lang: string;
  displayName: string;
  calendarName: string;
  calendarDescription: string;
  statusLabels: Record<ClosureType, string>;
  titleTemplates: Record<ClosureType, string>;
  locationTemplates: Record<ClosureType, string>;
  earlyCloseEnd: {
    title: string;
    location: string;
  };
  descriptionLabels: LocaleDescriptionLabels;
  holidays: Record<string, string>;
}

export interface EtSchedule {
  tzAbbr: 'EDT' | 'EST';
  utcOffset: '-04:00' | '-05:00';
  closedStart: string;
  closedEnd: string;
  actualTrading: string | null;
}

export interface BeijingSchedule {
  tzAbbr: 'UTC+8';
  closedRange: string;
  actualTrading: string | null;
}

export interface CalendarAlarmConfig {
  /** 全天休市通知提前量（RFC 5545 DURATION，如 "-PT12H"） */
  fullClose: string[];
  /** 半日开盘通知提前量（如 "-PT30M"） */
  earlyCloseOpen: string[];
  /** 提前收盘通知提前量（如 "-PT30M"） */
  earlyCloseEnd: string[];
}

export interface CalendarConfig {
  alarms: CalendarAlarmConfig;
}

export interface LocalizedHolidayItem {
  id: string;
  date: string;
  code: string;
  name: string;
  type: ClosureType;
  statusLabel: string;
  title: string;
  etSchedule: EtSchedule;
  beijingSchedule: BeijingSchedule;
  source: string;
}
