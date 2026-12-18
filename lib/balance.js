/**
 * Balance helpers shared by the local Node server (server.js) and the
 * Vercel Function (api/index.js). No dependencies, no I/O.
 */

export const USSD_CODE = '*170#';
export const INVALID_MMI_TEXT = 'Invalid MMI code. Please check the code and try again.';
export const MAX_AMOUNT = 99_999_999.99;

export const DEFAULT_BALANCE = Object.freeze({
  currentBalance: 555.14,
  availableBalance: 555.14,
  currency: 'GHS',
});

export const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
export const isAmount = (n) => typeof n === 'number' && Number.isFinite(n);

export function cleanAmount(value) {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (!isAmount(n) || n < 0 || n > MAX_AMOUNT) return null;
  return round2(n);
}

export function normalizeStored(raw, fallback = DEFAULT_BALANCE) {
  if (!raw || typeof raw !== 'object') return null;
  const current = cleanAmount(raw.currentBalance);
  const available = cleanAmount(raw.availableBalance);
  if (current === null || available === null) return null;
  return {
    currentBalance: current,
    availableBalance: available,
    currency: typeof raw.currency === 'string' && raw.currency.trim() ? raw.currency.trim().slice(0, 6) : fallback.currency,
    updatedAt: typeof raw.updatedAt === 'string' && !Number.isNaN(Date.parse(raw.updatedAt)) ? raw.updatedAt : new Date().toISOString(),
  };
}

export function defaultBalance() {
  return { ...DEFAULT_BALANCE, updatedAt: new Date().toISOString() };
}

export function nextTimestamp(previous) {
  let now = Date.now();
  const prev = Date.parse(previous);
  if (!Number.isNaN(prev) && now <= prev) now = prev + 1;
  return new Date(now).toISOString();
}

export function formatAmount(amount) {
  return Number(amount).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function ussdText(b) {
  return (
    `Current Balance: ${b.currency} ${formatAmount(b.currentBalance)}, ` +
    `Available Balance: ${b.currency} ${formatAmount(b.availableBalance)}`
  );
}
