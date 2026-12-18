import { formatINR } from '../money.js';
import { monthSummary, khairatHistory, fundProgress, cardDues } from '../summary.js';
import { shiftMonth, formatMonthHeading, formatDayHeading, todayISO, monthOf } from '../dates.js';
import { escapeHtml } from './html.js';
import { renderEntryRow } from './entry-row.js';
import { jumpButton } from './jump.js';
import { dueRecurring, dueDate } from '../recurring.js';
import { markRecurringHandled } from '../store.js';
import { showToast } from './toast.js';

export function render(root, { state, params, navigate, commit }) {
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
  const kh = khairatHistory(state.entries, state.khairatExempt, ym);
  const khairatCard = kh.months.length
    ? `<a class="card khairat-card" href="#/khairat" data-testid="khairat-card">
      <h2>Khairat fund</h2>
      <div class="kv"><span>Set aside this month</span><span data-testid="khairat-month-setaside">${formatINR(s.khairatSetAside)}</span></div>
      <div class="kv"><span>Given this month</span><span data-testid="khairat-month-given">${formatINR(s.khairatGiven)}</span></div>
      <div class="kv"><span>Fund balance</span><strong class="${kh.balance < 0 ? 'neg' : ''}" data-testid="khairat-balance">${formatINR(kh.balance)}</strong></div></a>`
    : `<a class="card khairat-card" href="#/khairat" data-testid="khairat-card"><h2>Khairat fund</h2><p class="help">1% of your earnings will build up here.</p></a>`;
  const dues = cardDues(state.entries, state.cards, ym);
  const cardsCard = (state.cards.length > 0 || dues.rows.length > 0)
    ? `<a class="card cards-card" href="#/cards?month=${ym}" data-testid="cards-card">
      <h2>Cards</h2>
      <div class="kv"><span>Card spends this month</span><span data-testid="cards-month-spent">${formatINR(s.cardSpent)}</span></div>
      <div class="kv"><span>Card due</span><strong class="${dues.total < 0 ? 'credit' : ''}" data-testid="cards-total-due">${dues.total < 0 ? `Credit ${formatINR(-dues.total)}` : `Due ${formatINR(dues.total)}`}</strong></div></a>`
    : '';
  const funds = fundProgress(state, ym);
  const fundsCard = funds.length
    ? `<div class="card funds-card" data-testid="funds-card"><h2>Savings funds</h2>${funds.map((f) => {
      const pct = f.target > 0 ? Math.min(100, Math.round((f.savedThisMonth / f.target) * 100)) : 0;
      return `<div class="fund-row" data-testid="fund-row" data-fund="${escapeHtml(f.name)}">
        <div class="cat-head"><span>${escapeHtml(f.name)}</span><span>${f.target > 0 ? `${formatINR(f.savedThisMonth)} of ${formatINR(f.target)}` : formatINR(f.savedThisMonth)}${f.met ? ' <span class="fund-met" data-testid="fund-met" aria-label="Target met">✓</span>' : ''}</span></div>
        ${f.target > 0 ? `<div class="bar-track"><div class="bar-fill fund-fill" style="width:${pct}%${f.savedThisMonth > 0 ? ';min-width:4px' : ''}"></div></div>` : ''}</div>`;
    }).join('')}</div>`
    : '';
  const today = todayISO();
  const due = monthOf(today) === ym ? dueRecurring(state, today) : [];
  const dueCard = due.length
    ? `<div class="card due-card" data-testid="due-card"><h2>Due</h2>${due.map((r) => `<div class="due-row" data-testid="due-row" data-id="${escapeHtml(r.id)}">
        <div class="due-info"><span class="due-title">${escapeHtml(r.category)} · ${formatINR(r.amount)}</span><span class="due-date">${formatDayHeading(dueDate(r, ym))}</span></div>
        <a class="due-btn due-add" href="#/add?recurring=${encodeURIComponent(r.id)}" data-testid="due-add">Add</a>
        <button type="button" class="due-btn due-skip" data-testid="due-skip">Skip</button></div>`).join('')}</div>`
    : '';
  const days = s.days.map((d) => `<section class="day-group card" data-testid="day-group" data-date="${d.date}">
      <a class="day-head" href="#/day/${d.date}" data-testid="day-link"><span>${formatDayHeading(d.date)}</span>${d.summary.spent > 0 ? `<span>${formatINR(d.summary.spent)}</span>` : ''}</a>
      ${d.entries.map((e) => renderEntryRow(e)).join('')}</section>`).join('');
  root.innerHTML = `<section class="screen">
    <header class="bar">
      <a class="nav" href="#/month/${shiftMonth(ym, -1)}" data-testid="month-prev" aria-label="Previous month">‹</a>
      <h1 data-testid="month-title">${formatMonthHeading(ym)}</h1>
      <a class="nav" href="#/month/${shiftMonth(ym, 1)}" data-testid="month-next" aria-label="Next month">›</a>
      ${jumpButton('month', '')}
      <a class="nav gear" href="#/settings" data-testid="settings-link" aria-label="Settings"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg></a>
    </header>
    <div class="tiles">
      <div class="tile"><span class="label">Earned</span><span class="value earn" data-testid="total-earned">${formatINR(s.earned)}</span></div>
      <div class="tile"><span class="label">Spent</span><span class="value" data-testid="total-spent">${formatINR(s.spent)}</span></div>
      <div class="tile"><span class="label">Invested</span><span class="value" data-testid="total-invested">${formatINR(s.invested)}</span></div>
      <div class="tile"><span class="label">Free</span><span class="value${freeClass}" data-testid="total-free">${free}</span></div>
    </div>
    <p class="month-subline" data-testid="month-subline">Saved ${formatINR(s.saved)} · Khairat set aside ${formatINR(s.khairatSetAside)}</p>
    <p class="avoidable-line">Avoidable <strong data-testid="total-avoidable">${formatINR(s.avoidable)}</strong></p>
    ${bars ? `<div class="card cats">${bars}</div>` : ''}
    ${dueCard}
    ${cardsCard}
    ${khairatCard}
    ${fundsCard}
    ${days || '<div class="card empty" data-testid="empty-month">No entries this month yet. Tap Add to add one.</div>'}
    <a class="add-bar" href="#/add?date=${encodeURIComponent(todayForAdd(ym))}" data-testid="add-button" aria-label="Add entry">Add</a>
  </section>`;
  root.querySelector('[data-testid=due-card]')?.addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-testid=due-skip]');
    if (!btn) return;
    const id = btn.closest('[data-id]').dataset.id;
    try {
      commit(markRecurringHandled(state, id, ym));
    } catch (e) {
      showToast(e.message);
      return;
    }
    showToast('Skipped for this month');
  });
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
