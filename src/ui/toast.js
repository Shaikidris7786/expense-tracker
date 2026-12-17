// Brief status message at the bottom of the screen. Lives on <body> so it
// survives the route change that usually follows a save or delete.
let timer = null;

export function showToast(message) {
  document.querySelector('[data-testid=toast]')?.remove();
  clearTimeout(timer);
  const el = document.createElement('div');
  el.className = 'toast';
  el.setAttribute('role', 'status');
  el.dataset.testid = 'toast';
  document.body.appendChild(el);
  // Text goes in after insertion so screen readers announce the live region.
  setTimeout(() => { el.textContent = message; }, 0);
  timer = setTimeout(() => {
    el.classList.add('out');
    timer = setTimeout(() => el.remove(), 300);
  }, 1500);
}
