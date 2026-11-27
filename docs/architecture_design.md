# 系统架构设计与开发指导文档 (architecture_design.md)

本文档是 `us-stock-calendar` 项目的**唯一长期技术全景大账本与开发指导规范**，涵盖技术选型、免 Key 数据抓取策略、核心数据模型、多语言字典规范、静态 API 契约、iPhone `.ics` 日历规范、目录分层、CI/CD 自动化发布与分阶段开发计划。

---

## 1. 系统技术全景与选型 (Tech Stack & Architecture)
- **项目定位**：`us-stock-calendar` —— 美股（NYSE / Nasdaq）开闭市节假日自动同步引擎、多语言静态 JSON API 与 iPhone (`.ics`) 日历订阅源。
- **目标仓库与托管地址**：
  - GitHub 仓库：`https://github.com/happy8109/us-stock-calendar`（公开仓库，启用免费 GitHub Pages）
  - 线上静态服务基址：`https://happy8109.github.io/us-stock-calendar/`
- **核心运行时与语言**：
  - **语言**：TypeScript（ESM 模块规范）
  - **运行时**：Node.js 18+（本机开发环境 `v18.16.1`，GitHub Actions 云端 `Node 20 LTS`）
  - **包管理**：`npm`
- **极简依赖策略（KISS 原则）**：
  - HTTP 请求：Node 18+ 原生 `fetch`（零外部依赖）
  - HTML 解析：`cheerio`（用于解析交易所官方休市公告页面）
  - 单元测试：Node 18+ 原生 `node:test` + `node:assert/strict`（零外部依赖）
  - TypeScript 工具链：`typescript`、`tsx`、`@types/node`
  - `.ics` 生成：自研轻量 RFC 5545 生成器（完全可控，精准支持 `VTIMEZONE`、确定性 `UID` 与折行规范）
- **核心架构原则**：
  - **免 Key 零成本**：不依赖任何需要付费或申请 Key 的第三方金融 API，全链路运行于 GitHub Actions + GitHub Pages；
  - **零硬编码**：节假日标准事件元数据、多语言文案（`locales/*.json`）与突发事件覆盖表（`data/overrides.json`）彻底解耦；
  - **高可用兜底**：官方抓取失败或解析结果异常时，保留上次有效快照并报警，绝不破坏线上已发布的订阅源。

---

## 2. 数据源获取与容错校验策略 (Data Ingestion & Validation)

### 2.1 免 Key 多源抓取策略
1. **主数据源（官方页面抓取）**：
   - 抓取 **NYSE 官方休市与交易时间页**（`https://www.nyse.com/markets/hours-calendars`）和/或 **Nasdaq 官方交易日历页**，提取已发布的全部年份（通常含当年及未来 2 年）的：
     - **全天休市日（`FULL_CLOSE`）**
     - **提前收盘日 / 半日市（`EARLY_CLOSE`，通常美东 13:00 收盘）**
     - **官方临时休市公告（如前总统逝世全国哀悼日）**
2. **辅助校验与兜底（美股规则引擎）**：
   - 内置美股法定休市规则校验器（涵盖周末顺延/周五提前调休、复活节/耶稣受难日 Computus 算法、常规提前收盘日规律）。
   - **熔断保护**：抓取完成后进行合理性校验（如正常年份全天休市应不少于 9 天且日期合法）；若官网改版导致抓取结果为空或明显异常，**中止覆盖 `data/holidays.json`** 并抛出非零退出码通知 GitHub Actions 告警，确保线上日历不受污染。
3. **数据落盘与手工补丁**：
   - `data/holidays.json`：自动同步并按日期排序去重后的权威快照（纯原生态 UTF-8 JSON）；
   - `data/overrides.json`：可选覆盖/补充配置（用于极端突发休市或官方临时修正，优先级高于抓取数据）。

---

## 3. 核心数据模型与多语言规范 (Data Models & i18n)

