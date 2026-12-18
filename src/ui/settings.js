import { addCard, renameCard, deleteCard, addCategory, renameCategory, deleteCategory, setFundTarget, setKhairatExempt, updateRecurring, deleteRecurring, FALLBACK } from '../store.js';
import { cardDues } from '../summary.js';
import { toCSV } from '../csv.js';
import { planImport, applyImport } from '../importer.js';
import { formatINR, parseAmount } from '../money.js';
import { todayISO } from '../dates.js';
import { escapeHtml } from './html.js';
import { showToast } from './toast.js';

const KINDS = [['spend', 'Spend'], ['earning', 'Earning'], ['investment', 'Investment'], ['saving', 'Saving'], ['khairat', 'Khairat']];

async function exportCSV(entries) {
  const file = new File([toCSV(entries)], `expenses-${todayISO()}.csv`, { type: 'text/csv' });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: 'Expenses backup' });
      return;
    } catch (err) {
      if (err?.name === 'AbortError') return;
      // Any other failure: fall through to a plain download.
    }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

export function render(root, { state, commit, params }) {
  let current = state;
  let plan = null;
  let includeDupes = false;
  const sectionErrors = {};
  const drafts = {}; // typed-but-unsaved add-field text per kind, kept across redraws
  let focusKind = null;

  root.innerHTML = `<section class="screen">
    <header class="bar"><a class="back" href="${escapeHtml(params.back || '#/')}" data-testid="back-link">‹ Back</a><h1>Settings</h1></header>
    <div class="card pad">
      <h2>Back up</h2>
      <p class="help">Your entries live only on this phone. Back up regularly — deleting the app deletes them.</p>
      <button type="button" class="primary" data-testid="export-button">Back up (CSV)</button>
    </div>
    <div class="card pad">
      <h2>Import</h2>
      <label class="field">CSV file
        <input type="file" accept=".csv,text/csv,text/plain" data-testid="import-file">
      </label>
      <label class="field">Or paste CSV
        <textarea rows="5" autocorrect="off" autocapitalize="off" spellcheck="false" data-testid="import-text"></textarea>
      </label>
      <button type="button" class="secondary" data-action="preview">Preview</button>
      <p class="status" role="status" data-testid="import-status" hidden></p>
      <div data-slot="preview"></div>
    </div>
    <div class="card pad" data-testid="funds-settings">
      <h2>Savings funds</h2>
      <p class="help">Set an optional monthly target for each fund. Each month starts afresh.</p>
      <div data-slot="funds"></div>
    </div>
    <div class="card pad" data-testid="khairat-settings">
      <h2>Khairat</h2>
      <p class="help">Switch on the earnings that put 1% into the Khairat fund.</p>
      <div data-slot="khairat"></div>
    </div>
    <div class="card pad" data-testid="cards-settings">
      <h2>Credit cards</h2>
      <p class="help">Spends paid with a card build up its due. Pay it with a Card bill.</p>
      <div data-slot="cards"></div>
    </div>
    <div class="card pad" data-testid="recurring-settings">
      <h2>Recurring</h2>
      <p class="help">Monthly entries you are prompted to add. Nothing is logged until you tap Add.</p>
      <div data-slot="recurring"></div>
    </div>
    <div class="card pad">
      <h2>Categories</h2>
      <div data-slot="categories"></div>
    </div>
  </section>`;

  const q = (sel) => root.querySelector(sel);
  const text = q('[data-testid=import-text]');
  const file = q('[data-testid=import-file]');
  const status = q('[data-testid=import-status]');
  const previewSlot = q('[data-slot=preview]');
  const catSlot = q('[data-slot=categories]');
  const fundSlot = q('[data-slot=funds]');
  const khairatSlot = q('[data-slot=khairat]');
  const cardSlot = q('[data-slot=cards]');
  const recSlot = q('[data-slot=recurring]');

  q('[data-testid=export-button]').addEventListener('click', () => exportCSV(current.entries));

  // ---- Import ----
  function showStatus(msg) {
    status.textContent = msg || '';
    status.hidden = !msg;
  }
  function clearPreview() {
    plan = null;
    includeDupes = false;
    previewSlot.innerHTML = '';
  }
  function drawPreview() {
    if (!plan) { previewSlot.innerHTML = ''; return; }
    const chosen = includeDupes ? [...plan.rows, ...plan.duplicates] : plan.rows;
    const totals = { earning: 0, spend: 0, investment: 0, saving: 0, khairat: 0, cardbill: 0 };
    for (const r of chosen) totals[r.kind] = (totals[r.kind] || 0) + r.amount;
    const n = chosen.length;
    previewSlot.innerHTML = `<div class="preview" data-testid="import-preview">
      <p><strong>${n} to add</strong></p>
      <p>Earned ${escapeHtml(formatINR(totals.earning))} · Spent ${escapeHtml(formatINR(totals.spend))} · Invested ${escapeHtml(formatINR(totals.investment))} · Saved ${escapeHtml(formatINR(totals.saving))} · Khairat given ${escapeHtml(formatINR(totals.khairat))} · Card bills ${escapeHtml(formatINR(totals.cardbill))}</p>
      ${plan.newCards.length ? `<p>New cards: ${plan.newCards.map(escapeHtml).join(', ')}</p>` : ''}
      ${plan.newCategories.length ? `<p>New categories: ${plan.newCategories.map((c) => `${escapeHtml(c.name)} (${escapeHtml(c.kind)})`).join(', ')}</p>` : ''}
      ${plan.duplicates.length ? `<p>${plural(plan.duplicates.length, 'likely duplicate', 'likely duplicates')}</p>
        <label class="field switch-row"><span>Include duplicates</span>
          <input type="checkbox" role="switch" aria-checked="${includeDupes}" data-testid="import-include-dupes"${includeDupes ? ' checked' : ''}></label>` : ''}
      ${plan.errors.length ? `<ul class="errors">${plan.errors.map((e) => `<li class="error">Line ${escapeHtml(e.line)}: ${escapeHtml(e.reason)}</li>`).join('')}</ul>` : ''}
      <button type="button" class="primary" data-testid="import-confirm"${n === 0 ? ' disabled' : ''}>Add ${plural(n, 'entry', 'entries')}</button>
    </div>`;
  }
  function preview(source) {
    showStatus('');
    plan = planImport(current, source);
    includeDupes = false;
    drawPreview();
  }

  q('[data-action=preview]').addEventListener('click', () => preview(text.value));
  text.addEventListener('input', () => { clearPreview(); showStatus(''); });
  file.addEventListener('change', async () => {
    clearPreview();
    showStatus('');
    const f = file.files[0];
    if (!f) return;
    const source = await f.text();
    text.value = source;
    preview(source);
  });
  previewSlot.addEventListener('change', (ev) => {
    if (ev.target.dataset.testid !== 'import-include-dupes') return;
    includeDupes = ev.target.checked;
    drawPreview();
  });
  previewSlot.addEventListener('click', (ev) => {
    if (ev.target.dataset.testid !== 'import-confirm' || !plan) return;
    const added = (includeDupes ? plan.rows.length + plan.duplicates.length : plan.rows.length);
    let next;
    try {
      next = applyImport(current, plan, { includeDuplicates: includeDupes });
      commit(next, { rerender: false });
    } catch (err) {
      previewSlot.querySelector('[data-slot=import-error]')?.remove();
      previewSlot.querySelector('.preview')?.insertAdjacentHTML('beforeend', `<p class="error" role="alert" data-slot="import-error">${escapeHtml(err.message)}</p>`);
      return;
    }
    current = next;
    text.value = '';
    file.value = '';
    clearPreview();
    drawAll();
    showStatus(`Added ${plural(added, 'entry', 'entries')}`);
  });

  // ---- Categories ----
  function drawCategories() {
    catSlot.innerHTML = KINDS.map(([kind, label]) => `<section class="cat-section" data-testid="cat-section-${kind}">
      <h3>${label}</h3>
      <ul class="cat-list" data-testid="cat-list-${kind}">
        ${current.categories[kind].map((name) => `<li class="cat-item" data-name="${escapeHtml(name)}">
          <span class="cat-name">${escapeHtml(name)}</span>
          <button type="button" class="link" data-action="rename" data-kind="${kind}">Rename</button>
          ${name === FALLBACK[kind] ? '' : `<button type="button" class="link danger-text" data-action="delete" data-kind="${kind}">Delete</button>`}
        </li>`).join('')}
      </ul>
      <form class="cat-add" data-kind="${kind}">
        <input type="text" autocomplete="off" placeholder="New ${label.toLowerCase()} category" aria-label="New ${label.toLowerCase()} category" value="${escapeHtml(drafts[kind] || '')}" data-testid="cat-add-${kind}">
        <button type="submit" data-testid="cat-add-${kind}-button">Add</button>
      </form>
      <p class="error" role="alert"${sectionErrors[kind] ? '' : ' hidden'}>${escapeHtml(sectionErrors[kind] || '')}</p>
    </section>`).join('');
    if (focusKind) catSlot.querySelector(`[data-testid=cat-add-${focusKind}]`)?.focus();
    focusKind = null;
  }

  // ---- Savings funds ----
  const rupees = (paise) => (paise % 100 === 0 ? String(paise / 100) : (paise / 100).toFixed(2));
  function drawFunds() {
    const list = current.categories.saving;
    fundSlot.innerHTML = `<ul class="cat-list">
      ${list.map((name, i) => `<li class="cat-item fund-item" data-name="${escapeHtml(name)}" data-index="${i}">
        <span class="cat-name">${escapeHtml(name)}</span>
        <input type="text" inputmode="decimal" autocomplete="off" placeholder="No target" aria-label="Monthly target for ${escapeHtml(name)}" class="fund-target" data-testid="fund-target-${i}" value="${Object.hasOwn(current.fundTargets, name) && current.fundTargets[name] ? escapeHtml(rupees(current.fundTargets[name])) : ''}">
        <button type="button" class="link" data-action="rename" data-kind="saving">Rename</button>
        ${name === FALLBACK.saving ? '' : '<button type="button" class="link danger-text" data-action="delete" data-kind="saving">Delete</button>'}
      </li>`).join('')}
    </ul>
    <form class="cat-add" data-kind="fund">
      <input type="text" autocomplete="off" placeholder="New fund" aria-label="New fund" value="${escapeHtml(drafts.fund || '')}" data-testid="fund-add">
      <button type="submit" data-testid="fund-add-button">Add</button>
    </form>
    <p class="error" role="alert"${sectionErrors.fund ? '' : ' hidden'}>${escapeHtml(sectionErrors.fund || '')}</p>`;
    if (focusKind === 'fund') fundSlot.querySelector('[data-testid=fund-add]')?.focus();
    if (focusKind === 'fund') focusKind = null;
  }

  function showFundError(msg) {
    sectionErrors.fund = msg;
    const p = fundSlot.querySelector('p.error');
    p.textContent = msg;
    p.hidden = !msg;
  }

  // Saves without redrawing, so a tap on a neighbouring button is never lost.
  fundSlot.addEventListener('change', (ev) => {
    const input = ev.target.closest('input.fund-target');
    if (!input) return;
    const name = input.closest('li').dataset.name;
    const raw = input.value.trim();
    const paise = /^[0₹,\s.]*$/.test(raw) ? 0 : parseAmount(raw);
    if (paise === null) { showFundError('Enter a target like 5000 or 5000.50, or leave it empty.'); return; }
    try {
      const next = setFundTarget(current, name, paise);
      commit(next, { rerender: false });
      current = next;
    } catch (err) { showFundError(err.message); return; }
    showFundError('');
    input.value = paise ? rupees(paise) : '';
    showToast('Saved');
  });
  fundSlot.addEventListener('input', (ev) => {
    if (ev.target.dataset.testid === 'fund-add') drafts.fund = ev.target.value;
  });
  fundSlot.addEventListener('submit', (ev) => {
    ev.preventDefault();
    apply('fund', (s) => addCategory(s, 'saving', drafts.fund || ''), true);
  });
  fundSlot.addEventListener('click', (ev) => {
    const btn = ev.target.closest('button[data-action]');
    if (!btn) return;
    const name = btn.closest('li').dataset.name;
    if (btn.dataset.action === 'rename') {
      const next = prompt('Rename category', name);
      if (next === null || next === name) return;
      apply('fund', (s) => renameCategory(s, 'saving', name, next));
    } else if (confirm(`Delete "${name}"? Its entries move to ${FALLBACK.saving}.`)) {
      apply('fund', (s) => deleteCategory(s, 'saving', name));
    }
  });

  // ---- Khairat switches ----
  function drawKhairat() {
    khairatSlot.innerHTML = current.categories.earning.map((name, i) => `<label class="field switch-row">
      <span>${escapeHtml(name)}</span>
      <input type="checkbox" role="switch" data-testid="khairat-switch-${i}" data-name="${escapeHtml(name)}" aria-checked="${!current.khairatExempt.includes(name)}"${current.khairatExempt.includes(name) ? '' : ' checked'}>
    </label>`).join('');
  }
  khairatSlot.addEventListener('change', (ev) => {
    const input = ev.target.closest('input[data-name]');
    if (!input) return;
    try {
      const next = setKhairatExempt(current, input.dataset.name, !input.checked);
      commit(next, { rerender: false });
      current = next;
      input.setAttribute('aria-checked', String(input.checked));
    } catch {
      drawKhairat();
    }
  });

  // ---- Credit cards ----
  function drawCards() {
    const dues = new Map(cardDues(current.entries, current.cards, '9999-12').rows.map((r) => [r.name, r.due]));
    cardSlot.innerHTML = `<ul class="cat-list">
      ${current.cards.map((name) => {
        const due = dues.get(name) || 0;
        const note = due > 0 ? `${formatINR(due)} still due` : due < 0 ? `Credit ${formatINR(-due)}` : '';
        return `<li class="cat-item card-item" data-name="${escapeHtml(name)}">
          <span class="cat-name">${escapeHtml(name)}${note ? ` <span class="card-due-note${due < 0 ? ' credit' : ''}" data-testid="card-due-note">${escapeHtml(note)}</span>` : ''}</span>
          <button type="button" class="link" data-action="rename" data-testid="card-rename">Rename</button>
          <button type="button" class="link danger-text" data-action="remove" data-testid="card-remove"${due !== 0 ? ' disabled' : ''}>Remove</button>
        </li>`;
      }).join('')}
    </ul>
    <form class="cat-add" data-kind="card">
      <input type="text" autocomplete="off" placeholder="New card" aria-label="New card" value="${escapeHtml(drafts.card || '')}" data-testid="card-add">
      <button type="submit" data-testid="card-add-button">Add card</button>
    </form>
    <p class="error" role="alert"${sectionErrors.card ? '' : ' hidden'}>${escapeHtml(sectionErrors.card || '')}</p>`;
    if (focusKind === 'card') cardSlot.querySelector('[data-testid=card-add]')?.focus();
    if (focusKind === 'card') focusKind = null;
  }
  cardSlot.addEventListener('input', (ev) => {
    if (ev.target.dataset.testid === 'card-add') drafts.card = ev.target.value;
  });
  cardSlot.addEventListener('submit', (ev) => {
    ev.preventDefault();
    apply('card', (s) => addCard(s, drafts.card || ''), true);
  });
  cardSlot.addEventListener('click', (ev) => {
    const btn = ev.target.closest('button[data-action]');
    if (!btn || btn.disabled) return;
    const name = btn.closest('li').dataset.name;
    if (btn.dataset.action === 'rename') {
      const next = prompt('Rename card', name);
      if (next === null || next === name) return;
      apply('card', (s) => renameCard(s, name, next));
    } else if (confirm(`Remove "${name}"? Past entries keep its name.`)) {
      apply('card', (s) => deleteCard(s, name));
    }
  });

  // ---- Recurring ----
  function drawRecurring() {
    const list = current.recurring || [];
    recSlot.innerHTML = list.length ? `<ul class="cat-list">
      ${list.map((r, i) => `<li class="cat-item recurring-item" data-testid="recurring-item" data-id="${escapeHtml(r.id)}">
        <span class="cat-name">${escapeHtml(r.category)} · ${escapeHtml(formatINR(r.amount))} · day ${r.day}</span>
        <input type="text" inputmode="decimal" autocomplete="off" aria-label="Amount for ${escapeHtml(r.category)}" class="fund-target recurring-amount" data-testid="recurring-amount-${i}" value="${escapeHtml(rupees(r.amount))}">
        <select class="recurring-day" aria-label="Day of month for ${escapeHtml(r.category)}" data-testid="recurring-day-${i}">
          ${Array.from({ length: 31 }, (_, d) => `<option value="${d + 1}"${d + 1 === r.day ? ' selected' : ''}>${d + 1}</option>`).join('')}
        </select>
        <button type="button" class="link danger-text" data-action="delete-recurring" data-testid="recurring-delete">Delete</button>
      </li>`).join('')}
    </ul>` : '<p class="help">Turn on Repeat every month when adding an entry.</p>';
    recSlot.insertAdjacentHTML('beforeend', `<p class="error" role="alert"${sectionErrors.recurring ? '' : ' hidden'}>${escapeHtml(sectionErrors.recurring || '')}</p>`);
  }
  function showRecurringError(msg) {
    sectionErrors.recurring = msg;
    const p = recSlot.querySelector('p.error');
    p.textContent = msg;
    p.hidden = !msg;
  }
  function saveRecurring(li, fields) {
    try {
      const next = updateRecurring(current, li.dataset.id, fields);
      commit(next, { rerender: false });
      current = next;
    } catch (err) { showRecurringError(err.message); return false; }
    showRecurringError('');
    const r = current.recurring.find((x) => x.id === li.dataset.id);
    li.querySelector('.cat-name').textContent = `${r.category} · ${formatINR(r.amount)} · day ${r.day}`;
    li.querySelector('.recurring-amount').value = rupees(r.amount);
    showToast('Saved');
    return true;
  }
  recSlot.addEventListener('change', (ev) => {
    const li = ev.target.closest('li[data-id]');
    if (!li) return;
    if (ev.target.matches('.recurring-amount')) {
      const paise = parseAmount(ev.target.value.trim());
      if (paise === null || paise <= 0) { showRecurringError('Enter an amount like 5000 or 5000.50.'); return; }
      saveRecurring(li, { amount: paise });
    } else if (ev.target.matches('.recurring-day')) {
      saveRecurring(li, { day: Number(ev.target.value) });
    }
  });
  recSlot.addEventListener('click', (ev) => {
    const btn = ev.target.closest('button[data-action=delete-recurring]');
    if (!btn) return;
    const li = btn.closest('li');
    const r = current.recurring.find((x) => x.id === li.dataset.id);
    if (!r || !confirm(`Delete the monthly ${r.category} entry? Past entries stay.`)) return;
    try {
      const next = deleteRecurring(current, r.id);
      commit(next, { rerender: false });
      current = next;
    } catch (err) { showRecurringError(err.message); return; }
    sectionErrors.recurring = '';
    drawRecurring();
  });

  function drawAll() {
    drawCategories();
    drawCards();
    drawFunds();
    drawKhairat();
    drawRecurring();
  }

  // Run a store operation; show its error inline, otherwise save and redraw.
  function apply(kind, op, adding = false) {
    try {
      const next = op(current);
      commit(next, { rerender: false });
      current = next;
      sectionErrors[kind] = '';
      if (adding) drafts[kind] = '';
      clearPreview(); // a plan made before the change may now be stale
    } catch (err) {
      sectionErrors[kind] = err.message;
      if (adding) focusKind = kind;
    }
    drawAll();
  }

  catSlot.addEventListener('input', (ev) => {
    const form = ev.target.closest('form.cat-add');
    if (form) drafts[form.dataset.kind] = ev.target.value;
  });
  catSlot.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const kind = ev.target.dataset.kind;
    apply(kind, (s) => addCategory(s, kind, drafts[kind] || ''), true);
  });
  catSlot.addEventListener('click', (ev) => {
    const btn = ev.target.closest('button[data-action]');
    if (!btn) return;
    const kind = btn.dataset.kind;
    const name = btn.closest('li').dataset.name;
    if (btn.dataset.action === 'rename') {
      const next = prompt('Rename category', name);
      if (next === null || next === name) return;
      apply(kind, (s) => renameCategory(s, kind, name, next));
    } else if (confirm(`Delete "${name}"? Its entries move to ${FALLBACK[kind]}.${kind === 'earning' && current.khairatExempt.includes(name) ? ' Those entries will then set aside 1% for Khairat.' : ''}`)) {
      apply(kind, (s) => deleteCategory(s, kind, name));
    }
  });

  drawAll();
}
