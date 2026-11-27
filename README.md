# US Stock Calendar（美股休市日历）

自动同步美国股市（NYSE / Nasdaq）全天休市与提前收盘（半日市）日历，提供多语言静态 JSON API 与 iPhone 日历（RFC 5545 `.ics`）免 Key 自动更新订阅源。

## 特性
- **免 Key 自动同步**：通过 GitHub Actions 定期抓取官方交易日历，结合美股法定休市规则校验与熔断兜底；
- **多语言输出**：首批支持英文（`en-US`）、简体中文（`zh-CN`）、繁体中文（`zh-TW`），文案与数据完全解耦；
- **iPhone 原生日历友好**：采用 `America/New_York` 精确时段（内置完整 `VTIMEZONE` 自动适配夏/冬令时与本地时区），备注自动换算美东时间与北京时间。

## 在线地址（GitHub Pages 部署后生效）
- 订阅导航页：`https://happy8109.github.io/us-stock-calendar/`
- iPhone 日历订阅：
  - 简体中文：`webcal://happy8109.github.io/us-stock-calendar/ics/zh-CN.ics`
  - 繁体中文：`webcal://happy8109.github.io/us-stock-calendar/ics/zh-TW.ics`
  - English：`webcal://happy8109.github.io/us-stock-calendar/ics/en-US.ics`
- 静态 JSON API：
  - 元信息索引：`https://happy8109.github.io/us-stock-calendar/api/index.json`
  - 按语言与年份：`https://happy8109.github.io/us-stock-calendar/api/{lang}/{year}.json`
  - 按语言汇总：`https://happy8109.github.io/us-stock-calendar/api/{lang}/all.json`

## 本地开发命令
```bash
# 安装依赖
npm install

# 抓取并同步最新美股休市数据
npm run sync

# 构建多语言 JSON API 与 .ics 文件到 dist/
npm run build

# 类型检查与单元测试
npm run typecheck
npm test
```
