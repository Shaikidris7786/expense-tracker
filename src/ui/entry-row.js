import { formatINR } from '../money.js';
import { escapeHtml } from './html.js';

// One entry as a tappable row. `from` ('day') is passed on to the edit form
// so it can return to the day view after Save or Delete.
export function renderEntryRow(e, { from } = {}) {
  const warn = e.avoidable ? ' <span class="warn" title="Avoidable" aria-label="Avoidable">⚠</span>' : '';
  let amount;
  if (e.kind === 'earning') amount = `<span class="amt earn">+${formatINR(e.amount)}</span>`;
  else if (e.kind === 'investment') amount = `<span class="amt invest"><small>Invested</small> ${formatINR(e.amount)}</span>`;
  else if (e.kind === 'saving') amount = `<span class="amt saving"><small>Saved</small> ${formatINR(e.amount)}</span>`;
  else if (e.kind === 'khairat') amount = `<span class="amt khairat"><small>Khairat</small> ${formatINR(e.amount)}</span>`;
  else if (e.kind === 'cardbill') amount = `<span class="amt cardbill"><small>Paid</small> ${formatINR(e.amount)}</span>`;
  else amount = `<span class="amt">${formatINR(e.amount)}</span>`;
  const cardTag = e.kind === 'spend' && e.paidWith ? ` <span class="tag" data-testid="row-card">${escapeHtml(e.paidWith)}</span>` : '';
  const label = e.kind === 'cardbill' ? `Card bill · ${escapeHtml(e.category)}` : escapeHtml(e.category);
  const note = e.note ? ` <span class="note">· ${escapeHtml(e.note)}</span>` : '';
  const query = from ? `?from=${encodeURIComponent(from)}` : '';
  return `<a class="row" href="#/edit/${encodeURIComponent(e.id)}${query}" data-testid="entry-row" data-id="${escapeHtml(e.id)}">
    <span class="row-main"><span class="cat">${label}</span>${cardTag}${note}${warn}</span>${amount}</a>`;
}
