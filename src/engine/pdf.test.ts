import { describe, expect, it } from "vitest";
import { deflateSync } from "node:zlib";
import { extractEmbeddedXml } from "./pdf";
import { ciiInvoice, type SampleOpts } from "./samples";
import { parseInvoice } from "./invoice";

const o: SampleOpts = {
  number: "ZF-1",
  issueDate: "2026-11-20",
  seller: { name: "Elbe Logistik KG", vatId: "DE555555555", country: "DE" },
  buyer: { name: "Nordlicht Maschinenbau AG", vatId: "DE987654321", country: "DE" },
  lineNets: [5000],
  ratePercent: 19,
};
const enc = (s: string) => new TextEncoder().encode(s);
const cat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let i = 0;
  for (const p of parts) { out.set(p, i); i += p.length; }
  return out;
};
function pdfWith(streamBody: Uint8Array, dict: string): Uint8Array {
  return cat(
    enc("%PDF-1.7\n%\xE2\xE3\xCF\xD3\n"),
    enc("1 0 obj\n<< /Length 12 >>\nstream\nBT /F1 12 Tf ET\nendstream\nendobj\n"),
    enc(`2 0 obj\n<< ${dict} /Length ${streamBody.length} >>\nstream\n`),
    streamBody,
    enc("\nendstream\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n"),
  );
}

describe("extractEmbeddedXml", () => {
  it("finds a Flate-compressed CII attachment and the invoice parses", async () => {
    const xml = ciiInvoice(o);
    const pdf = pdfWith(new Uint8Array(deflateSync(Buffer.from(xml))), "/Type /EmbeddedFile /Subtype /text#2Fxml /Filter /FlateDecode");
    const r = await extractEmbeddedXml(pdf);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const parsed = parseInvoice(r.xml);
    expect(parsed.ok && parsed.invoice.number).toBe("ZF-1");
  });
  it("finds an uncompressed attachment", async () => {
    const r = await extractEmbeddedXml(pdfWith(enc(ciiInvoice(o)), "/Type /EmbeddedFile"));
    expect(r.ok).toBe(true);
  });
  it("reports none when the PDF has no invoice XML", async () => {
    const r = await extractEmbeddedXml(enc("%PDF-1.4\n1 0 obj\n<< >>\nstream\nhello\nendstream\nendobj\n%%EOF"));
    expect(r).toEqual({ ok: false, reason: "none" });
  });
  it("rejects input that is not a PDF", async () => {
    expect(await extractEmbeddedXml(enc("<html></html>"))).toEqual({ ok: false, reason: "not-pdf" });
  });
  it("stops a decompression bomb at the size cap", async () => {
    const bomb = new Uint8Array(deflateSync(Buffer.alloc(40_000_000, 0x20)));
    const pdf = pdfWith(bomb, "/Type /EmbeddedFile /Filter /FlateDecode");
    const r = await extractEmbeddedXml(pdf);
    expect(r).toEqual({ ok: false, reason: "too-large" });
  });
});
