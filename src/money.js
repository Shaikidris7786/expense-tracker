// Amounts are integer paise. parseAmount returns paise or null if invalid.
export function parseAmount(input) {
  const s = String(input).replace(/[₹,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const [whole, frac = ''] = s.split('.');
  const paise = Number(whole) * 100 + Number(frac.padEnd(2, '0'));
  return paise > 0 && Number.isSafeInteger(paise) ? paise : null;
}

const fmt0 = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 0 });
const fmt2 = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function formatINR(paise) {
  const abs = Math.abs(paise);
  const text = '₹' + (abs % 100 === 0 ? fmt0.format(abs / 100) : fmt2.format(abs / 100));
  return paise < 0 ? '−' + text : text;
}
