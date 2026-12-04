/**
 * Format check only. This does not ask VIES whether the number is registered,
 * it only says whether the string has the shape that country's VAT IDs have.
 */

const PATTERNS: Record<string, RegExp> = {
  DE: /^DE\d{9}$/,
  AT: /^ATU\d{8}$/,
  FR: /^FR[0-9A-Z]{2}\d{9}$/,
  NL: /^NL\d{9}B\d{2}$/,
  IT: /^IT\d{11}$/,
  ES: /^ES[0-9A-Z]\d{7}[0-9A-Z]$/,
  PL: /^PL\d{10}$/,
  BE: /^BE[01]\d{9}$/,
  DK: /^DK\d{8}$/,
  LU: /^LU\d{8}$/,
  CZ: /^CZ\d{8,10}$/,
};

export type VatResult = { ok: boolean; country?: string; unchecked?: boolean };

export function checkVatIdFormat(raw: string): VatResult {
  const s = raw.replace(/[\s.\-]/g, "").toUpperCase();
  if (!/^[A-Z]{2}[0-9A-Z]{2,12}$/.test(s)) return { ok: false };
  const country = s.slice(0, 2);
  const p = PATTERNS[country];
  if (!p) return { ok: true, country, unchecked: true };
  return p.test(s) ? { ok: true, country } : { ok: false, country };
}
