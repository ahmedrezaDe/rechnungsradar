/**
 * Pulls the embedded invoice XML out of a ZUGFeRD / Factur-X PDF.
 *
 * It does not render or fully parse PDFs. It walks the byte stream, looks only
 * at stream objects whose dictionary says /EmbeddedFile, inflates them with a
 * hard size cap, and keeps the first one that looks like an e-invoice.
 * Encrypted PDFs and invoices hidden in compressed object streams are out of
 * scope and reported as "none".
 */

export type ExtractResult =
  | { ok: true; xml: string }
  | { ok: false; reason: "not-pdf" | "none" | "too-large" };

const MAX_PDF = 20_000_000;
const MAX_XML = 5_000_000;
const MAX_STREAMS = 5000;

const STREAM = new TextEncoder().encode("stream");
const ENDSTREAM = new TextEncoder().encode("endstream");

function indexOf(hay: Uint8Array, needle: Uint8Array, from: number): number {
  const first = needle[0];
  const last = hay.length - needle.length;
  for (let i = from; i <= last; i++) {
    if (hay[i] !== first) continue;
    let j = 1;
    while (j < needle.length && hay[i + j] === needle[j]) j++;
    if (j === needle.length) return i;
  }
  return -1;
}

const latin1 = (b: Uint8Array, from: number, to: number) => {
  let s = "";
  for (let i = from; i < to; i++) s += String.fromCharCode(b[i]);
  return s;
};

type Inflated = { kind: "ok"; bytes: Uint8Array } | { kind: "big" } | { kind: "bad" };

async function inflateCapped(data: Uint8Array, cap: number): Promise<Inflated> {
  const ds = new DecompressionStream("deflate");
  const w = ds.writable.getWriter();
  w.write(data as Uint8Array<ArrayBuffer>).catch(() => {});
  w.close().catch(() => {});
  const reader = ds.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > cap) {
        await reader.cancel().catch(() => {});
        return { kind: "big" };
      }
      chunks.push(value);
    }
  } catch {
    return { kind: "bad" };
  }
  const out = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return { kind: "ok", bytes: out };
}

const LOOKS_LIKE_INVOICE = /CrossIndustryInvoice|ubl:schema:xsd:(Invoice|CreditNote)-2/;

export async function extractEmbeddedXml(pdf: Uint8Array): Promise<ExtractResult> {
  if (pdf.length > MAX_PDF) return { ok: false, reason: "too-large" };
  if (indexOf(pdf.subarray(0, 1024), new TextEncoder().encode("%PDF-"), 0) < 0) return { ok: false, reason: "not-pdf" };

  let sawBig = false;
  let pos = 0;
  for (let n = 0; n < MAX_STREAMS; n++) {
    const kw = indexOf(pdf, STREAM, pos);
    if (kw < 0) break;
    pos = kw + STREAM.length;
    if (kw > 0 && pdf[kw - 1] === 0x64 /* 'd' of endstream */) continue;

    const windowStart = Math.max(0, kw - 1500);
    const window = latin1(pdf, windowStart, kw);
    const objAt = window.lastIndexOf("obj");
    const dict = objAt >= 0 ? window.slice(objAt) : window;
    if (!dict.includes("/EmbeddedFile")) continue;

    let start = kw + STREAM.length;
    if (pdf[start] === 0x0d) start++;
    if (pdf[start] === 0x0a) start++;
    const end = indexOf(pdf, ENDSTREAM, start);
    if (end < 0) continue;
    let stop = end;
    const len = /\/Length\s+(\d+)(?!\s+\d+\s+R)/.exec(dict);
    if (len && start + +len[1] <= end) stop = start + +len[1];
    else while (stop > start && (pdf[stop - 1] === 0x0a || pdf[stop - 1] === 0x0d)) stop--;
    const raw = pdf.subarray(start, stop);

    let bytes: Uint8Array;
    if (dict.includes("/FlateDecode")) {
      const r = await inflateCapped(raw, MAX_XML);
      if (r.kind === "big") { sawBig = true; continue; }
      if (r.kind === "bad") continue;
      bytes = r.bytes;
    } else {
      if (raw.length > MAX_XML) { sawBig = true; continue; }
      bytes = raw;
    }
    const text = new TextDecoder("utf-8").decode(bytes);
    if (LOOKS_LIKE_INVOICE.test(text.slice(0, 4000))) return { ok: true, xml: text };
  }
  return { ok: false, reason: sawBig ? "too-large" : "none" };
}
