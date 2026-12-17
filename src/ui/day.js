import { formatINR } from '../money.js';
import { daySummary } from '../summary.js';
import { shiftDay, formatDayHeading, formatMonthHeading, monthOf } from '../dates.js';
import { renderEntryRow } from './entry-row.js';
import { jumpButton } from './jump.js';

export function render(root, { state, params, navigate }) {
  const iso = params.date;
  const s = daySummary(state.entries, iso, state.khairatExempt);
  root.innerHTML = `<section class="screen">
    <header class="bar day">
      <span class="nav-spacer" aria-hidden="true"></span>
      <a class="nav" href="#/day/${shiftDay(iso, -1)}" data-testid="day-prev" aria-label="Previous day">‹</a>
      <div class="title-block">
        <h1 data-testid="day-title">${formatDayHeading(iso)}</h1>
        <a class="month-link" href="#/month/${monthOf(iso)}" data-testid="day-back">${formatMonthHeading(monthOf(iso))}</a>
      </div>
      <a class="nav" href="#/day/${shiftDay(iso, 1)}" data-testid="day-next" aria-label="Next day">›</a>
      ${jumpButton('day', iso)}
    </header>
    <div class="tiles">
      <div class="tile"><span class="label">Spent</span><span class="value" data-testid="day-total-spent">${formatINR(s.spent)}</span></div>
      <div class="tile"><span class="label">Earned</span><span class="value earn" data-testid="day-total-earned">${formatINR(s.earned)}</span></div>
      <div class="tile"><span class="label">Invested</span><span class="value" data-testid="day-total-invested">${formatINR(s.invested)}</span></div>
    </div>
    ${s.entries.length
      ? `<div class="card">${s.entries.map((e) => renderEntryRow(e, { from: 'day' })).join('')}</div>`
      : '<div class="card empty" data-testid="empty-day">Nothing logged on this day.</div>'}
    <a class="primary-link" href="#/add?date=${iso}&from=day" data-testid="day-add">Add for this day</a>
  </section>`;
  root.querySelector('[data-testid=day-picker]').addEventListener('change', (ev) => {
    if (ev.target.value) navigate(`#/day/${ev.target.value}`);
  });
}