### 3.1 规范化事件模型 (`HolidayEvent`)
所有数据文件均不引入传统关系型数据库，以结构化 UTF-8 JSON 为唯一数据载体（严禁 `\uXXXX` 转义）：

```ts
export type ClosureType = 'FULL_CLOSE' | 'EARLY_CLOSE';

export interface HolidayEvent {
  /** 确定性唯一标识，如 "2026-11-26-THANKSGIVING" */
  id: string;
  /** 美东日期，格式 YYYY-MM-DD */
  date: string;
  /** 所属年份 */
  year: number;
  /** 标准化事件代码，对应 locales/*.json 字典 Key，如 "THANKSGIVING" / "CHRISTMAS_EVE" */
  code: string;
  /** 官方英文原始名称（当出现未收录的突发事件 Key 时作为多语言优雅回退） */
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
```

### 3.2 多语言字典规范 (`locales/*.json`)
- **首批支持语言**：
  - `en-US`（英文）
  - `zh-CN`（简体中文）
  - `zh-TW`（繁体中文）
- **字典驱动原则**：
  - 每种语言独立维护 `locales/{lang}.json`，包含：日历元信息（`calendarName`、`calendarDescription`）、事件标题模板、状态标签、时区与时差备注模板、标准事件代码映射表 `holidays: Record<string, string>`。
  - 新增语言只需添加一个 `locales/{new-lang}.json` 并在语言注册清单中启用，**零业务代码改动**。
  - 遇到字典未命中的新事件 `code`（如临时哀悼日），自动回退使用 `rawName`，严禁硬编码猜疑。

---

## 4. 静态 API 路由与产物规范 (Static API Contract)

构建脚本将所有对外产物输出至 `dist/` 目录，由 GitHub Pages 统一提供 HTTPS 访问：

| 路径 | 说明 | 示例 |
| :--- | :--- | :--- |
| `/index.html` | 轻量订阅导航页（展示 `webcal://` 一键订阅链接与 API 端点列表） | `/index.html` |
| `/api/index.json` | 全局元信息索引（支持语言、可用年份、最后更新时间、端点模板） | `/api/index.json` |
| `/api/{lang}/{year}.json` | **按语言与年份拆分**的节假日 JSON 数据 | `/api/zh-CN/2026.json` |
| `/api/{lang}/all.json` | 指定语言下所有已收录年份的汇总 JSON | `/api/en-US/all.json` |
| `/ics/{lang}.ics` | 指定语言的全量可订阅日历（**推荐 iPhone 长期订阅**，自动跨年更新） | `/ics/zh-CN.ics` |
| `/ics/{lang}-{year}.ics` | 按语言与年份拆分的单年 `.ics` 订阅/导入文件 | `/ics/zh-TW-2026.ics` |

#### JSON 单年输出示例 (`/api/zh-CN/2026.json`)
```json
{
  "meta": {
    "lang": "zh-CN",
    "year": 2026,
    "market": "NYSE/NASDAQ",
    "timezone": "America/New_York",
    "updatedAt": "2026-11-27T02:00:00Z",
    "count": 12
  },
  "holidays": [
    {
      "id": "2026-11-26-THANKSGIVING",
      "date": "2026-11-26",
      "code": "THANKSGIVING",
      "name": "感恩节",
      "type": "FULL_CLOSE",
      "statusLabel": "全天休市",
      "title": "美股休市 · 感恩节",
      "etSchedule": {
        "tzAbbr": "EST",
        "utcOffset": "-05:00",
        "closedStart": "09:30",
        "closedEnd": "16:00",
        "actualTrading": null
      },
      "beijingSchedule": {
        "tzAbbr": "UTC+8",
        "closedRange": "2026-11-26 22:30 - 2026-11-27 05:00",
        "actualTrading": null
      }
    }
  ]
}
```

---

