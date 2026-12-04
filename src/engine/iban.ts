/** IBAN structure per country (total length) and ISO 13616 mod-97 check. */

const LENGTHS: Record<string, number> = {
  AD: 24, AT: 20, BE: 16, BG: 22, CH: 21, CY: 28, CZ: 24, DE: 22, DK: 18, EE: 20,
  ES: 24, FI: 18, FR: 27, GB: 22, GR: 27, HR: 21, HU: 28, IE: 22, IS: 26, IT: 27,
  LI: 21, LT: 20, LU: 20, LV: 21, MC: 27, MT: 31, NL: 18, NO: 15, PL: 28, PT: 25,
  RO: 24, SE: 24, SI: 19, SK: 24, SM: 27, TR: 26,
};

export type IbanResult = {
  ok: boolean;
  country?: string;
  reason?: "format" | "country" | "length" | "checksum";
};

export function normalizeIban(s: string): string {
  return s.replace(/\s+/g, "").toUpperCase();
}

export function validateIban(raw: string): IbanResult {
  const s = normalizeIban(raw);
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]+$/.test(s)) return { ok: false, reason: "format" };
  const country = s.slice(0, 2);
  const len = LENGTHS[country];
  if (len === undefined) return { ok: false, country, reason: "country" };
  if (s.length !== len) return { ok: false, country, reason: "length" };
  const rearranged = s.slice(4) + s.slice(0, 4);
  let rem = 0;
  for (const ch of rearranged) {
    const v = ch >= "A" ? ch.charCodeAt(0) - 55 : ch.charCodeAt(0) - 48;
    rem = v > 9 ? (rem * 100 + v) % 97 : (rem * 10 + v) % 97;
  }
  if (rem !== 1) return { ok: false, country, reason: "checksum" };
  return { ok: true, country };
}
