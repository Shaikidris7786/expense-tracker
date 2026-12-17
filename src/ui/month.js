import { formatINR } from '../money.js';
import { monthSummary } from '../summary.js';
import { shiftMonth, formatMonthHeading, formatDayHeading, todayISO, monthOf } from '../dates.js';
import { escapeHtml } from './html.js';
import { renderEntryRow } from './entry-row.js';
import { jumpButton } from './jump.js';

export function render(root, { state, params, navigate }) {
  const ym = params.month;
  const s = monthSummary(state.entries, ym, state.khairatExempt);
  const free = formatINR(s.free);
  const freeClass = s.free < 0 ? ' neg' : '';
  const bars = s.byCategory.map((c) => {
    const pct = s.spent > 0 ? Math.round((c.amount / s.spent) * 100) : 0;
    return `<div class="cat-row" data-testid="cat-row" data-category="${escapeHtml(c.category)}">
      <div class="cat-head"><span>${escapeHtml(c.category)}</span><span>${formatINR(c.amount)}</span></div>
      <div class="bar-track"><div class="bar-fill" style="width:${pct}%${c.amount > 0 ? ';min-width:4px' : ''}"></div></div></div>`;
  }).join('');
  const days = s.days.map((d) => `<section class="day-group card" data-testid="day-group" data-date="${d.date}">
      <a class="day-head" href="#/day/${d.date}" data-testid="day-link"><span>${formatDayHeading(d.date)}</span>${d.summary.spent > 0 ? `<span>${formatINR(d.summary.spent)}</span>` : ''}</a>
      ${d.entries.map((e) => renderEntryRow(e)).join('')}</section>`).join('');
  root.innerHTML = `<section class="screen">
    <header class="bar">
      <a class="nav" href="#/month/${shiftMonth(ym, -1)}" data-testid="month-prev" aria-label="Previous month">‹</a>
      <h1 data-testid="month-title">${formatMonthHeading(ym)}</h1>
      <a class="nav" href="#/month/${shiftMonth(ym, 1)}" data-testid="month-next" aria-label="Next month">›</a>
      ${jumpButton('month', '')}
      <a class="nav gear" href="#/settings" data-testid="settings-link" aria-label="Settings">⚙︎</a>
    </header>
    <div class="tiles">
      <div class="tile"><span class="label">Earned</span><span class="value earn" data-testid="total-earned">${formatINR(s.earned)}</span></div>
      <div class="tile"><span class="label">Spent</span><span class="value" data-testid="total-spent">${formatINR(s.spent)}</span></div>
      <div class="tile"><span class="label">Invested</span><span class="value" data-testid="total-invested">${formatINR(s.invested)}</span></div>
      <div class="tile"><span class="label">Free</span><span class="value${freeClass}" data-testid="total-free">${free}</span></div>
    </div>
    <p class="avoidable-line">Avoidable <strong data-testid="total-avoidable">${formatINR(s.avoidable)}</strong></p>
    ${bars ? `<div class="card cats">${bars}</div>` : ''}
    ${days || '<div class="card empty" data-testid="empty-month">No entries this month yet. Tap Add to add one.</div>'}
    <a class="add-bar" href="#/add?date=${encodeURIComponent(todayForAdd(ym))}" data-testid="add-button" aria-label="Add entry">Add</a>
  </section>`;
  root.querySelector('[data-testid=month-day-picker]').addEventListener('change', (ev) => {
    if (ev.target.value) navigate(`#/day/${ev.target.value}`);
  });
}

// Add from a month view: default to today when viewing the current month,
// otherwise to the first of the viewed month so the entry shows up here.
function todayForAdd(ym) {
  const t = todayISO();
  return monthOf(t) === ym ? t : `${ym}-01`;
}
