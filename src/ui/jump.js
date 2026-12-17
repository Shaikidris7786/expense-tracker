import { escapeHtml } from './html.js';

// Calendar button: a transparent native date input laid over an icon, so a
// tap opens the OS date picker directly (works on iOS Home Screen apps too).
export function jumpButton(prefix, value) {
  return `<label class="nav jump" data-testid="${prefix}-jump" title="Go to a day">
      <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="5" width="17" height="15.5" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>
      <input type="date" value="${escapeHtml(value)}" aria-label="Go to a day" data-testid="${prefix}-${prefix === 'day' ? 'picker' : 'day-picker'}">
    </label>`;
}
