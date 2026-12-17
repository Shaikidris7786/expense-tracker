import { parseAmount, formatINR } from '../money.js';
import { addEntry, updateEntry, deleteEntry } from '../store.js';
import { todayISO, monthOf } from '../dates.js';
import { escapeHtml } from './html.js';
import { showToast } from './toast.js';

const KIND_LABELS = { spend: 'Spend', earning: 'Earning', investment: 'Investment', saving: 'Saving', khairat: 'Khairat' };

// Plain decimal for the amount field: 45000 -> '450', 125050 -> '1250.50'.
function amountText(paise) {
  return paise % 100 === 0 ? String(paise / 100) : (paise / 100).toFixed(2);
}

export function render(root, { state, params, commit }) {
  const entry = params.entry || null;
  const date = entry ? entry.date : params.date || todayISO();
  let kind = entry ? entry.kind : (Object.hasOwn(KIND_LABELS, params.kind) ? params.kind : 'spend');
  let category = entry ? entry.category : null;
  const origin = (d) => (params.from === 'day' ? `#/day/${d}` : `#/month/${monthOf(d)}`);
  // Leave the form for good: replace it in history so Back skips the stale form.
  const leave = (d) => location.replace(origin(d));

  root.innerHTML = `<section class="screen">
    <header class="bar">
      <a class="nav text" href="${origin(date)}" data-testid="form-cancel">Cancel</a>
      <h1>${entry ? 'Edit entry' : 'New entry'}</h1>
    </header>
    <form class="card form" novalidate>
      <div class="field">
        <span class="field-label" id="kind-label">Kind</span>
        <div class="segmented" role="radiogroup" aria-labelledby="kind-label">
          ${Object.keys(KIND_LABELS).map((k) => `<label><input type="radio" name="kind" value="${k}" data-testid="form-kind-${k}"${k === kind ? ' checked' : ''}><span>${KIND_LABELS[k]}</span></label>`).join('')}
        </div>
      </div>
      <label class="field">Amount
        <span class="amount-input"><span class="prefix" aria-hidden="true" data-testid="form-amount-prefix">₹</span><input type="text" name="amount" inputmode="decimal" autocomplete="off" placeholder="0" data-testid="form-amount"${entry ? ` value="${amountText(entry.amount)}"` : ''}></span>
      </label>
      <p class="hint" data-testid="form-khairat-hint" hidden></p>
      <div class="field"><span class="field-label" id="category-label">Category</span>
        <div class="chips" role="radiogroup" aria-labelledby="category-label" data-testid="form-category"></div>
      </div>
      <label class="field">Date
        <input type="date" name="date" value="${escapeHtml(date)}" data-testid="form-date">
      </label>
      <label class="field switch-row" data-switch>
        <span>Avoidable</span>
        <input type="checkbox" role="switch" name="avoidable" aria-checked="false" data-testid="form-avoidable">
      </label>
      <label class="field">Note
        <textarea name="note" rows="2" autocomplete="off" data-testid="form-note">${entry ? escapeHtml(entry.note) : ''}</textarea>
      </label>
      <p class="error" role="alert" data-testid="form-error" hidden></p>
      <button type="submit" class="primary" data-testid="form-save">Save</button>
      ${entry ? '<button type="button" class="danger" data-testid="form-delete">Delete</button>' : ''}
    </form>
  </section>`;

  const form = root.querySelector('form');
  const chips = form.querySelector('.chips');
  const sw = form.querySelector('[data-switch]');
  const error = form.querySelector('[data-testid=form-error]');

  const hint = form.querySelector('[data-testid=form-khairat-hint]');
  function drawHint() {
    const amt = parseAmount(form.amount.value);
    const show = kind === 'earning' && amt !== null && !(state.khairatExempt || []).includes(category);
    hint.hidden = !show;
    if (show) hint.textContent = `1% (${formatINR(Math.round(amt / 100))}) goes to Khairat`;
  }
  function drawKind() {
    const list = state.categories[kind];
    // Keep the entry's own category selectable even if it was since removed.
    const shown = entry && kind === entry.kind && !list.includes(entry.category) ? [...list, entry.category] : list;
    if (!shown.includes(category)) category = shown[0];
    chips.innerHTML = shown.map((c) =>
      `<label class="chip"><input type="radio" name="category" value="${escapeHtml(c)}"${c === category ? ' checked' : ''}><span>${escapeHtml(c)}</span></label>`).join('');
    sw.hidden = kind !== 'spend';
    if (kind !== 'spend') { form.avoidable.checked = false; form.avoidable.setAttribute('aria-checked', 'false'); }
    drawHint();
  }
  drawKind();
  if (entry && entry.kind === 'spend' && entry.avoidable) {
    form.avoidable.checked = true;
    form.avoidable.setAttribute('aria-checked', 'true');
  }

  form.addEventListener('change', (ev) => {
    if (ev.target.name === 'avoidable') ev.target.setAttribute('aria-checked', String(ev.target.checked));
    if (ev.target.name === 'category') { category = ev.target.value; drawHint(); }
    if (ev.target.name === 'kind') {
      kind = ev.target.value;
      drawKind();
    }
  });

  form.amount.addEventListener('input', drawHint);

  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const amount = parseAmount(form.amount.value);
    if (amount === null) {
      error.textContent = 'Enter an amount greater than 0';
      error.hidden = false;
      form.amount.focus();
      return;
    }
    const fields = {
      kind, amount, category,
      date: form.date.value,
      avoidable: kind === 'spend' && form.avoidable.checked,
      note: form.note.value,
    };
    try {
      const next = entry ? updateEntry(state, entry.id, fields) : addEntry(state, fields);
      commit(next, { rerender: false });
      showToast('Saved');
      leave(fields.date);
    } catch (e) {
      error.textContent = e.message;
      error.hidden = false;
    }
  });

  form.querySelector('[data-testid=form-delete]')?.addEventListener('click', () => {
    if (!confirm('Delete this entry?')) return;
    try {
      commit(deleteEntry(state, entry.id), { rerender: false });
    } catch (e) {
      error.textContent = e.message;
      error.hidden = false;
      return;
    }
    showToast('Deleted');
    leave(entry.date);
  });

  form.amount.focus();
}
