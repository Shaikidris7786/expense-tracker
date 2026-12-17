import { addCategory, renameCategory, deleteCategory, FALLBACK } from '../store.js';
import { toCSV } from '../csv.js';
import { planImport, applyImport } from '../importer.js';
import { formatINR } from '../money.js';
import { todayISO } from '../dates.js';
import { escapeHtml } from './html.js';

const KINDS = [['spend', 'Spend'], ['earning', 'Earning'], ['investment', 'Investment']];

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
    const totals = { earning: 0, spend: 0, investment: 0 };
    for (const r of chosen) totals[r.kind] += r.amount;
    const n = chosen.length;
    previewSlot.innerHTML = `<div class="preview" data-testid="import-preview">
      <p><strong>${n} to add</strong></p>
      <p>Earned ${escapeHtml(formatINR(totals.earning))} · Spent ${escapeHtml(formatINR(totals.spend))} · Invested ${escapeHtml(formatINR(totals.investment))}</p>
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
    drawCategories();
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
    drawCategories();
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
    } else if (confirm(`Delete "${name}"? Its entries move to ${FALLBACK[kind]}.`)) {
      apply(kind, (s) => deleteCategory(s, kind, name));
    }
  });

  drawCategories();
}
