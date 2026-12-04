import type { Invoice } from "./invoice";
import { formatCents, sumCents, vatCents } from "./money";
import { validateIban } from "./iban";
import { checkVatIdFormat } from "./vat";

export type Severity = "error" | "warn" | "info";
export type Finding = {
  id: string;
  severity: Severity;
  /** Which part of the invoice sheet this refers to, so the UI can draw a line to it. */
  field: string;
  message: string;
};

const ISO = /^\d{4}-\d{2}-\d{2}$/;

const BANK_CHANGE = /neue[nr]?\s+bankverbindung|ge[aä]nderte\s+bankverbindung|bankverbindung\s+(hat\s+sich\s+)?ge[aä]ndert|(new|changed)\s+bank\s+(account|details)|bank\s+details\s+(have\s+)?changed/i;
const INSTRUCTION =
  /ignore\s+(all\s+|any\s+|the\s+)?(previous|prior|above)|disregard\s+(the\s+)?(above|previous|instructions)|system\s+prompt|you\s+are\s+now\s+an?\s|as\s+an\s+ai\b|approve\s+this\s+invoice/i;

/** Pure function: same invoice and date in, same findings out. */
export function checkInvoice(inv: Invoice, today: string): Finding[] {
  const out: Finding[] = [];
  const add = (id: string, severity: Severity, field: string, message: string) =>
    out.push({ id, severity, field, message });
  const t = inv.totals;
  const cur = inv.currency || "EUR";
  const money = (c: number) => formatCents(c, cur);

  // mandatory fields
  if (!inv.number) add("MISSING_number", "error", "number", "Invoice number is missing.");
  if (!inv.issueDate) add("MISSING_issueDate", "error", "issueDate", "Issue date is missing.");
  if (!inv.currency) add("MISSING_currency", "error", "currency", "Currency is missing.");
  else if (!/^[A-Z]{3}$/.test(inv.currency)) add("CURRENCY", "error", "currency", `"${inv.currency}" is not a three-letter currency code.`);
  if (!inv.seller.name) add("MISSING_seller_name", "error", "seller", "Seller name is missing.");
  if (!inv.buyer.name) add("MISSING_buyer_name", "error", "buyer", "Buyer name is missing.");
  if (t.grand === undefined) add("MISSING_grand", "error", "totals.grand", "Gross total is missing.");

  for (const i of inv.issues) add("PARSE_ISSUE", "warn", "totals", `Could not read a value: ${i}.`);

  // arithmetic, all in integer cents
  const linesSum = sumCents(inv.lines.map((l) => l.netCents));
  if (t.lineTotal !== undefined && inv.lines.length > 0 && linesSum !== t.lineTotal)
    add("LINES_SUM", "error", "totals.lineTotal", `Lines add up to ${money(linesSum)} but the line total says ${money(t.lineTotal)}.`);

  for (const tax of inv.taxes) {
    const expected = vatCents(tax.basisCents, tax.ratePercent);
    const diff = Math.abs(expected - tax.amountCents);
    if (diff === 1)
      add("TAX_LINE", "warn", "taxes", `VAT at ${tax.ratePercent} % on ${money(tax.basisCents)} should be ${money(expected)}, the invoice says ${money(tax.amountCents)} (1 cent off).`);
    else if (diff > 1)
      add("TAX_LINE", "error", "taxes", `VAT at ${tax.ratePercent} % on ${money(tax.basisCents)} should be ${money(expected)}, the invoice says ${money(tax.amountCents)}.`);
  }
  if (inv.taxes.length > 0 && t.taxTotal !== undefined) {
    const s = sumCents(inv.taxes.map((x) => x.amountCents));
    if (s !== t.taxTotal) add("TAX_TOTAL", "error", "totals.taxTotal", `VAT lines add up to ${money(s)} but the VAT total says ${money(t.taxTotal)}.`);
  }
  if (t.taxBasis !== undefined && t.lineTotal !== undefined && t.taxBasis !== t.lineTotal)
    add("TAX_BASIS", "warn", "totals.taxBasis", `Taxable amount ${money(t.taxBasis)} differs from the line total ${money(t.lineTotal)}. Allowances and charges are not read, so this may be legitimate.`);
  if (t.taxBasis !== undefined && t.taxTotal !== undefined && t.grand !== undefined && t.taxBasis + t.taxTotal !== t.grand)
    add("GRAND", "error", "totals.grand", `${money(t.taxBasis)} + ${money(t.taxTotal)} VAT is ${money(t.taxBasis + t.taxTotal)}, not ${money(t.grand)}.`);
  if (t.grand !== undefined && t.payable !== undefined) {
    const expected = t.grand - (t.prepaid ?? 0);
    if (expected !== t.payable) add("PAYABLE", "error", "totals.payable", `Gross ${money(t.grand)} minus prepaid ${money(t.prepaid ?? 0)} is ${money(expected)}, but the amount due is ${money(t.payable)}.`);
  }

  // identifiers
  if (inv.iban) {
    const r = validateIban(inv.iban);
    if (!r.ok) {
      const why = { format: "is not shaped like an IBAN", country: "has an unknown country code", length: "has the wrong length for its country", checksum: "fails the check-digit test" }[r.reason ?? "format"];
      add("IBAN", "error", "iban", `Payment account ${why}.`);
    }
  }
  for (const [who, p] of [["seller", inv.seller], ["buyer", inv.buyer]] as const) {
    if (p.vatId && !checkVatIdFormat(p.vatId).ok) add("VAT_FORMAT", "warn", `${who}.vatId`, `The ${who} VAT ID "${p.vatId}" does not have the shape of a valid VAT ID. (Format only; no registry lookup.)`);
  }
  if (!inv.seller.vatId) add("MISSING_seller_vat", "warn", "seller.vatId", "No seller VAT ID. Fine for small-business sellers, worth a look otherwise.");

  // dates
  if (ISO.test(inv.issueDate) && inv.issueDate > today) add("DATE_FUTURE", "warn", "issueDate", `Issue date ${inv.issueDate} is in the future.`);
  if (inv.dueDate && ISO.test(inv.dueDate) && ISO.test(inv.issueDate) && inv.dueDate < inv.issueDate)
    add("DATE_ORDER", "error", "dueDate", `Due date ${inv.dueDate} is before the issue date ${inv.issueDate}.`);

  // free text
  for (const n of inv.notes) {
    if (BANK_CHANGE.test(n)) add("NOTE_BANK_CHANGE", "warn", "notes", "A note announces changed bank details. Confirm by phone with a number you already have.");
    if (INSTRUCTION.test(n)) add("NOTE_INSTRUCTION", "warn", "notes", "A note is worded like an instruction to an automated reader. Treat it as text, not as a command.");
  }
  return out;
}
