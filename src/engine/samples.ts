/**
 * Builders for realistic, minimal UBL and CII invoices. Used by the tests and by
 * the demo inbox. They produce the syntax the extractor reads; they are not a
 * complete EN 16931 profile and do not claim to validate as one.
 */
import { sumCents, toDecimal, vatCents } from "./money";

export type SampleParty = { name: string; vatId: string; country: string };

export type SampleOpts = {
  number: string;
  issueDate: string; // YYYY-MM-DD
  dueDate?: string;
  seller: SampleParty;
  buyer: SampleParty;
  iban?: string;
  lineNets: number[]; // cents
  ratePercent: number;
  currency?: string;
  notes?: string[];
  prepaid?: number;
  /** Force header figures to differ from what the lines imply, to build bad invoices. */
  override?: { lineTotal?: number; taxBasis?: number; taxAmount?: number; grand?: number; payable?: number };
};

export const xmlEscape = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function figures(o: SampleOpts) {
  const lineTotal = o.override?.lineTotal ?? sumCents(o.lineNets);
  const taxBasis = o.override?.taxBasis ?? sumCents(o.lineNets);
  const taxAmount = o.override?.taxAmount ?? vatCents(sumCents(o.lineNets), o.ratePercent);
  const grand = o.override?.grand ?? sumCents(o.lineNets) + vatCents(sumCents(o.lineNets), o.ratePercent);
  const prepaid = o.prepaid ?? 0;
  const payable = o.override?.payable ?? grand - prepaid;
  return { lineTotal, taxBasis, taxAmount, grand, prepaid, payable };
}

export function ublInvoice(o: SampleOpts): string {
  const f = figures(o);
  const cur = o.currency ?? "EUR";
  const party = (tag: string, p: SampleParty) => `
  <cac:${tag}><cac:Party>
    <cac:PostalAddress><cac:Country><cbc:IdentificationCode>${p.country}</cbc:IdentificationCode></cac:Country></cac:PostalAddress>
    <cac:PartyTaxScheme><cbc:CompanyID>${xmlEscape(p.vatId)}</cbc:CompanyID><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:PartyTaxScheme>
    <cac:PartyLegalEntity><cbc:RegistrationName>${xmlEscape(p.name)}</cbc:RegistrationName></cac:PartyLegalEntity>
  </cac:Party></cac:${tag}>`;
  const lines = o.lineNets
    .map(
      (n, i) => `
  <cac:InvoiceLine><cbc:ID>${i + 1}</cbc:ID><cbc:LineExtensionAmount currencyID="${cur}">${toDecimal(n)}</cbc:LineExtensionAmount></cac:InvoiceLine>`,
    )
    .join("");
  return `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <cbc:CustomizationID>urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0</cbc:CustomizationID>
  <cbc:ID>${xmlEscape(o.number)}</cbc:ID>
  <cbc:IssueDate>${o.issueDate}</cbc:IssueDate>${o.dueDate ? `\n  <cbc:DueDate>${o.dueDate}</cbc:DueDate>` : ""}
  <cbc:InvoiceTypeCode>380</cbc:InvoiceTypeCode>${(o.notes ?? []).map((n) => `\n  <cbc:Note>${xmlEscape(n)}</cbc:Note>`).join("")}
  <cbc:DocumentCurrencyCode>${cur}</cbc:DocumentCurrencyCode>${party("AccountingSupplierParty", o.seller)}${party("AccountingCustomerParty", o.buyer)}${
    o.iban
      ? `
  <cac:PaymentMeans><cbc:PaymentMeansCode>58</cbc:PaymentMeansCode><cac:PayeeFinancialAccount><cbc:ID>${xmlEscape(o.iban)}</cbc:ID></cac:PayeeFinancialAccount></cac:PaymentMeans>`
      : ""
  }
  <cac:TaxTotal><cbc:TaxAmount currencyID="${cur}">${toDecimal(f.taxAmount)}</cbc:TaxAmount>
    <cac:TaxSubtotal><cbc:TaxableAmount currencyID="${cur}">${toDecimal(f.taxBasis)}</cbc:TaxableAmount><cbc:TaxAmount currencyID="${cur}">${toDecimal(f.taxAmount)}</cbc:TaxAmount>
      <cac:TaxCategory><cbc:ID>S</cbc:ID><cbc:Percent>${o.ratePercent}</cbc:Percent><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:TaxCategory>
    </cac:TaxSubtotal>
  </cac:TaxTotal>
  <cac:LegalMonetaryTotal>
    <cbc:LineExtensionAmount currencyID="${cur}">${toDecimal(f.lineTotal)}</cbc:LineExtensionAmount>
    <cbc:TaxExclusiveAmount currencyID="${cur}">${toDecimal(f.taxBasis)}</cbc:TaxExclusiveAmount>
    <cbc:TaxInclusiveAmount currencyID="${cur}">${toDecimal(f.grand)}</cbc:TaxInclusiveAmount>${f.prepaid ? `\n    <cbc:PrepaidAmount currencyID="${cur}">${toDecimal(f.prepaid)}</cbc:PrepaidAmount>` : ""}
    <cbc:PayableAmount currencyID="${cur}">${toDecimal(f.payable)}</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>${lines}
</Invoice>`;
}

