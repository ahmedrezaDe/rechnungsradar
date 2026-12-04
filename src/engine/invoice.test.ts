import { describe, expect, it } from "vitest";
import { parseInvoice } from "./invoice";
import { ublInvoice, ciiInvoice } from "./samples";

const base = {
  number: "RE-2026-0412",
  issueDate: "2026-11-20",
  dueDate: "2026-12-20",
  seller: { name: "Hanseatische Schrauben GmbH", vatId: "DE123456789", country: "DE" },
  buyer: { name: "Nordlicht Maschinenbau AG", vatId: "DE987654321", country: "DE" },
  iban: "DE89370400440532013000",
  lineNets: [12500, 8000, 3050],
  ratePercent: 19,
};

describe("parseInvoice: UBL", () => {
  const r = parseInvoice(ublInvoice(base));
  it("detects the format and basic fields", () => {
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const inv = r.invoice;
    expect(inv.format).toBe("UBL");
    expect(inv.number).toBe("RE-2026-0412");
    expect(inv.issueDate).toBe("2026-11-20");
    expect(inv.dueDate).toBe("2026-12-20");
    expect(inv.currency).toBe("EUR");
  });
  it("reads parties and payment account", () => {
    if (!r.ok) throw new Error("parse failed");
    expect(r.invoice.seller).toEqual({ name: "Hanseatische Schrauben GmbH", vatId: "DE123456789", country: "DE" });
    expect(r.invoice.buyer.name).toBe("Nordlicht Maschinenbau AG");
    expect(r.invoice.iban).toBe("DE89370400440532013000");
  });
  it("reads lines, tax breakdown and totals as integer cents", () => {
    if (!r.ok) throw new Error("parse failed");
    const inv = r.invoice;
    expect(inv.lines.map((l) => l.netCents)).toEqual([12500, 8000, 3050]);
    expect(inv.taxes).toEqual([{ category: "S", ratePercent: 19, basisCents: 23550, amountCents: 4475 }]);
    expect(inv.totals).toMatchObject({ lineTotal: 23550, taxBasis: 23550, taxTotal: 4475, grand: 28025, payable: 28025 });
  });
});

describe("parseInvoice: CII", () => {
  const r = parseInvoice(ciiInvoice(base));
  it("reads the same facts from the CII syntax", () => {
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const inv = r.invoice;
    expect(inv.format).toBe("CII");
    expect(inv.number).toBe("RE-2026-0412");
    expect(inv.issueDate).toBe("2026-11-20");
    expect(inv.dueDate).toBe("2026-12-20");
    expect(inv.seller.vatId).toBe("DE123456789");
    expect(inv.seller.country).toBe("DE");
    expect(inv.iban).toBe("DE89370400440532013000");
    expect(inv.lines.map((l) => l.netCents)).toEqual([12500, 8000, 3050]);
    expect(inv.taxes[0]).toEqual({ category: "S", ratePercent: 19, basisCents: 23550, amountCents: 4475 });
    expect(inv.totals).toMatchObject({ lineTotal: 23550, taxBasis: 23550, taxTotal: 4475, grand: 28025, payable: 28025 });
  });
});

describe("parseInvoice: failure modes", () => {
  it("returns a typed error for hostile XML", () => {
    const r = parseInvoice(`<!DOCTYPE x [<!ENTITY a SYSTEM "file:///etc/passwd">]><Invoice>&a;</Invoice>`);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.code).toBe("doctype");
  });
  it("returns unsupported for an unknown root", () => {
    const r = parseInvoice(`<html><body/></html>`);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.code).toBe("unsupported");
  });
  it("records an unparseable amount as an issue instead of guessing", () => {
    const xml = ublInvoice(base).replace(">235.50<", ">235,50<");
    const r = parseInvoice(xml);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.invoice.issues.some((i) => i.includes("amount"))).toBe(true);
  });
  it("collects notes as plain text", () => {
    const r = parseInvoice(ublInvoice({ ...base, notes: ["Bitte pünktlich zahlen"] }));
    if (!r.ok) throw new Error("parse failed");
    expect(r.invoice.notes).toEqual(["Bitte pünktlich zahlen"]);
  });
});
