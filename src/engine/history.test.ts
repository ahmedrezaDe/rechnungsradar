import { describe, expect, it } from "vitest";
import { parseInvoice, type Invoice } from "./invoice";
import { ublInvoice, type SampleOpts } from "./samples";
import { normalizeNumber, supplierKey, findDuplicates, supplierSignals } from "./history";

const seller = { name: "Hanseatische Schrauben GmbH", vatId: "DE123456789", country: "DE" };
const base: SampleOpts = {
  number: "RE-2026-0412",
  issueDate: "2026-11-20",
  seller,
  buyer: { name: "Nordlicht Maschinenbau AG", vatId: "DE987654321", country: "DE" },
  iban: "DE89370400440532013000",
  lineNets: [10000],
  ratePercent: 19,
};
function inv(o: Partial<SampleOpts> = {}): Invoice {
  const r = parseInvoice(ublInvoice({ ...base, ...o }));
  if (!r.ok) throw new Error("fixture");
  return r.invoice;
}
const ids = (fs: { id: string }[]) => fs.map((f) => f.id);

describe("normalizeNumber and supplierKey", () => {
  it("ignores case, separators and leading zeros", () => {
    expect(normalizeNumber("RE-2026-0412")).toBe(normalizeNumber("re 2026 412"));
    expect(normalizeNumber("0042")).toBe("42");
  });
  it("keys a supplier by VAT ID, else by name without legal suffix", () => {
    expect(supplierKey(inv())).toBe("vat:DE123456789");
    const noVat = inv({ seller: { ...seller, vatId: "" } });
    expect(supplierKey(noVat)).toBe("name:hanseatische schrauben");
  });
});

describe("findDuplicates", () => {
  const hist = [inv()];
  it("flags the same supplier, number and amount as an exact duplicate", () => {
    expect(ids(findDuplicates(inv(), hist))).toContain("DUP_EXACT");
  });
  it("flags a number reused with a different amount", () => {
    expect(ids(findDuplicates(inv({ lineNets: [20000] }), hist))).toContain("DUP_NUMBER");
  });
  it("flags the same amount under a slightly altered number", () => {
    const fs = findDuplicates(inv({ number: "RE-2026-0413" }), hist);
    expect(ids(fs)).toContain("DUP_FUZZY");
  });
  it("flags the same amount from the same supplier within two weeks", () => {
    const fs = findDuplicates(inv({ number: "A-9", issueDate: "2026-11-27" }), hist);
    expect(ids(fs)).toContain("DUP_AMOUNT_NEAR");
  });
  it("is quiet for a different supplier", () => {
    const other = inv({ seller: { name: "Elbe Logistik KG", vatId: "DE555555555", country: "DE" } });
    expect(findDuplicates(other, hist)).toEqual([]);
  });
  it("is quiet when the same amount comes months later", () => {
    expect(findDuplicates(inv({ number: "ZZ-1", issueDate: "2027-02-01" }), hist)).toEqual([]);
  });
});

describe("supplierSignals: bank account changes", () => {
  const hist = [inv({ number: "A1" }), inv({ number: "A2", issueDate: "2026-10-20" })];
  it("notes the first invoice from a supplier as info", () => {
    expect(ids(supplierSignals(inv(), []))).toEqual(["FIRST_INVOICE"]);
  });
  it("is quiet when the account matches history", () => {
    expect(ids(supplierSignals(inv({ number: "A3" }), hist))).toEqual([]);
  });
  it("warns when the account is new for a known supplier", () => {
    const fs = supplierSignals(inv({ number: "A3", iban: "DE02120300000000202051" }), hist);
    expect(ids(fs)).toContain("IBAN_NEW");
  });
  it("adds a country warning when the new account is abroad", () => {
    const fs = supplierSignals(inv({ number: "A3", iban: "GB82WEST12345698765432" }), hist);
    expect(ids(fs)).toEqual(expect.arrayContaining(["IBAN_NEW", "IBAN_COUNTRY"]));
  });
});

describe("supplierSignals: amount outliers", () => {
  const nets = [10000, 11000, 9500, 10500, 10200, 9800];
  const hist = nets.map((n, i) => inv({ number: `H${i}`, lineNets: [n], issueDate: `2026-0${i + 1}-10` }));
  it("flags a gross amount far outside the supplier's usual range", () => {
    expect(ids(supplierSignals(inv({ number: "BIG", lineNets: [90000] }), hist))).toContain("AMOUNT_OUTLIER");
  });
  it("is quiet for an ordinary amount", () => {
    expect(ids(supplierSignals(inv({ number: "OK", lineNets: [10300] }), hist))).not.toContain("AMOUNT_OUTLIER");
  });
  it("needs at least five past invoices before judging", () => {
    expect(ids(supplierSignals(inv({ number: "BIG", lineNets: [90000] }), hist.slice(0, 4)))).not.toContain("AMOUNT_OUTLIER");
  });
  it("copes with a history where every amount is identical", () => {
    const flat = Array.from({ length: 6 }, (_, i) => inv({ number: `F${i}`, issueDate: `2026-0${i + 1}-10` }));
    expect(ids(supplierSignals(inv({ number: "BIG", lineNets: [90000] }), flat))).toContain("AMOUNT_OUTLIER");
    expect(ids(supplierSignals(inv({ number: "SAME" }), flat))).not.toContain("AMOUNT_OUTLIER");
  });
});