## 5. iPhone 日历 (`.ics`) 规范与时差换算设计 (RFC 5545)

### 5.1 精确时段定义（自动适配 iOS 本地时区）
为使 iPhone 日历准确对应美股实际交易时间并自动换算为手机本地时区，所有事件采用带 `TZID=America/New_York` 的**精确时段**（并在 `.ics` 头部内置完整标准 `VTIMEZONE` 块定义 EDT/EST 切换规则）：
- **全天休市 (`FULL_CLOSE`)**：
  - `DTSTART;TZID=America/New_York:YYYYMMDDT093000`
  - `DTEND;TZID=America/New_York:YYYYMMDDT160000`
  - *(对应美股常规交易时段，在 iPhone 中国时区下自动显示为当晚 21:30/22:30 至次日 04:00/05:00)*
- **提前休市 (`EARLY_CLOSE`)**：
  - `DTSTART;TZID=America/New_York:YYYYMMDDT130000`
  - `DTEND;TZID=America/New_York:YYYYMMDDT160000`
  - *(精确标记美东 13:00 提前收盘后的休市区间；当日实际半日交易时段 `09:30-13:00 ET` 同步在备注中清晰注明)*

### 5.2 简练事件标题风格 (`SUMMARY`)
| 语言 | 全天休市 (`FULL_CLOSE`) | 提前收盘 (`EARLY_CLOSE`) |
| :--- | :--- | :--- |
| `en-US` | `US Market Closed · Thanksgiving` | `US Market Early Close (13:00 ET) · Christmas Eve` |
| `zh-CN` | `美股休市 · 感恩节` | `美股提前收盘(13:00 ET) · 平安夜` |
| `zh-TW` | `美股休市 · 感恩節` | `美股提前收盤(13:00 ET) · 平安夜` |

### 5.3 备注时差自动换算 (`DESCRIPTION`)
程序根据事件日期自动判定美东夏令时（**EDT, UTC-4，与北京时差 12 小时**）或冬令时（**EST, UTC-5，与北京时差 13 小时**），在备注中清晰输出双时区对照：
- **全天休市示例（简体中文，冬令时）**：
  ```text
  状态：美股全天休市（NYSE / Nasdaq）
  美东时间（EST, UTC-5）：2026-11-26 09:30 - 16:00 休市
  北京时间（UTC+8）：2026-11-26 22:30 - 次日 05:00 休市
  来源：NYSE 官方交易日历
  ```
- **提前收盘示例（简体中文，冬令时）**：
  ```text
  状态：美股提前收盘（半日市，NYSE / Nasdaq）
  当日交易（美东 EST）：09:30 - 13:00（提前 3 小时收盘）
  当日交易（北京 UTC+8）：22:30 - 次日 02:00
  提前休市时段（北京 UTC+8）：次日 02:00 - 05:00
  来源：NYSE 官方交易日历
  ```

### 5.4 iOS 订阅兼容性硬性标准
- 确定性 `UID`：`{date}-{code}@us-stock-calendar`（杜绝更新时产生重复日程）；
- 订阅刷新建议：`X-PUBLISHED-TTL:PT24H` 与 `REFRESH-INTERVAL;VALUE=DURATION:P1D`；
- 行尾强制使用 CRLF（`\r\n`），严格执行 RFC 5545 文本转义（`\n`、`\,`、`\;`）与 75 字节折行；
- 明确设置 `TRANSP:TRANSPARENT`（在日历中显示为“有空”，不阻塞用户个人日程冲突检测）。

---

## 6. 核心模块与目录结构设计 (Module Structure)

