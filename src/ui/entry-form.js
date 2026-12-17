import { parseAmount } from '../money.js';
import { addEntry } from '../store.js';
import { todayISO, monthOf } from '../dates.js';
import { escapeHtml } from './html.js';

const KIND_LABELS = { spend: 'Spend', earning: 'Earning', investment: 'Investment' };

export function render(root, { state, params, commit, navigate }) {
  const date = params.date || todayISO();
  let kind = params.kind || 'spend';

  root.innerHTML = `<section class="screen">
    <header class="bar">
      <a class="nav text" href="#/month/${monthOf(date)}" data-testid="form-cancel">Cancel</a>
      <h1>New entry</h1>
    </header>
    <form class="card form" novalidate>
      <div class="segmented" role="radiogroup" aria-label="Kind">
        ${Object.keys(KIND_LABELS).map((k) => `<label><input type="radio" name="kind" value="${k}" data-testid="form-kind-${k}"${k === kind ? ' checked' : ''}><span>${KIND_LABELS[k]}</span></label>`).join('')}
      </div>
      <label class="field">Amount
        <input type="text" name="amount" inputmode="decimal" autocomplete="off" placeholder="0" data-testid="form-amount">
      </label>
      <div class="field">Category
        <div class="chips" data-testid="form-category"></div>
      </div>
      <label class="field">Date
        <input type="date" name="date" value="${escapeHtml(date)}" data-testid="form-date">
      </label>
      <label class="field switch-row" data-switch>
        <span>Avoidable</span>
        <input type="checkbox" role="switch" name="avoidable" aria-checked="false" data-testid="form-avoidable">
      </label>
      <label class="field">Note
        <input type="text" name="note" autocomplete="off" data-testid="form-note">
      </label>
      <p class="error" role="alert" data-testid="form-error" hidden></p>
      <button type="submit" class="primary" data-testid="form-save">Save</button>
    </form>
  </section>`;

  const form = root.querySelector('form');
  const chips = form.querySelector('.chips');
  const sw = form.querySelector('[data-switch]');
  const error = form.querySelector('[data-testid=form-error]');

  function drawKind() {
    chips.innerHTML = state.categories[kind].map((c, i) =>
      `<label class="chip"><input type="radio" name="category" value="${escapeHtml(c)}"${i === 0 ? ' checked' : ''}><span>${escapeHtml(c)}</span></label>`).join('');
    sw.hidden = kind !== 'spend';
    if (kind !== 'spend') { form.avoidable.checked = false; form.avoidable.setAttribute('aria-checked', 'false'); }
  }
  drawKind();

  form.addEventListener('change', (ev) => {
    if (ev.target.name === 'avoidable') ev.target.setAttribute('aria-checked', String(ev.target.checked));
    if (ev.target.name === 'kind') {
      kind = ev.target.value;
      drawKind();
    }
  });

  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const amount = parseAmount(form.amount.value);
    if (amount === null) {
      error.textContent = 'Enter an amount greater than 0';
      error.hidden = false;
      form.amount.focus();
      return;
    }
    const category = form.querySelector('input[name=category]:checked')?.value;
    try {
      const next = addEntry(state, {
        kind, amount, category,
        date: form.date.value,
        avoidable: kind === 'spend' && form.avoidable.checked,
        note: form.note.value,
      });
      commit(next);
      navigate(`#/month/${monthOf(form.date.value)}`);
    } catch (e) {
      error.textContent = e.message;
      error.hidden = false;
    }
  });

  form.amount.focus();
}
