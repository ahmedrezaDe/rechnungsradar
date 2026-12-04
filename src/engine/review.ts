import { checkInvoice, type Finding, type Severity } from "./checks";
import { findDuplicates, supplierSignals } from "./history";
import { parseInvoice, type Invoice } from "./invoice";
import { extractEmbeddedXml } from "./pdf";

export type Verdict = "geprueft" | "pruefen" | "auffaellig";

export type IntakeResult =
  | { ok: true; invoice: Invoice; findings: Finding[]; verdict: Verdict; sourceKind: "xml" | "pdf"; sourceXml: string }
  | { ok: false; code: string; message: string };

const ORDER: Record<Severity, number> = { error: 0, warn: 1, info: 2 };

export function verdictOf(findings: Finding[]): Verdict {
  if (findings.some((f) => f.severity === "error")) return "auffaellig";
  if (findings.some((f) => f.severity === "warn")) return "pruefen";
  return "geprueft";
}

const PDF_REASON = {
  "not-pdf": "That does not look like a PDF.",
  none: "This PDF has no embedded e-invoice XML. It is a plain PDF invoice, which this tool does not read.",
  "too-large": "The PDF or its attachment is larger than the safety limit.",
} as const;

/** Bytes in, verdict out. `history` is the invoices accepted earlier. */
export async function intake(bytes: Uint8Array, today: string, history: Invoice[]): Promise<IntakeResult> {
  let xml: string;
  let sourceKind: "xml" | "pdf";
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 8));
  if (head.startsWith("%PDF-")) {
    const r = await extractEmbeddedXml(bytes);
    if (!r.ok) return { ok: false, code: r.reason === "none" ? "no-xml" : r.reason, message: PDF_REASON[r.reason] };
    xml = r.xml;
    sourceKind = "pdf";
  } else {
    xml = new TextDecoder("utf-8").decode(bytes);
    sourceKind = "xml";
  }
  const parsed = parseInvoice(xml);
  if (!parsed.ok) return { ok: false, code: parsed.error.code, message: parsed.error.message };

  const inv = parsed.invoice;
  const findings = [
    ...checkInvoice(inv, today),
    ...findDuplicates(inv, history),
    ...supplierSignals(inv, history),
  ].sort((a, b) => ORDER[a.severity] - ORDER[b.severity]);
  return { ok: true, invoice: inv, findings, verdict: verdictOf(findings), sourceKind, sourceXml: xml };
}
