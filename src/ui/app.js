import { loadState, saveState } from '../store.js';
import { todayISO, monthOf, isValidISODate } from '../dates.js';
import { escapeHtml } from './html.js';
import * as month from './month.js';
import * as entryForm from './entry-form.js';

let state = null;
let root = null;

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export function getState() {
  return state;
}

export function commit(next) {
  state = next;
  saveState(localStorage, state);
  render();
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
// Tasks 7 and 8 add 'day', 'edit' and replace 'settings'.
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
    }),
  },
  settings: { view: { render: settingsPlaceholder }, params: () => ({}) },
};

function parseHash(hash) {
  const [path, query = ''] = hash.replace(/^#\/?/, '').split('?');
  const [name, ...rest] = path.split('/');
  return { name, rest: rest.join('/'), query: new URLSearchParams(query) };
}

export function render() {
  if (!root || !state) return;
  const { name, rest, query } = parseHash(location.hash);
  const route = Object.hasOwn(routes, name) ? routes[name] : routes[''];
  const params = route.params(rest, query);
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
