import { formatINR } from '../money.js';
import { khairatHistory } from '../summary.js';
import { formatMonthHeading } from '../dates.js';
import { escapeHtml } from './html.js';

export function render(root, { state, params }) {
  const h = khairatHistory(state.entries, state.khairatExempt, params.ym);
  const rows = h.months.map((m) => `<div class="khairat-month card" data-testid="khairat-month" data-ym="${m.ym}">
      <h2>${formatMonthHeading(m.ym)}</h2>
      <div class="kv"><span>Set aside</span><span>${formatINR(m.setAside)}</span></div>
      <div class="kv"><span>Given</span><span>${formatINR(m.given)}</span></div>
      <div class="kv"><span>Balance after</span><strong class="${m.balanceAfter < 0 ? 'neg' : ''}">${formatINR(m.balanceAfter)}</strong></div></div>`).join('');
  root.innerHTML = `<section class="screen">
    <header class="bar"><a class="back" href="${escapeHtml(params.back || '#/')}" data-testid="back-link">‹ Back</a><h1 data-testid="khairat-title">Khairat fund</h1></header>
    <div class="tiles single"><div class="tile khairat-total-tile"><span class="label">Balance</span><span class="value${h.balance < 0 ? ' neg' : ''}" data-testid="khairat-total">${formatINR(h.balance)}</span></div></div>
    <a class="primary-link spaced" href="#/add?kind=khairat" data-testid="khairat-give">Give Khairat</a>
    ${rows || '<div class="card empty" data-testid="khairat-empty">1% of your earnings will build up here.</div>'}
  </section>`;
}
