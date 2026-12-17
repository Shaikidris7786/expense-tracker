import { formatINR } from '../money.js';
import { daySummary } from '../summary.js';
import { shiftDay, formatDayHeading, monthOf } from '../dates.js';
import { escapeHtml } from './html.js';
import { renderEntryRow } from './entry-row.js';

export function render(root, { state, params, navigate }) {
  const iso = params.date;
  const s = daySummary(state.entries, iso);
  root.innerHTML = `<section class="screen">
    <header class="bar">
      <a class="nav text" href="#/month/${monthOf(iso)}" data-testid="day-back">‹ Month</a>
      <a class="nav" href="#/day/${shiftDay(iso, -1)}" data-testid="day-prev" aria-label="Previous day">‹</a>
      <h1 data-testid="day-title">${formatDayHeading(iso)}</h1>
      <a class="nav" href="#/day/${shiftDay(iso, 1)}" data-testid="day-next" aria-label="Next day">›</a>
    </header>
    <label class="field">Jump to date
      <input type="date" value="${escapeHtml(iso)}" data-testid="day-picker">
    </label>
    <div class="tiles">
      <div class="tile"><span class="label">Spent</span><span class="value" data-testid="day-total-spent">${formatINR(s.spent)}</span></div>
      <div class="tile"><span class="label">Earned</span><span class="value earn" data-testid="day-total-earned">${formatINR(s.earned)}</span></div>
      <div class="tile"><span class="label">Invested</span><span class="value" data-testid="day-total-invested">${formatINR(s.invested)}</span></div>
    </div>
    <div class="card">${s.entries.map((e) => renderEntryRow(e, { from: 'day' })).join('')}</div>
    <a class="primary-link" href="#/add?date=${iso}&from=day" data-testid="day-add">Add for this day</a>
  </section>`;
  root.querySelector('[data-testid=day-picker]').addEventListener('change', (ev) => {
    if (ev.target.value) navigate(`#/day/${ev.target.value}`);
  });
}
