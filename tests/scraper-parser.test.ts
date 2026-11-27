import test from 'node:test';
import assert from 'node:assert/strict';
import { parseNyseCalendarHtml } from '../src/scrapers/nyse-scraper.js';
import { applyOverrides } from '../src/sync.js';

const SAMPLE_NYSE_HTML = `
<html>
  <body>
    <table>
      <thead>
        <tr><th>Holiday</th><th>2026</th><th>2028</th></tr>
      </thead>
      <tbody>
        <tr><td>New Year’s Day</td><td>Thursday, January 1</td><td>—*</td></tr>
        <tr><td>Independence Day</td><td>Friday, July 3 (Independence Day observed)</td><td>Tuesday, July 4**</td></tr>
        <tr><td>Thanksgiving Day</td><td>Thursday, November 26***</td><td>Thursday, November 23***</td></tr>
        <tr><td>Christmas Day</td><td>Friday, December 25****</td><td>Monday, December 25</td></tr>
      </tbody>
    </table>
    <p>* Because the holiday falls on Saturday, January 1, 2028, no New Year’s Day holiday is observed.</p>
    <p>** Each market will close early at 1:00 p.m. (1:15 p.m. for eligible options) on Monday, July 3, 2028.</p>
    <p>*** Each market will close early at 1:00 p.m. on Friday, November 27, 2026, and Friday, November 24, 2028 (the day after Thanksgiving).</p>
    <p>**** Each market will close early at 1:00 p.m. on Thursday, December 24, 2026.</p>
  </body>
</html>
`;

test('parseNyseCalendarHtml parses full closures, observed notes, dashes, and early-close footnotes', () => {
  const { years, holidays } = parseNyseCalendarHtml(SAMPLE_NYSE_HTML);
  assert.deepEqual(years, [2026, 2028]);

  const byDate = new Map(holidays.map((h) => [h.date, h]));
  assert.equal(byDate.get('2026-01-01')?.code, 'NEW_YEARS_DAY');
  assert.equal(byDate.has('2028-01-01'), false);
  assert.equal(byDate.get('2026-07-03')?.code, 'INDEPENDENCE_DAY');
  assert.equal(byDate.get('2026-07-03')?.type, 'FULL_CLOSE');

  // Early closes parsed from footnotes
  assert.equal(byDate.get('2026-11-27')?.code, 'EARLY_CLOSE_BLACK_FRIDAY');
  assert.equal(byDate.get('2026-11-27')?.type, 'EARLY_CLOSE');
  assert.equal(byDate.get('2026-11-27')?.actualCloseEt, '13:00');

  assert.equal(byDate.get('2026-12-24')?.code, 'EARLY_CLOSE_CHRISTMAS_EVE');
  assert.equal(byDate.get('2028-07-03')?.code, 'EARLY_CLOSE_INDEPENDENCE_EVE');
});

test('parseNyseCalendarHtml throws when holiday table is missing', () => {
  assert.throws(() => parseNyseCalendarHtml('<html><body><p>Empty</p></body></html>'), /locate NYSE holiday table/);
});

test('applyOverrides supports UPSERT special closures and DELETE', () => {
  const { holidays } = parseNyseCalendarHtml(SAMPLE_NYSE_HTML);
  const updated = applyOverrides(holidays, [
    {
      action: 'UPSERT',
      date: '2026-05-01',
      rawName: 'National Day of Mourning',
      type: 'FULL_CLOSE',
    },
    {
      action: 'DELETE',
      date: '2026-12-24',
    },
  ]);

  assert.equal(updated.some((h) => h.date === '2026-12-24'), false);
  const special = updated.find((h) => h.date === '2026-05-01');
  assert.equal(special?.code, 'SPECIAL_CLOSURE');
  assert.equal(special?.source, 'OVERRIDE');
});
