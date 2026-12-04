import { child, children, descend, parseXml, textOf, XmlError, type XNode } from "./xml";
import { parseCents } from "./money";

export type Party = { name: string; vatId?: string; country?: string };
export type TaxLine = { category: string; ratePercent: number; basisCents: number; amountCents: number };
export type Totals = {
  lineTotal?: number; taxBasis?: number; taxTotal?: number; grand?: number; prepaid?: number; payable?: number;
};
export type Invoice = {
  format: "UBL" | "CII";
  typeCode?: string;
  number: string;
  issueDate: string;
  dueDate?: string;
  currency: string;
  seller: Party;
  buyer: Party;
  buyerReference?: string;
  iban?: string;
  lines: { id: string; netCents: number }[];
  taxes: TaxLine[];
  totals: Totals;
  notes: string[];
  /** Things the reader could not interpret. Never silently guessed. */
  issues: string[];
};

export type ParseError = { code: string; message: string };
export type ParseResult = { ok: true; invoice: Invoice } | { ok: false; error: ParseError };

class Reader {
  issues: string[] = [];
  amount(n: XNode | undefined, label: string): number | undefined {
    const t = textOf(n);
    if (!t) return undefined;
    const c = parseCents(t);
    if (c === null) {
      this.issues.push(`amount "${label}" is not a plain decimal: "${t.slice(0, 40)}"`);
      return undefined;
    }
    return c;
  }
  percent(n: XNode | undefined, label: string): number {
    const t = textOf(n);
    const v = Number(t);
    if (!t || !Number.isFinite(v)) {
      this.issues.push(`rate "${label}" is missing or not a number`);
      return 0;
    }
    return v;
  }
  date(raw: string, cii: boolean, label: string): string {
    if (!raw) return "";
    if (cii) {
      if (/^\d{8}$/.test(raw)) return `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6, 8)}`;
    } else if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
    this.issues.push(`date "${label}" has an unexpected format: "${raw.slice(0, 20)}"`);
    return raw;
  }
}

function fromUbl(root: XNode): Invoice {
  const r = new Reader();
  const party = (tag: string): Party => {
    const p = descend(root, [tag, "Party"]);
    const schemes = children(p, "PartyTaxScheme");
    const vat = schemes.find((s) => textOf(descend(s, ["TaxScheme", "ID"])) === "VAT") ?? schemes[0];
    const name = textOf(descend(p, ["PartyLegalEntity", "RegistrationName"])) || textOf(descend(p, ["PartyName", "Name"]));
    const out: Party = { name };
    const vatId = textOf(child(vat, "CompanyID"));
    if (vatId) out.vatId = vatId;
    const country = textOf(descend(p, ["PostalAddress", "Country", "IdentificationCode"]));
    if (country) out.country = country;
    return out;
  };
  const currency = textOf(child(root, "DocumentCurrencyCode"));
  const taxTotals = children(root, "TaxTotal");
  const headerTax =
    taxTotals.find((t) => child(t, "TaxAmount")?.attrs.currencyID === currency) ?? taxTotals[0];
  const taxes: TaxLine[] = children(headerTax, "TaxSubtotal").map((s) => ({
    category: textOf(descend(s, ["TaxCategory", "ID"])),
    ratePercent: r.percent(descend(s, ["TaxCategory", "Percent"]), "tax subtotal"),
    basisCents: r.amount(child(s, "TaxableAmount"), "TaxableAmount") ?? 0,
    amountCents: r.amount(child(s, "TaxAmount"), "TaxAmount") ?? 0,
  }));
  const m = child(root, "LegalMonetaryTotal");
  const lines = [...children(root, "InvoiceLine"), ...children(root, "CreditNoteLine")].map((l) => ({
    id: textOf(child(l, "ID")),
    netCents: r.amount(child(l, "LineExtensionAmount"), "line LineExtensionAmount") ?? 0,
  }));
  const totals: Totals = {
    lineTotal: r.amount(child(m, "LineExtensionAmount"), "LineExtensionAmount"),
    taxBasis: r.amount(child(m, "TaxExclusiveAmount"), "TaxExclusiveAmount"),
    taxTotal: r.amount(child(headerTax, "TaxAmount"), "TaxAmount"),
    grand: r.amount(child(m, "TaxInclusiveAmount"), "TaxInclusiveAmount"),
    prepaid: r.amount(child(m, "PrepaidAmount"), "PrepaidAmount"),
    payable: r.amount(child(m, "PayableAmount"), "PayableAmount"),
  };
  const iban = textOf(descend(root, ["PaymentMeans", "PayeeFinancialAccount", "ID"]));
  const inv: Invoice = {
    format: "UBL",
    typeCode: textOf(child(root, "InvoiceTypeCode")) || textOf(child(root, "CreditNoteTypeCode")) || undefined,
    number: textOf(child(root, "ID")),
    issueDate: r.date(textOf(child(root, "IssueDate")), false, "IssueDate"),
    dueDate: r.date(textOf(child(root, "DueDate")), false, "DueDate") || undefined,
    currency,
    seller: party("AccountingSupplierParty"),
    buyer: party("AccountingCustomerParty"),
    buyerReference: textOf(child(root, "BuyerReference")) || undefined,
    iban: iban || undefined,
    lines, taxes, totals,
    notes: children(root, "Note").map(textOf).filter(Boolean),
    issues: r.issues,
  };
  return inv;
}

