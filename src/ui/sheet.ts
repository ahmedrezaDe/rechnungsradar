import { h, svg } from "./dom";
import type { Invoice } from "../engine/invoice";
import type { Finding, Severity } from "../engine/checks";
import type { Verdict } from "../engine/review";
import { formatCents } from "../engine/money";

export const VERDICT_LABEL: Record<Verdict | "refused", string> = {
  geprueft: "Geprüft",
  pruefen: "Prüfen",
  auffaellig: "Auffällig",
  refused: "Abgewiesen",
};

export function deDate(iso: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : iso;
}

export const groupIban = (s: string) => s.replace(/\s+/g, "").replace(/(.{4})/g, "$1 ").trim();

const SEV_WORD: Record<Severity, string> = { error: "Error", warn: "Check", info: "Note" };
const RANK: Record<Severity, number> = { error: 3, warn: 2, info: 1 };

export type Stage = { el: HTMLElement; layout: () => void };

export function buildStage(
  inv: Invoice,
  findings: Finding[],
  verdict: Verdict,
  receivedAt: string,
  animate: boolean,
): Stage {
  const worst = new Map<string, Severity>();
  for (const f of findings) {
    const cur = worst.get(f.field);
    if (!cur || RANK[f.severity] > RANK[cur]) worst.set(f.field, f.severity);
  }
  const flag = (field: string) => {
    const s = worst.get(field);
    return `fld${s ? ` flag flag-${s}` : ""}`;
  };
  const money = (c: number | undefined) => (c === undefined ? "–" : formatCents(c, inv.currency || "EUR"));
  const t = inv.totals;
  const isCredit = inv.typeCode === "381";

  const sheet = h("article", { class: "sheet", "aria-label": `Invoice ${inv.number || "without number"}` },
    h("div", { class: "marks", "aria-hidden": "true" }, h("i", { class: "fold f1" }), h("i", { class: "fold f2" }), h("i", { class: "punch" })),
    h("div", { class: `stamp stamp-in${animate ? " thump" : ""}`, "aria-hidden": "true" },
      h("span", { class: "s1" }, "Eingang"), h("span", { class: "s2" }, deDate(receivedAt))),
    h("div", { class: "head" },
      h("div", { class: "from" },
        h("div", { class: flag("seller"), "data-field": "seller" }, h("strong", null, inv.seller.name || "(no seller name)")),
        h("div", { class: flag("seller.vatId"), "data-field": "seller.vatId" },
          inv.seller.vatId ? `USt-IdNr. ${inv.seller.vatId}` : "USt-IdNr. fehlt"),
      ),
      h("div", { class: "to" },
        h("div", { class: flag("buyer"), "data-field": "buyer" }, inv.buyer.name || "(no buyer name)"),
        inv.buyer.vatId ? h("div", { class: flag("buyer.vatId"), "data-field": "buyer.vatId" }, `USt-IdNr. ${inv.buyer.vatId}`) : null,
      ),
      h("dl", { class: "meta" },
        h("dt", null, "Rechnungsnr."), h("dd", { class: flag("number"), "data-field": "number" }, inv.number || "–"),
        h("dt", null, "Datum"), h("dd", { class: flag("issueDate"), "data-field": "issueDate" }, deDate(inv.issueDate) || "–"),
        h("dt", null, "Fällig am"), h("dd", { class: flag("dueDate"), "data-field": "dueDate" }, inv.dueDate ? deDate(inv.dueDate) : "–"),
        h("dt", null, "Währung"), h("dd", { class: flag("currency"), "data-field": "currency" }, inv.currency || "–"),
      ),
    ),
    h("h2", { class: "doc" }, isCredit ? "Gutschrift" : "Rechnung"),
    h("table", { class: `lines ${flag("totals.lineTotal")}`, "data-field": "totals.lineTotal" },
      h("thead", null, h("tr", null, h("th", null, "Pos."), h("th", { class: "num" }, "Netto"))),
      h("tbody", null, ...inv.lines.map((l) => h("tr", null, h("td", null, l.id || "–"), h("td", { class: "num" }, money(l.netCents))))),
    ),
    h("table", { class: `tax ${flag("taxes")}`, "data-field": "taxes" },
      h("thead", null, h("tr", null, h("th", null, "USt-Satz"), h("th", { class: "num" }, "Basis"), h("th", { class: "num" }, "Steuer"))),
      h("tbody", null, ...inv.taxes.map((x) =>
        h("tr", null, h("td", null, `${x.ratePercent} % (${x.category || "?"})`), h("td", { class: "num" }, money(x.basisCents)), h("td", { class: "num" }, money(x.amountCents))))),
    ),
    h("dl", { class: "totals" },
      h("dt", null, "Summe Positionen"), h("dd", { class: flag("totals.lineTotal"), "data-field": "totals.lineTotal" }, money(t.lineTotal)),
      h("dt", null, "Steuerbasis"), h("dd", { class: flag("totals.taxBasis"), "data-field": "totals.taxBasis" }, money(t.taxBasis)),
      h("dt", null, "Umsatzsteuer"), h("dd", { class: flag("totals.taxTotal"), "data-field": "totals.taxTotal" }, money(t.taxTotal)),
      h("dt", { class: "strong" }, "Brutto"), h("dd", { class: `strong ${flag("totals.grand")}`, "data-field": "totals.grand" }, money(t.grand)),
      t.prepaid ? h("dt", null, "Anzahlung") : null, t.prepaid ? h("dd", null, money(t.prepaid)) : null,
      h("dt", { class: "strong" }, "Zahlbetrag"), h("dd", { class: `strong ${flag("totals.payable")}`, "data-field": "totals.payable" }, money(t.payable)),
    ),
    h("p", { class: "bank" }, "Zahlung auf ",
      h("span", { class: flag("iban"), "data-field": "iban" }, inv.iban ? groupIban(inv.iban) : "keine IBAN angegeben")),
    inv.notes.length
      ? h("div", { class: `notes ${flag("notes")}`, "data-field": "notes" }, ...inv.notes.map((n) => h("p", null, n)))
      : null,
    h("div", { class: `stamp stamp-verdict verdict-${verdict}${animate ? " thump late" : ""}`, "aria-hidden": "true" },
      h("span", { class: "s1" }, VERDICT_LABEL[verdict])),
  );

  const margin = h("ol", { class: "margin", "aria-label": "Findings" },
    ...(findings.length
      ? findings.map((f) =>
          h("li", { class: `note sev-${f.severity}`, "data-for": f.field },
            h("span", { class: "tag" }, SEV_WORD[f.severity]), " ", f.message, " ", h("code", { class: "rule" }, f.id)))
      : [h("li", { class: "note sev-ok", "data-for": "" }, "Nothing to flag. Every check passed.")]),
  );
  const links = svg("svg", { class: "links", "aria-hidden": "true" });
  const el = h("div", { class: "stage" }, sheet, margin, links);

  const wide = () => window.matchMedia("(min-width: 1261px)").matches;
  const layout = () => {
    links.replaceChildren();
    const notes = [...margin.querySelectorAll<HTMLElement>(".note")];
    if (!wide()) {
      for (const n of notes) n.style.top = "";
      el.style.minHeight = "";
      return;
    }
    const stageRect = el.getBoundingClientRect();
    const sheetRect = sheet.getBoundingClientRect();
    const targets = notes.map((n) => {
      const field = n.dataset.for ?? "";
      const target =
        sheet.querySelector<HTMLElement>(`[data-field="${field}"]`) ??
        sheet.querySelector<HTMLElement>(`[data-field="${field.split(".")[0]}"]`);
      const r = target?.getBoundingClientRect();
      return { n, r, y: r ? r.top + r.height / 2 - stageRect.top : 0 };
    });
    targets.sort((a, b) => a.y - b.y);
    let bottom = 0;
    const noteLeft = sheetRect.right - stageRect.left + 28;
    for (const { n, r, y } of targets) {
      const top = Math.max(y - 12, bottom + 10);
      n.style.top = `${top}px`;
      bottom = top + n.offsetHeight;
      if (r) {
        const x1 = Math.min(r.right - stageRect.left + 4, sheetRect.right - stageRect.left - 8);
        const y2 = top + 12;
        links.append(
          svg("circle", { cx: x1, cy: y, r: 2.5 }),
          svg("path", { d: `M${x1} ${y} L${noteLeft - 24} ${y} L${noteLeft - 12} ${y2} L${noteLeft - 2} ${y2}` }),
        );
      }
    }
    el.style.minHeight = `${Math.max(sheetRect.height, bottom + 16)}px`;
    links.setAttribute("width", String(stageRect.width));
    links.setAttribute("height", String(Math.max(sheetRect.height, bottom + 16)));
  };
  return { el, layout };
}