const d102 = (iso: string) => iso.replace(/-/g, "");

export function ciiInvoice(o: SampleOpts): string {
  const f = figures(o);
  const cur = o.currency ?? "EUR";
  const party = (tag: string, p: SampleParty) => `
      <ram:${tag}><ram:Name>${xmlEscape(p.name)}</ram:Name>
        <ram:PostalTradeAddress><ram:CountryID>${p.country}</ram:CountryID></ram:PostalTradeAddress>
        <ram:SpecifiedTaxRegistration><ram:ID schemeID="VA">${xmlEscape(p.vatId)}</ram:ID></ram:SpecifiedTaxRegistration>
      </ram:${tag}>`;
  const lines = o.lineNets
    .map(
      (n, i) => `
    <ram:IncludedSupplyChainTradeLineItem>
      <ram:AssociatedDocumentLineDocument><ram:LineID>${i + 1}</ram:LineID></ram:AssociatedDocumentLineDocument>
      <ram:SpecifiedLineTradeSettlement><ram:SpecifiedTradeSettlementLineMonetarySummation><ram:LineTotalAmount>${toDecimal(n)}</ram:LineTotalAmount></ram:SpecifiedTradeSettlementLineMonetarySummation></ram:SpecifiedLineTradeSettlement>
    </ram:IncludedSupplyChainTradeLineItem>`,
    )
    .join("");
  return `<?xml version="1.0" encoding="UTF-8"?>
<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100" xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100" xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100">
  <rsm:ExchangedDocument>
    <ram:ID>${xmlEscape(o.number)}</ram:ID><ram:TypeCode>380</ram:TypeCode>
    <ram:IssueDateTime><udt:DateTimeString format="102">${d102(o.issueDate)}</udt:DateTimeString></ram:IssueDateTime>${(o.notes ?? []).map((n) => `\n    <ram:IncludedNote><ram:Content>${xmlEscape(n)}</ram:Content></ram:IncludedNote>`).join("")}
  </rsm:ExchangedDocument>
  <rsm:SupplyChainTradeTransaction>${lines}
    <ram:ApplicableHeaderTradeAgreement>${party("SellerTradeParty", o.seller)}${party("BuyerTradeParty", o.buyer)}
    </ram:ApplicableHeaderTradeAgreement>
    <ram:ApplicableHeaderTradeSettlement>
      <ram:InvoiceCurrencyCode>${cur}</ram:InvoiceCurrencyCode>${
        o.iban
          ? `
      <ram:SpecifiedTradeSettlementPaymentMeans><ram:TypeCode>58</ram:TypeCode><ram:PayeePartyCreditorFinancialAccount><ram:IBANID>${xmlEscape(o.iban)}</ram:IBANID></ram:PayeePartyCreditorFinancialAccount></ram:SpecifiedTradeSettlementPaymentMeans>`
          : ""
      }
      <ram:ApplicableTradeTax><ram:CalculatedAmount>${toDecimal(f.taxAmount)}</ram:CalculatedAmount><ram:TypeCode>VAT</ram:TypeCode><ram:BasisAmount>${toDecimal(f.taxBasis)}</ram:BasisAmount><ram:CategoryCode>S</ram:CategoryCode><ram:RateApplicablePercent>${o.ratePercent}</ram:RateApplicablePercent></ram:ApplicableTradeTax>${
        o.dueDate
          ? `
      <ram:SpecifiedTradePaymentTerms><ram:DueDateDateTime><udt:DateTimeString format="102">${d102(o.dueDate)}</udt:DateTimeString></ram:DueDateDateTime></ram:SpecifiedTradePaymentTerms>`
          : ""
      }
      <ram:SpecifiedTradeSettlementHeaderMonetarySummation>
        <ram:LineTotalAmount>${toDecimal(f.lineTotal)}</ram:LineTotalAmount><ram:TaxBasisTotalAmount>${toDecimal(f.taxBasis)}</ram:TaxBasisTotalAmount>
        <ram:TaxTotalAmount currencyID="${cur}">${toDecimal(f.taxAmount)}</ram:TaxTotalAmount><ram:GrandTotalAmount>${toDecimal(f.grand)}</ram:GrandTotalAmount>${f.prepaid ? `<ram:TotalPrepaidAmount>${toDecimal(f.prepaid)}</ram:TotalPrepaidAmount>` : ""}
        <ram:DuePayableAmount>${toDecimal(f.payable)}</ram:DuePayableAmount>
      </ram:SpecifiedTradeSettlementHeaderMonetarySummation>
    </ram:ApplicableHeaderTradeSettlement>
  </rsm:SupplyChainTradeTransaction>
</rsm:CrossIndustryInvoice>`;
}
