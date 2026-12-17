import { loadState, saveState } from '../store.js';
import { todayISO, monthOf, isValidISODate } from '../dates.js';
import { escapeHtml } from './html.js';
import * as month from './month.js';
import * as entryForm from './entry-form.js';
import * as day from './day.js';

let state = null;
let root = null;

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export function getState() {
  return state;
}

// `rerender: false` is for callers that navigate away right after saving.
export function commit(next, { rerender = true } = {}) {
  state = next;
  saveState(localStorage, state);
  if (rerender) render();
}

export function navigate(hash) {
  if (location.hash === hash) render();
  else location.hash = hash;
}

function settingsPlaceholder(el) {
  el.innerHTML = `<section class="screen">
    <header class="bar"><a class="back" href="#/" data-testid="back-link">‹ Back</a><h1>${escapeHtml('Settings')}</h1></header>
  </section>`;
}

// Route table: first path segment -> { view, parse(rest, query) -> params | null }.
// Task 8 replaces 'settings'. parse may return null -> fall back to current month.
const routes = {
  '': { view: month, params: () => ({ month: monthOf(todayISO()) }) },
  month: {
    view: month,
    params: (rest) => ({ month: MONTH_RE.test(rest) ? rest : monthOf(todayISO()) }),
  },
  add: {
    view: entryForm,
    params: (rest, q) => ({
      date: isValidISODate(q.get('date')) ? q.get('date') : todayISO(),
      kind: ['spend', 'earning', 'investment'].includes(q.get('kind')) ? q.get('kind') : 'spend',
      from: q.get('from') === 'day' ? 'day' : '',
    }),
  },
  day: {
    view: day,
    params: (rest) => (isValidISODate(rest) ? { date: rest } : null),
  },
  edit: {
    view: entryForm,
    params: (rest, q) => {
      const entry = state.entries.find((e) => e.id === safeDecode(rest));
      return entry ? { entry, from: q.get('from') === 'day' ? 'day' : '' } : null;
    },
  },
  settings: { view: { render: settingsPlaceholder }, params: () => ({}) },
};

function safeDecode(s) {
  try { return decodeURIComponent(s); } catch { return s; }
}

function parseHash(hash) {
  const [path, query = ''] = hash.replace(/^#\/?/, '').split('?');
  const [name, ...rest] = path.split('/');
  return { name, rest: rest.join('/'), query: new URLSearchParams(query) };
}

export function render() {
  if (!root || !state) return;
  const { name, rest, query } = parseHash(location.hash);
  let route = Object.hasOwn(routes, name) ? routes[name] : routes[''];
  let params = route.params(rest, query);
  if (!params) {
    route = routes[''];
    params = route.params();
  }
  route.view.render(root, { state, params, commit, navigate });
  window.scrollTo(0, 0);
}

function boot() {
  root = document.getElementById('app');
  state = loadState(localStorage);
  window.addEventListener('hashchange', render);
  render();
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();
