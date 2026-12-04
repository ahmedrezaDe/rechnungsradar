/** All money is handled as integer cents. Floats never touch an amount. */

export function parseCents(s: string): number | null {
  const t = s.trim();
  const m = /^([+-]?)(\d+)(?:\.(\d+))?$/.exec(t);
  if (!m) return null;
  const neg = m[1] === "-";
  const frac = (m[3] ?? "").padEnd(3, "0");
  let cents = parseInt(m[2], 10) * 100 + parseInt(frac.slice(0, 2), 10);
  if (frac.charCodeAt(2) >= 53) cents += 1; // third digit >= 5 rounds the cent up
  return neg ? -cents : cents;
}

/** VAT on a net amount, rounded half away from zero to the cent. rate is in percent. */
export function vatCents(netCents: number, ratePercent: number): number {
  const bp = Math.round(ratePercent * 100);
  const num = netCents * bp;
  const sign = num < 0 ? -1 : 1;
  const abs = Math.abs(num);
  const q = Math.floor(abs / 10000);
  const r = abs - q * 10000;
  return sign * (r >= 5000 ? q + 1 : q);
}

export function sumCents(xs: number[]): number {
  let t = 0;
  for (const x of xs) t += x;
  return t;
}

export function formatCents(cents: number, currency: string): string {
  const neg = cents < 0;
  const abs = Math.abs(cents);
  const whole = Math.floor(abs / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const frac = (abs % 100).toString().padStart(2, "0");
  return `${neg ? "-" : ""}${whole},${frac} ${currency}`;
}

/** Cents as a plain decimal string, the way e-invoice XML writes amounts. */
export function toDecimal(cents: number): string {
  const neg = cents < 0;
  const abs = Math.abs(cents);
  return `${neg ? "-" : ""}${Math.floor(abs / 100)}.${(abs % 100).toString().padStart(2, "0")}`;
}
