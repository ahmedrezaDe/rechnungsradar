import type { Invoice } from "./invoice";
import type { Finding } from "./checks";
import { formatCents } from "./money";
import { normalizeIban } from "./iban";
import { levenshtein, mad, median } from "./stats";

const LEGAL = /\b(gmbh|mbh|ag|kg|ohg|ug|se|e\.?\s?k\.?|co\.?|& co|gbr|ltd|llc|inc|b\.?v\.?|s\.?a\.?r\.?l\.?)\b\.?/gi;

export function normalizeNumber(n: string): string {
  const runs = n.toUpperCase().match(/\d+|[A-Z]+/g) ?? [];
  return runs.map((r) => (/^\d/.test(r) ? r.replace(/^0+(?=\d)/, "") : r)).join("");
}

export function supplierKey(inv: Invoice): string {
  const vat = inv.seller.vatId?.replace(/[\s.\-]/g, "").toUpperCase();
  if (vat) return `vat:${vat}`;
  const name = inv.seller.name.toLowerCase().replace(LEGAL, " ").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  return `name:${name}`;
}

const gross = (i: Invoice) => i.totals.grand ?? i.totals.payable;

function days(a: string, b: string): number {
  const p = (s: string) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
  return Math.abs(p(a) - p(b)) / 86_400_000;
}

export function findDuplicates(inv: Invoice, history: Invoice[]): Finding[] {
  const key = supplierKey(inv);
  const mine = history.filter((h) => supplierKey(h) === key);
  const num = normalizeNumber(inv.number);
  const g = gross(inv);
  const cur = inv.currency || "EUR";
  const out: Finding[] = [];

  const exact = mine.find((h) => normalizeNumber(h.number) === num && gross(h) === g);
  if (exact) {
    return [{ id: "DUP_EXACT", severity: "error", field: "number", message: `Already received: ${exact.number} from the same supplier for the same amount (${formatCents(g ?? 0, cur)}).` }];
  }
  const sameNumber = mine.find((h) => normalizeNumber(h.number) === num);
  if (sameNumber) {
    out.push({ id: "DUP_NUMBER", severity: "warn", field: "number", message: `Invoice number ${sameNumber.number} was already used by this supplier with a different amount.` });
  }
  if (g !== undefined) {
    const fuzzy = mine.find((h) => gross(h) === g && !sameNumber && levenshtein(normalizeNumber(h.number), num) <= 2);
    if (fuzzy) {
      out.push({ id: "DUP_FUZZY", severity: "warn", field: "number", message: `Same amount as ${fuzzy.number} from the same supplier and a nearly identical number. Possible resubmission.` });
    } else if (!sameNumber) {
      const near = mine.find((h) => gross(h) === g && ISO(h.issueDate) && ISO(inv.issueDate) && days(h.issueDate, inv.issueDate) <= 14);
      if (near) {
        out.push({ id: "DUP_AMOUNT_NEAR", severity: "warn", field: "totals.grand", message: `Same amount as ${near.number} from the same supplier within ${Math.round(days(near.issueDate, inv.issueDate))} days.` });
      }
    }
  }
  return out;
}

const ISO = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);

export function supplierSignals(inv: Invoice, history: Invoice[]): Finding[] {
  const key = supplierKey(inv);
  const mine = history.filter((h) => supplierKey(h) === key);
  if (mine.length === 0) {
    return [{ id: "FIRST_INVOICE", severity: "info", field: "seller", message: "First invoice from this supplier, so there is no baseline to compare against." }];
  }
  const out: Finding[] = [];
  const cur = inv.currency || "EUR";

  if (inv.iban) {
    const ibans = new Set(mine.map((h) => (h.iban ? normalizeIban(h.iban) : "")).filter(Boolean));
    const mineIban = normalizeIban(inv.iban);
    if (ibans.size > 0 && !ibans.has(mineIban)) {
      out.push({ id: "IBAN_NEW", severity: "warn", field: "iban", message: `The payment account differs from the ${mine.length} earlier invoice${mine.length > 1 ? "s" : ""} from this supplier. Confirm by phone before paying.` });
      const countries = new Set([...ibans].map((x) => x.slice(0, 2)));
      if (inv.seller.country) countries.add(inv.seller.country);
      if (!countries.has(mineIban.slice(0, 2))) {
        out.push({ id: "IBAN_COUNTRY", severity: "warn", field: "iban", message: `The new account is registered in ${mineIban.slice(0, 2)}, a country this supplier has not used before.` });
      }
    }
  }

  const g = gross(inv);
  const past = mine.map(gross).filter((x): x is number => x !== undefined);
  if (g !== undefined && past.length >= 5) {
    const m = median(past);
    const d = mad(past);
    const outlier = d > 0 ? Math.abs(0.6745 * (g - m) / d) > 3.5 : Math.abs(g - m) > m * 0.25;
    if (outlier) {
      out.push({ id: "AMOUNT_OUTLIER", severity: "warn", field: "totals.grand", message: `${formatCents(g, cur)} is far outside this supplier's usual range (median ${formatCents(Math.round(m), cur)} over ${past.length} invoices).` });
    }
  }
  return out;
}