function fromCii(root: XNode): Invoice {
  const r = new Reader();
  const doc = child(root, "ExchangedDocument");
  const tx = child(root, "SupplyChainTradeTransaction");
  const agr = child(tx, "ApplicableHeaderTradeAgreement");
  const set = child(tx, "ApplicableHeaderTradeSettlement");
  const party = (tag: string): Party => {
    const p = child(agr, tag);
    const regs = children(p, "SpecifiedTaxRegistration");
    const va = regs.find((x) => child(x, "ID")?.attrs.schemeID === "VA");
    const out: Party = { name: textOf(child(p, "Name")) };
    const vatId = textOf(child(va, "ID"));
    if (vatId) out.vatId = vatId;
    const country = textOf(descend(p, ["PostalTradeAddress", "CountryID"]));
    if (country) out.country = country;
    return out;
  };
  const sum = child(set, "SpecifiedTradeSettlementHeaderMonetarySummation");
  const taxes: TaxLine[] = children(set, "ApplicableTradeTax").map((t) => ({
    category: textOf(child(t, "CategoryCode")),
    ratePercent: r.percent(child(t, "RateApplicablePercent"), "ApplicableTradeTax"),
    basisCents: r.amount(child(t, "BasisAmount"), "BasisAmount") ?? 0,
    amountCents: r.amount(child(t, "CalculatedAmount"), "CalculatedAmount") ?? 0,
  }));
  const lines = children(tx, "IncludedSupplyChainTradeLineItem").map((l) => ({
    id: textOf(descend(l, ["AssociatedDocumentLineDocument", "LineID"])),
    netCents:
      r.amount(
        descend(l, ["SpecifiedLineTradeSettlement", "SpecifiedTradeSettlementLineMonetarySummation", "LineTotalAmount"]),
        "line LineTotalAmount",
      ) ?? 0,
  }));
  const totals: Totals = {
    lineTotal: r.amount(child(sum, "LineTotalAmount"), "LineTotalAmount"),
    taxBasis: r.amount(child(sum, "TaxBasisTotalAmount"), "TaxBasisTotalAmount"),
    taxTotal: r.amount(child(sum, "TaxTotalAmount"), "TaxTotalAmount"),
    grand: r.amount(child(sum, "GrandTotalAmount"), "GrandTotalAmount"),
    prepaid: r.amount(child(sum, "TotalPrepaidAmount"), "TotalPrepaidAmount"),
    payable: r.amount(child(sum, "DuePayableAmount"), "DuePayableAmount"),
  };
  const iban = textOf(
    descend(set, ["SpecifiedTradeSettlementPaymentMeans", "PayeePartyCreditorFinancialAccount", "IBANID"]),
  );
  const due = textOf(descend(set, ["SpecifiedTradePaymentTerms", "DueDateDateTime", "DateTimeString"]));
  return {
    format: "CII",
    typeCode: textOf(child(doc, "TypeCode")) || undefined,
    number: textOf(child(doc, "ID")),
    issueDate: r.date(textOf(descend(doc, ["IssueDateTime", "DateTimeString"])), true, "IssueDateTime"),
    dueDate: due ? r.date(due, true, "DueDateDateTime") : undefined,
    currency: textOf(child(set, "InvoiceCurrencyCode")),
    seller: party("SellerTradeParty"),
    buyer: party("BuyerTradeParty"),
    buyerReference: textOf(child(agr, "BuyerReference")) || undefined,
    iban: iban || undefined,
    lines, taxes, totals,
    notes: children(doc, "IncludedNote").map((n) => textOf(child(n, "Content"))).filter(Boolean),
    issues: r.issues,
  };
}

export function parseInvoice(xml: string): ParseResult {
  let root: XNode;
  try {
    root = parseXml(xml);
  } catch (e) {
    if (e instanceof XmlError) return { ok: false, error: { code: e.code, message: `XML refused: ${e.code}` } };
    throw e;
  }
  if (root.name === "Invoice" || root.name === "CreditNote") return { ok: true, invoice: fromUbl(root) };
  if (root.name === "CrossIndustryInvoice") return { ok: true, invoice: fromCii(root) };
  return { ok: false, error: { code: "unsupported", message: `Unsupported root element <${root.name}>` } };
}