```text
us-stock-calendar/
├── .agents/                          # AI 协同宪章与自动化工作流技能
├── .github/
│   └── workflows/
│       └── sync-and-deploy.yml       # 定时抓取、校验、构建与 GitHub Pages 部署流水线
├── data/
│   ├── holidays.json                 # 自动同步落盘的权威节假日快照（UTF-8）
│   └── overrides.json                # 突发休市/人工修正配置字典
├── locales/
│   ├── en-US.json                    # 英文多语言字典
│   ├── zh-CN.json                    # 简体中文多语言字典
│   └── zh-TW.json                    # 繁体中文多语言字典
├── docs/
│   ├── architecture_design.md        # 系统架构设计与开发指导文档（本文档）
│   └── SESSION_HANDOFF.md            # 跨会话动态状态交接中枢
├── src/
│   ├── types/
│   │   └── holiday.ts                # 核心数据模型与字典类型定义
│   ├── utils/
│   │   ├── timezone.ts               # 美东夏/冬令时判定与北京时间精确换算（基于 Intl API）
│   │   └── holiday-rules.ts          # 美股法定休市规则校验与标准事件 Code 归一化映射
│   ├── scrapers/
│   │   └── nyse-scraper.ts           # NYSE 官方休市公告免 Key 抓取与容错解析
│   ├── generators/
│   │   ├── json-generator.ts         # 按语言与年份生成静态 JSON API 与 index.json
│   │   ├── ics-generator.ts          # RFC 5545 精确时段 .ics 生成器（含 VTIMEZONE）
│   │   └── html-generator.ts         # 静态导航页 dist/index.html 生成器
│   ├── sync.ts                       # 抓取同步入口（npm run sync）
│   └── build.ts                      # 产物构建入口（npm run build）
├── tests/
│   ├── timezone.test.ts              # 夏/冬令时与北京时间换算单元测试
│   ├── ics-generator.test.ts         # RFC 5545 格式、折行、UID 与多语言输出测试
│   └── scraper-parser.test.ts        # 官方页面解析与异常熔断保护测试
├── dist/                             # 构建产物目录（.gitignore 忽略，仅发布到 GitHub Pages）
├── package.json
├── tsconfig.json
└── README.md
```

---

## 7. GitHub Actions 自动化与发布流水线 (CI/CD)
- **触发时机**：
  - `schedule`: 每周一 UTC `02:00`（北京时间 10:00）自动执行同步检查；
  - `workflow_dispatch`: 支持在 GitHub 页面或通过 `gh workflow run` 手动立即触发；
  - `push` (`main` 分支): 代码或语言包更新后自动重新构建并发布。
- **核心步骤**：
  1. `actions/checkout@v4` & `actions/setup-node@v4`（Node 20）；
  2. `npm ci`；
  3. `npm run sync`（抓取最新 NYSE 官方日历并执行规则校验；仅当 `data/holidays.json` 发生实质内容变化时自动提交回 `main` 分支，避免无意义空提交）；
  4. `npm run build`（生成 `dist/` 下全量多语言 JSON API、`.ics` 文件及 `index.html`）；
  5. `npm test`（运行单元测试与产物完整性校验）；
  6. `actions/upload-pages-artifact` + `actions/deploy-pages` 发布至 GitHub Pages。

---

## 8. 全局需求演进与分阶段开发计划 (Roadmap)
- [x] **Milestone 1**：工作流模板接入、技术栈锁定与系统架构开发文档定稿
- [x] **Milestone 2**：工程脚手架搭建（`package.json`、`tsconfig.json`、Git 初始化及 GitHub 远端仓库创建）
- [x] **Milestone 3**：核心数据模型、时区换算引擎、美股休市规则校验与首批三语字典（`en-US` / `zh-CN` / `zh-TW`）
- [x] **Milestone 4**：NYSE 官方页面免 Key 抓取器、熔断保护与 `data/holidays.json` 同步脚本
- [x] **Milestone 5**：静态 JSON API 生成器、RFC 5545 精确时段 `.ics` 生成器、导航页与单元测试
- [x] **Milestone 6**：GitHub Actions 定时同步与 GitHub Pages 自动化部署上线及 iPhone 实机订阅验证
