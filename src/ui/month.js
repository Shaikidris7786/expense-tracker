import { formatINR } from '../money.js';
import { monthSummary } from '../summary.js';
import { shiftMonth, formatMonthHeading, formatDayHeading, todayISO, monthOf } from '../dates.js';
import { escapeHtml } from './html.js';

function entryRow(e) {
  const warn = e.avoidable ? ' <span class="warn" title="Avoidable" aria-label="Avoidable">⚠</span>' : '';
  let amount;
  if (e.kind === 'earning') amount = `<span class="amt earn">+${formatINR(e.amount)}</span>`;
  else if (e.kind === 'investment') amount = `<span class="amt invest"><small>Invested</small> ${formatINR(e.amount)}</span>`;
  else amount = `<span class="amt">${formatINR(e.amount)}</span>`;
  const note = e.note ? ` <span class="note">· ${escapeHtml(e.note)}</span>` : '';
  return `<a class="row" href="#/edit/${encodeURIComponent(e.id)}" data-testid="entry-row" data-id="${escapeHtml(e.id)}">
    <span class="row-main"><span class="cat">${escapeHtml(e.category)}</span>${note}${warn}</span>${amount}</a>`;
}

export function render(root, { state, params }) {
  const ym = params.month;
  const s = monthSummary(state.entries, ym);
  const free = formatINR(s.free);
  const freeClass = s.free < 0 ? ' neg' : '';
  const bars = s.byCategory.map((c) => {
    const pct = s.spent > 0 ? Math.round((c.amount / s.spent) * 100) : 0;
    return `<div class="cat-row" data-testid="cat-row" data-category="${escapeHtml(c.category)}">
      <div class="cat-head"><span>${escapeHtml(c.category)}</span><span>${formatINR(c.amount)}</span></div>
      <div class="bar-track"><div class="bar-fill" style="width:${pct}%"></div></div></div>`;
  }).join('');
  const days = s.days.map((d) => `<section class="day-group card" data-testid="day-group" data-date="${d.date}">
      <a class="day-head" href="#/day/${d.date}" data-testid="day-link"><span>${formatDayHeading(d.date)}</span><span>${formatINR(d.summary.spent)}</span></a>
      ${d.entries.map(entryRow).join('')}</section>`).join('');
  root.innerHTML = `<section class="screen">
    <header class="bar">
      <a class="nav" href="#/month/${shiftMonth(ym, -1)}" data-testid="month-prev" aria-label="Previous month">‹</a>
      <h1 data-testid="month-title">${formatMonthHeading(ym)}</h1>
      <a class="nav" href="#/month/${shiftMonth(ym, 1)}" data-testid="month-next" aria-label="Next month">›</a>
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
    ${days}
    <a class="fab" href="#/add?date=${encodeURIComponent(todayForAdd(ym))}" data-testid="add-button" aria-label="Add entry">+</a>
  </section>`;
}

// Add from a month view: default to today when viewing the current month,
// otherwise to the first of the viewed month so the entry shows up here.
function todayForAdd(ym) {
  const t = todayISO();
  return monthOf(t) === ym ? t : `${ym}-01`;
}
