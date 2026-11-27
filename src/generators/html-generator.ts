import type { HolidaySnapshot, LocaleDictionary } from '../types/holiday.js';
import { localizeHolidayEvent } from '../utils/i18n.js';

const BASE_HOST = 'happy8109.github.io/us-stock-calendar';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * 生成轻量静态导航页 dist/index.html，提供 iPhone 一键 webcal:// 订阅与多语言 JSON API 索引。
 */
export function generateIndexHtml(
  snapshot: HolidaySnapshot,
  locales: LocaleDictionary[],
): string {
  const defaultLocale = locales.find((l) => l.lang === 'zh-CN') ?? locales[0];
  const previewRows = snapshot.holidays
    .map((event) => {
      const item = localizeHolidayEvent(event, defaultLocale);
      const badgeClass = event.type === 'EARLY_CLOSE' ? 'badge-early' : 'badge-full';
      return `<tr>
        <td><code>${escapeHtml(item.date)}</code></td>
        <td><span class="badge ${badgeClass}">${escapeHtml(item.statusLabel)}</span></td>
        <td>${escapeHtml(item.name)}</td>
        <td>${escapeHtml(item.etSchedule.closedStart)}–${escapeHtml(item.etSchedule.closedEnd)} ${escapeHtml(item.etSchedule.tzAbbr)}</td>
        <td>${escapeHtml(item.beijingSchedule.closedRange)}</td>
      </tr>`;
    })
    .join('\n');

  const localeCards = locales
    .map((locale) => {
      const webcalUrl = `webcal://${BASE_HOST}/ics/${locale.lang}.ics`;
      const httpsIcsUrl = `https://${BASE_HOST}/ics/${locale.lang}.ics`;
      const allJsonUrl = `https://${BASE_HOST}/api/${locale.lang}/all.json`;
      const yearLinks = snapshot.years
        .map(
          (y) =>
            `<a class="chip" href="./api/${locale.lang}/${y}.json">${y} JSON</a>` +
            `<a class="chip" href="./ics/${locale.lang}-${y}.ics">${y} ICS</a>`,
        )
        .join(' ');

      return `<section class="card">
        <div class="card-head">
          <h2>${escapeHtml(locale.calendarName)}</h2>
          <span class="lang-tag">${escapeHtml(locale.lang)} · ${escapeHtml(locale.displayName)}</span>
        </div>
        <p class="desc">${escapeHtml(locale.calendarDescription)}</p>
        <div class="actions">
          <a class="btn primary" href="${escapeHtml(webcalUrl)}">iPhone / Apple 日历一键订阅</a>
          <button class="btn" type="button" data-copy="${escapeHtml(httpsIcsUrl)}">复制 ICS 链接</button>
          <a class="btn" href="./api/${locale.lang}/all.json">查看全量 JSON</a>
        </div>
        <div class="url-line"><code>${escapeHtml(httpsIcsUrl)}</code></div>
        <div class="url-line"><code>${escapeHtml(allJsonUrl)}</code></div>
        <div class="chips">${yearLinks}</div>
      </section>`;
    })
    .join('\n');

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>US Stock Calendar · 美股休市日历订阅与 API</title>
  <style>
    :root { --bg:#0f172a; --card:#1e293b; --text:#f1f5f9; --muted:#94a3b8; --accent:#38bdf8; --border:#334155; }
    * { box-sizing: border-box; }
    body { margin:0; font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif; background:var(--bg); color:var(--text); line-height:1.6; }
    main { max-width:960px; margin:0 auto; padding:32px 20px 64px; }
    header { margin-bottom:28px; }
    h1 { margin:0 0 8px; font-size:28px; }
    .meta { color:var(--muted); font-size:14px; }
    .grid { display:grid; gap:16px; margin-bottom:32px; }
    .card { background:var(--card); border:1px solid var(--border); border-radius:12px; padding:20px; }
    .card-head { display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap; }
    .card-head h2 { margin:0; font-size:18px; }
    .lang-tag { font-size:12px; color:var(--accent); background:rgba(56,189,248,.12); padding:2px 8px; border-radius:999px; }
    .desc { color:var(--muted); font-size:14px; margin:8px 0 14px; }
    .actions { display:flex; gap:10px; flex-wrap:wrap; margin-bottom:12px; }
    .btn { display:inline-block; padding:8px 14px; border-radius:8px; border:1px solid var(--border); background:#0f172a; color:var(--text); text-decoration:none; font-size:13px; cursor:pointer; }
    .btn.primary { background:var(--accent); color:#0f172a; border-color:var(--accent); font-weight:600; }
    .url-line { font-size:12px; color:var(--muted); word-break:break-all; margin:4px 0; }
    .chips { display:flex; gap:8px; flex-wrap:wrap; margin-top:12px; }
    .chip { font-size:12px; color:var(--text); text-decoration:none; border:1px solid var(--border); padding:3px 9px; border-radius:6px; }
    table { width:100%; border-collapse:collapse; background:var(--card); border:1px solid var(--border); border-radius:12px; overflow:hidden; font-size:14px; }
    th, td { padding:10px 12px; text-align:left; border-bottom:1px solid var(--border); }
    th { color:var(--muted); font-weight:600; font-size:12px; text-transform:uppercase; }
    .badge { padding:2px 8px; border-radius:999px; font-size:12px; }
    .badge-full { background:rgba(248,113,113,.16); color:#fca5a5; }
    .badge-early { background:rgba(251,191,36,.16); color:#fcd34d; }
    @media (max-width:640px) { th:nth-child(4), td:nth-child(4) { display:none; } }
  </style>
</head>
<body>
  <main>
    <header>
      <h1>US Stock Calendar · 美股休市日历</h1>
      <p class="meta">
        数据来源：${escapeHtml(snapshot.source)} 官方交易日历 · 覆盖年份：${escapeHtml(snapshot.years.join(', '))} ·
        更新时间：<code>${escapeHtml(snapshot.updatedAt)}</code> ·
        <a style="color:var(--accent)" href="./api/index.json">API 索引</a>
      </p>
    </header>

    <div class="grid">
      ${localeCards}
    </div>

    <section>
      <h2 style="font-size:18px;margin-bottom:12px;">已收录美股休市与提前收盘一览（${escapeHtml(defaultLocale.displayName)}）</h2>
      <table>
        <thead>
          <tr>
            <th>日期 (美东)</th>
            <th>状态</th>
            <th>节假日</th>
            <th>美东休市时段</th>
            <th>北京时间 (UTC+8)</th>
          </tr>
        </thead>
        <tbody>
          ${previewRows}
        </tbody>
      </table>
    </section>
  </main>
  <script>
    document.querySelectorAll('[data-copy]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const text = btn.getAttribute('data-copy');
        if (!text) return;
        try {
          await navigator.clipboard.writeText(text);
          const original = btn.textContent;
          btn.textContent = '已复制';
          setTimeout(() => { btn.textContent = original; }, 1600);
        } catch {}
      });
    });
  </script>
</body>
</html>
`;
}
