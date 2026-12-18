import { loadState, saveState } from '../store.js';
import { dueRecurring } from '../recurring.js';
import { todayISO, monthOf, isValidISODate } from '../dates.js';
import * as month from './month.js';
import * as entryForm from './entry-form.js';
import * as day from './day.js';
import * as settings from './settings.js';
import * as khairat from './khairat.js';
import * as cards from './cards.js';
import { showToast } from './toast.js';

let state = null;
let root = null;
// Where settings' Back returns to: the last month the user was viewing.
let lastMonthHash = '#/';

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export function getState() {
  return state;
}

// `rerender: false` is for callers that navigate away right after saving.
export function commit(next, { rerender = true } = {}) {
  saveState(localStorage, next); // throws (e.g. quota) before any in-memory change
  state = next;
  if (rerender) render();
}

export function navigate(hash) {
  if (location.hash === hash) render();
  else location.hash = hash;
}

// Route table: first path segment -> { view, parse(rest, query) -> params | null }.
// parse may return null -> fall back to current month.
const routes = {
  '': { view: month, params: () => ({ month: monthOf(todayISO()) }) },
  month: {
    view: month,
    params: (rest) => ({ month: MONTH_RE.test(rest) ? rest : monthOf(todayISO()) }),
  },
  add: {
    view: entryForm,
    params: (rest, q) => {
      // Exact id match of an item that is due now; an unknown or already handled id is a plain add form.
      const recurring = q.get('recurring') ? dueRecurring(state, todayISO()).find((r) => r.id === q.get('recurring')) : undefined;
      return {
      recurring,
      date: isValidISODate(q.get('date')) ? q.get('date') : todayISO(),
      kind: ['spend', 'earning', 'investment', 'saving', 'khairat', 'cardbill'].includes(q.get('kind')) ? q.get('kind') : 'spend',
      card: q.get('card') || '',
      amount: /^[1-9]\d{0,12}$/.test(q.get('amount') || '') ? Number(q.get('amount')) : 0,
      from: q.get('from') === 'day' ? 'day' : '',
      };
    },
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
  khairat: { view: khairat, params: () => ({ back: lastMonthHash, ym: monthOf(todayISO()) }) },
  cards: { view: cards, params: (rest, q) => ({ month: MONTH_RE.test(q.get('month') || '') ? q.get('month') : monthOf(todayISO()) }) },
  settings: { view: settings, params: () => ({ back: lastMonthHash }) },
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
  if (name === '' || (name === 'month' && MONTH_RE.test(rest))) lastMonthHash = location.hash || '#/';
  route.view.render(root, { state, params, commit, navigate });
  window.scrollTo(0, 0);
}

function boot() {
  root = document.getElementById('app');
  state = loadState(localStorage);
  window.addEventListener('hashchange', render);
  render();
  announceUpdate();
  registerOffline();
}

// Offline support is a bonus: no failure here may ever break the app.
function registerOffline() {
  try {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js', { scope: './' }).then((reg) => {
        // iOS resumes Home Screen apps instead of relaunching them, so look for a new version on every return.
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') reg.update().catch(() => {});
        });
      }).catch(() => {});
      watchForUpdate();
    }
    navigator.storage?.persist?.()?.catch?.(() => {});
  } catch { /* ignore */ }
}

const UPDATED_FLAG = 'expenses.just-updated';
const isTyping = () => /^#\/(add|edit)\b/.test(location.hash);

// When a new version takes control, reload so it is used straight away, but never while an
// entry is being typed: then wait until the user leaves the form. Data is never touched.
function watchForUpdate() {
  if (!navigator.serviceWorker.controller) return; // first install: nothing old to replace
  let reloading = false;
  const reload = () => {
    if (reloading) return;
    reloading = true;
    try { sessionStorage.setItem(UPDATED_FLAG, '1'); } catch { /* ignore */ }
    location.reload();
  };
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!isTyping()) return reload();
    const onLeave = () => { if (!isTyping()) { window.removeEventListener('hashchange', onLeave); reload(); } };
    window.addEventListener('hashchange', onLeave);
  });
}

function announceUpdate() {
  try {
    if (sessionStorage.getItem(UPDATED_FLAG)) {
      sessionStorage.removeItem(UPDATED_FLAG);
      showToast('App updated');
    }
  } catch { /* ignore */ }
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();
