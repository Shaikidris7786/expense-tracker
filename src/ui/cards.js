import { formatINR } from '../money.js';
import { cardDues } from '../summary.js';
import { escapeHtml } from './html.js';

const dueText = (due) => (due < 0 ? `Credit ${formatINR(-due)}` : `Due ${formatINR(due)}`);

export function render(root, { state, params }) {
  const ym = params.month;
  const d = cardDues(state.entries, state.cards, ym);
  const rows = d.rows.map((r) => {
    const pay = !r.removed
      ? `<a class="card-pay" href="#/add?kind=cardbill&card=${encodeURIComponent(r.name)}${r.due > 0 ? `&amount=${r.due}` : ''}" data-testid="card-pay">Pay bill</a>`
      : '';
    return `<div class="card card-row" data-testid="card-row" data-card="${escapeHtml(r.name)}">
      <div class="kv"><span class="card-name">${escapeHtml(r.name)}${r.removed ? ' (removed)' : ''}</span><strong class="${r.due < 0 ? 'credit' : ''}" data-testid="card-due">${dueText(r.due)}</strong></div>
      <div class="kv"><span>Spent this month</span><span data-testid="card-month-spent">${formatINR(r.spentThisMonth)}</span></div>
      ${pay}</div>`;
  }).join('');
  root.innerHTML = `<section class="screen">
    <header class="bar"><a class="back" href="#/month/${ym}" data-testid="back-link">‹ Back</a><h1 data-testid="cards-title">Cards</h1></header>
    <div class="tiles single"><div class="tile cards-total-tile"><span class="label">${d.total < 0 ? 'Total credit' : 'Total due'}</span><span class="value${d.total < 0 ? ' credit' : ''}" data-testid="cards-total">${formatINR(Math.abs(d.total))}</span></div></div>
    ${rows || '<div class="card empty" data-testid="cards-empty">No cards yet. Add one in <a href="#/settings" class="inline-link">Settings</a>.</div>'}
  </section>`;
}
