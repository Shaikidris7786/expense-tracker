import { parseAmount, formatINR } from '../money.js';
import { addEntry, updateEntry, deleteEntry, categoriesFor, addRecurring, markRecurringHandled } from '../store.js';
import { dueDate } from '../recurring.js';
import { todayISO, monthOf } from '../dates.js';
import { escapeHtml } from './html.js';
import { showToast } from './toast.js';

const KIND_LABELS = { spend: 'Spend', earning: 'Earning', investment: 'Investment', saving: 'Saving', khairat: 'Khairat', cardbill: 'Card bill' };

// Plain decimal for the amount field: 45000 -> '450', 125050 -> '1250.50'.
function amountText(paise) {
  return paise % 100 === 0 ? String(paise / 100) : (paise / 100).toFixed(2);
}

export function render(root, { state, params, commit }) {
  const entry = params.entry || null;
  // A due recurring item prefills a new entry; it is only logged when Save is pressed.
  const rec = !entry && params.recurring ? params.recurring : null;
  // Fixed at render so a midnight rollover before Save cannot change which month is handled.
  const recYm = monthOf(todayISO());
  const date = entry ? entry.date : rec ? dueDate(rec, recYm) : params.date || todayISO();
  let kind = entry ? entry.kind : rec ? rec.kind : (Object.hasOwn(KIND_LABELS, params.kind) ? params.kind : 'spend');
  let category = entry ? entry.category : rec ? rec.category : null;
  const cards = state.cards || [];
  if (!entry && kind === 'cardbill' && typeof params.card === 'string' && cards.includes(params.card)) category = params.card;
  const amountValue = entry ? amountText(entry.amount) : rec ? amountText(rec.amount) : (Number.isSafeInteger(params.amount) && params.amount > 0 ? amountText(params.amount) : '');
  const src = entry || rec;
  const storedCard = src && src.kind === 'spend' && src.paidWith ? src.paidWith : '';
  let paidWith = storedCard;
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
        <span class="amount-input"><span class="prefix" aria-hidden="true" data-testid="form-amount-prefix">₹</span><input type="text" name="amount" inputmode="decimal" autocomplete="off" placeholder="0" data-testid="form-amount"${amountValue ? ` value="${escapeHtml(amountValue)}"` : ''}></span>
      </label>
      <p class="hint" data-testid="form-khairat-hint" hidden></p>
      <div class="field"><span class="field-label" id="category-label">Category</span>
        <div class="chips" role="radiogroup" aria-labelledby="category-label" data-testid="form-category"></div>
      </div>
      <div class="field" data-paidwith hidden><span class="field-label" id="paidwith-label">Paid with</span>
        <div class="chips" role="radiogroup" aria-labelledby="paidwith-label" data-testid="form-paidwith"></div>
      </div>
      <p class="hint" data-testid="form-no-cards" hidden>Add a card in Settings first</p>
      <label class="field">Date
        <input type="date" name="date" value="${escapeHtml(date)}" data-testid="form-date">
      </label>
      <label class="field switch-row" data-switch>
        <span>Avoidable</span>
        <input type="checkbox" role="switch" name="avoidable" aria-checked="false" data-testid="form-avoidable">
      </label>
      <label class="field switch-row" data-repeat hidden>
        <span>Repeat every month</span>
        <input type="checkbox" role="switch" name="repeat" aria-checked="false" data-testid="form-repeat">
      </label>
      <label class="field">Note
        <textarea name="note" rows="2" autocomplete="off" data-testid="form-note">${src ? escapeHtml(src.note) : ''}</textarea>
      </label>
      <p class="error" role="alert" data-testid="form-error" hidden></p>
      <button type="submit" class="primary" data-testid="form-save">Save</button>
      ${entry ? '<button type="button" class="danger" data-testid="form-delete">Delete</button>' : ''}
    </form>
  </section>`;

  const form = root.querySelector('form');
  const chips = form.querySelector('.chips');
  const sw = form.querySelector('[data-switch]');
  const repeatRow = form.querySelector('[data-repeat]');
  const error = form.querySelector('[data-testid=form-error]');

  const paidBox = form.querySelector('[data-paidwith]');
  const paidChips = form.querySelector('[data-testid=form-paidwith]');
  const noCards = form.querySelector('[data-testid=form-no-cards]');
  const saveBtn = form.querySelector('[data-testid=form-save]');
  function drawPaidWith() {
    // An edited card spend keeps the row even with no cards left, so it can be switched to Account.
    const show = kind === 'spend' && (cards.length > 0 || storedCard !== '');
    paidBox.hidden = !show;
    if (!show) { paidChips.innerHTML = ''; return; }
    const extra = [paidWith, storedCard].find((c) => c && !cards.includes(c));
    const names = extra ? [...cards, extra] : cards;
    const pill = (id, value, label, on) => `<label class="chip"><input type="radio" name="paidwith" value="${escapeHtml(value)}" data-testid="${id}"${on ? ' checked' : ''}><span>${escapeHtml(label)}</span></label>`;
    paidChips.innerHTML = pill('paidwith-account', '', 'Account', paidWith === '')
      + names.map((n, i) => pill(`paidwith-${i}`, n, n, n === paidWith)).join('');
  }
  const hint = form.querySelector('[data-testid=form-khairat-hint]');
  function drawHint() {
    const amt = parseAmount(form.amount.value);
    const show = kind === 'earning' && amt !== null && !(state.khairatExempt || []).includes(category);
    hint.hidden = !show;
    if (show) hint.textContent = `1% (${formatINR(Math.round(amt / 100))}) goes to Khairat`;
  }
  function drawKind() {
    const list = categoriesFor(state, kind);
    // Keep the entry's own category selectable even if it was since removed.
    const shown = entry && kind === entry.kind && !list.includes(entry.category) ? [...list, entry.category] : list;
    if (!shown.includes(category)) category = shown[0];
    chips.innerHTML = shown.map((c) =>
      `<label class="chip"><input type="radio" name="category" value="${escapeHtml(c)}"${c === category ? ' checked' : ''}><span>${escapeHtml(c)}</span></label>`).join('');
    sw.hidden = kind !== 'spend';
    // Only a brand-new entry can start a repeat; a prefilled due item already repeats.
    repeatRow.hidden = !!entry || !!rec || kind === 'cardbill';
    if (repeatRow.hidden) { form.repeat.checked = false; form.repeat.setAttribute('aria-checked', 'false'); }
    const blocked = kind === 'cardbill' && shown.length === 0;
    noCards.hidden = !blocked;
    saveBtn.disabled = blocked;
    drawPaidWith();
    if (kind !== 'spend') { form.avoidable.checked = false; form.avoidable.setAttribute('aria-checked', 'false'); }
    drawHint();
  }
  drawKind();
  if (src && src.kind === 'spend' && src.avoidable) {
    form.avoidable.checked = true;
    form.avoidable.setAttribute('aria-checked', 'true');
  }

  form.addEventListener('change', (ev) => {
    if (ev.target.name === 'avoidable' || ev.target.name === 'repeat') ev.target.setAttribute('aria-checked', String(ev.target.checked));
    if (ev.target.name === 'paidwith') paidWith = ev.target.value;
    if (ev.target.name === 'category') { category = ev.target.value; drawHint(); }
    if (ev.target.name === 'kind') {
      kind = ev.target.value;
      if (entry && kind === entry.kind) category = entry.category;
      else if (kind === 'cardbill' && typeof params.card === 'string' && cards.includes(params.card)) category = params.card;
      else category = null;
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
    if (kind === 'spend') fields.paidWith = paidWith;
    try {
      let next = entry ? updateEntry(state, entry.id, fields) : addEntry(state, fields);
      if (rec) {
        next = markRecurringHandled(next, rec.id, recYm);
      } else if (!entry && kind !== 'cardbill' && form.repeat.checked) {
        const { paidWith: pw, ...rest } = fields;
        next = addRecurring(next, {
          ...rest, ...(kind === 'spend' ? { paidWith: pw } : {}),
          day: Number(fields.date.slice(8, 10)), startYm: monthOf(fields.date), handledYm: monthOf(fields.date),
        });
      }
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
