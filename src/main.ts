import "./style.css";
import { h, clear } from "./ui/dom";
import { buildStage, deDate, VERDICT_LABEL, type Stage } from "./ui/sheet";
import { demoHistory, demoInbox } from "./ui/demo";
import { load, save, wipe, persistent } from "./ui/store";
import { intake, type IntakeResult, type Verdict } from "./engine/review";
import { appendEntry, verifyChain, type LogEntry, type Verification } from "./engine/auditlog";
import { formatCents } from "./engine/money";
import { explain, PROVIDERS } from "./engine/explain";
import type { Invoice } from "./engine/invoice";

type Item = {
  id: string;
  name: string;
  receivedAt: string;
  result: IntakeResult;
  preview: string;
  status: "pending" | "accepted" | "rejected";
  stamped: boolean;
};

const MAX_FILE = 20_000_000;
const today = () => new Date().toLocaleDateString("sv-SE");

const state = {
  items: [] as Item[],
  selected: null as string | null,
  history: [] as Invoice[],
  log: [] as LogEntry[],
  head: "",
  tamperedAt: null as number | null,
  verification: { ok: true } as Verification,
};
let stage: Stage | null = null;
let seq = 0;

const root = document.getElementById("app")!;
const live = h("p", { class: "sr", role: "status", "aria-live": "polite" });
const fileInput = h("input", { type: "file", multiple: true, accept: ".xml,.pdf,application/xml,text/xml,application/pdf", class: "sr", tabindex: "-1" });
const inboxEl = h("ul", { class: "inbox", "aria-label": "Received invoices" });
const benchEl = h("section", { class: "bench", "aria-label": "Review" });
const tapeHead = h("div", { class: "tape-head" });
const tapeList = h("ol", { class: "entries", "aria-label": "Audit log entries" });

const say = (m: string) => { live.textContent = m; };

function displayLog(): LogEntry[] {
  if (state.tamperedAt === null) return state.log;
  return state.log.map((e, i) => (i === state.tamperedAt ? { ...e, detail: e.detail + " (edited later)" } : e));
}

async function logEvent(action: string, subject: string, detail: string) {
  state.log = await appendEntry(state.log, { at: new Date().toISOString(), action, subject, detail });
  state.head = state.log[state.log.length - 1].hash;
  await save("log", state.log);
  try { localStorage.setItem("rr.head", state.head); } catch { /* storage blocked: anchor not kept */ }
}

async function persistHistory() { await save("history", state.history); }

function verdictOf(item: Item): Verdict | "refused" {
  return item.result.ok ? item.result.verdict : "refused";
}

async function receive(files: { name: string; bytes: Uint8Array }[]) {
  let first: string | null = null;
  for (const f of files) {
    const res: IntakeResult =
      f.bytes.length > MAX_FILE
        ? { ok: false, code: "too-large", message: "The file is larger than the 20 MB safety limit." }
        : await intake(f.bytes, today(), state.history);
    const preview = f.bytes[0] === 0x25 ? "" : new TextDecoder("utf-8").decode(f.bytes.subarray(0, 600));
    const item: Item = { id: `i${++seq}`, name: f.name, receivedAt: today(), result: res, preview, status: "pending", stamped: false };
    state.items.push(item);
    first ??= item.id;
    const subject = res.ok ? res.invoice.number || f.name : f.name;
    const detail = res.ok
      ? `${res.verdict}: ${res.findings.filter((x) => x.severity === "error").length} errors, ${res.findings.filter((x) => x.severity === "warn").length} checks`
      : `refused: ${res.code}`;
    await logEvent("received", subject, detail);
  }
  if (first) state.selected = first;
  await refreshAll();
  say(`${files.length} file${files.length === 1 ? "" : "s"} received.`);
}

async function decide(item: Item, status: "accepted" | "rejected") {
  if (item.status !== "pending") return;
  item.status = status;
  if (status === "accepted" && item.result.ok) {
    state.history.push(item.result.invoice);
    await persistHistory();
  }
  await logEvent(status, item.result.ok ? item.result.invoice.number || item.name : item.name, `verdict was ${verdictOf(item)}`);
  await refreshAll();
  say(status === "accepted" ? "Added to supplier history." : "Rejected.");
}

async function loadDemo() {
  await wipe();
  try { localStorage.removeItem("rr.head"); } catch { /* ignore */ }
  Object.assign(state, { items: [], selected: null, history: [], log: [], head: "", tamperedAt: null });
  const t = today();
  state.history = demoHistory(t);
  await persistHistory();
  await logEvent("seeded", "demo", `${state.history.length} earlier invoices from Hanseatische Schrauben GmbH`);
  const files = demoInbox(t).map((d) => ({ name: d.name, bytes: new TextEncoder().encode(d.text) }));
  await receive(files);
  state.selected = state.items.find((i) => i.name.startsWith("06"))?.id ?? state.selected;
  await refreshAll();
}

async function clearAll() {
  await wipe();
  try { localStorage.removeItem("rr.head"); } catch { /* ignore */ }
  Object.assign(state, { items: [], selected: null, history: [], log: [], head: "", tamperedAt: null });
  await refreshAll();
  say("Everything was removed from this browser.");
}

function gross(item: Item): string {
  if (!item.result.ok) return "";
  const i = item.result.invoice;
  const g = i.totals.grand ?? i.totals.payable;
  return g === undefined ? "" : formatCents(g, i.currency || "EUR");
}

function renderInbox() {
  clear(inboxEl);
  if (!state.items.length) {
    inboxEl.append(h("li", { class: "empty-tray" }, "Nothing received yet."));
    return;
  }
  for (const it of state.items) {
    const v = verdictOf(it);
    const who = it.result.ok ? it.result.invoice.seller.name || it.name : it.name;
    inboxEl.append(
      h("li", null,
        h("button", {
          type: "button", class: "item", "aria-current": state.selected === it.id ? "true" : null,
          onclick: () => { state.selected = it.id; renderInbox(); renderBench(); },
        },
          h("span", { class: "who" }, who),
          h("span", { class: "sub" },
            h("span", null, it.result.ok ? it.result.invoice.number || "no number" : "refused"),
            h("span", { class: "amt" }, gross(it))),
          h("span", { class: `chip verdict-${v}` }, VERDICT_LABEL[v]),
          it.status !== "pending" ? h("span", { class: "decided" }, it.status === "accepted" ? "in history" : "rejected") : null,
        )),
    );
  }
}

const WHY: Record<Verdict, string> = {
  geprueft: "No error or warning. It still needs a human to approve payment.",
  pruefen: "At least one check needs a human look before this is paid.",
  auffaellig: "At least one check failed. Do not pay before this is resolved.",
};

const REFUSED_WHY: Record<string, string> = {
  doctype: "The file declares a DOCTYPE or an entity. E-invoices never need one, and external entities are how an XML file gets a server to read other files (XXE). It was refused before any of it was interpreted.",
  entity: "The file uses an entity reference the parser does not support. Only the five predefined entities and numeric references are read.",
  size: "The file is larger than the safety limit for an XML invoice.",
  depth: "The XML is nested deeper than any invoice needs.",
  nodes: "The XML has more elements than any invoice needs.",
};

const llm = { provider: PROVIDERS[0].id, model: PROVIDERS[0].defaultModel, key: "", keep: false };
try {
  const saved = sessionStorage.getItem("rr.llm");
  if (saved) Object.assign(llm, JSON.parse(saved), { keep: true });
} catch { /* storage blocked or unreadable: start empty */ }

function explainPanel(item: Item & { result: Extract<IntakeResult, { ok: true }> }): HTMLElement {
  const out = h("p", { class: "llm-out", hidden: true });
  const status = h("p", { class: "fine", role: "status" });
  const provider = h("select", { "aria-label": "Provider" }, ...PROVIDERS.map((p) => h("option", { value: p.id, selected: p.id === llm.provider ? true : null }, p.label)));
  const model = h("input", { type: "text", "aria-label": "Model name", value: llm.model, autocomplete: "off", spellcheck: "false" });
  const key = h("input", { type: "password", "aria-label": "API key", value: llm.key, autocomplete: "off", placeholder: "Your own API key" });
  const keep = h("input", { type: "checkbox", checked: llm.keep ? true : null });
  const go = h("button", { type: "button", class: "btn primary" }, "Explain");
  provider.addEventListener("change", () => {
    const p = PROVIDERS.find((x) => x.id === provider.value)!;
    llm.provider = p.id;
    model.value = llm.model = p.defaultModel;
  });
  go.addEventListener("click", async () => {
    const p = PROVIDERS.find((x) => x.id === provider.value)!;
    llm.provider = p.id; llm.model = model.value.trim(); llm.key = key.value; llm.keep = keep.checked;
    try {
      if (llm.keep) sessionStorage.setItem("rr.llm", JSON.stringify({ provider: llm.provider, model: llm.model, key: llm.key }));
      else sessionStorage.removeItem("rr.llm");
    } catch { /* ignore */ }
    go.disabled = true;
    status.textContent = "Asking the model...";
    out.hidden = true;
    try {
      const text = await explain({ provider: p, model: llm.model, apiKey: llm.key, findings: item.result.findings, verdict: item.result.verdict });
      out.textContent = text;
      out.hidden = false;
      status.textContent = "Written by the model, so it can be wrong. The verdict above is computed by code, not by the model.";
    } catch (e) {
      status.textContent = e instanceof Error ? e.message : "The request failed.";
    } finally {
      go.disabled = false;
    }
  });
  return h("details", { class: "llm" },
    h("summary", null, "Explain these findings in plain language (optional)"),
    h("p", { class: "fine" }, "Uses your own free API key, sent straight from this page to the provider you pick. Only rule ids and finding messages are sent, never the file, party names or notes. Free tiers may use prompts for training."),
    h("div", { class: "llm-row" }, provider, model, key),
    h("label", { class: "llm-keep" }, keep, " Keep the key for this tab only"),
    h("p", null, go),
    status, out,
  );
}

function renderBench() {
  clear(benchEl);
  stage = null;
  const item = state.items.find((i) => i.id === state.selected);
  if (!item) {
    benchEl.append(
      h("div", { class: "invite" },
        h("h2", null, "Drop an invoice on the desk"),
        h("p", null, "XRechnung or ZUGFeRD files are read in this browser and never uploaded. Each one gets stamped, checked and filed in a tamper-evident log."),
        h("p", { class: "invite-actions" },
          h("button", { type: "button", class: "btn primary", onclick: () => void loadDemo() }, "Load the demo inbox"),
          h("button", { type: "button", class: "btn", onclick: () => fileInput.click() }, "Choose files")),
      ),
    );
    return;
  }
  const bar = h("div", { class: "bar" },
    h("div", { class: "bar-text" },
      h("strong", null, item.name),
      h("span", null, item.result.ok ? WHY[item.result.verdict] : "Refused: this file was not read as an invoice.")),
    h("div", { class: "bar-actions" },
      ...(item.status === "pending"
        ? [
            h("button", { type: "button", class: "btn primary", disabled: item.result.ok ? null : true, onclick: () => void decide(item, "accepted") }, "Add to supplier history"),
            h("button", { type: "button", class: "btn", onclick: () => void decide(item, "rejected") }, "Reject"),
          ]
        : [h("span", { class: "decided-note" }, item.status === "accepted" ? "Added to supplier history" : "Rejected")]),
    ),
  );
  benchEl.append(bar);
  if (item.result.ok) {
    stage = buildStage(item.result.invoice, item.result.findings, item.result.verdict, item.receivedAt, !item.stamped);
    item.stamped = true;
    benchEl.append(stage.el);
    benchEl.append(explainPanel(item as Item & { result: Extract<IntakeResult, { ok: true }> }));
    stage.layout();
    void document.fonts?.ready.then(() => stage?.layout());
  } else {
    const r = item.result;
    benchEl.append(
      h("div", { class: "refused" },
        h("div", { class: "stamp stamp-verdict verdict-refused thump", "aria-hidden": "true" }, h("span", { class: "s1" }, VERDICT_LABEL.refused)),
        h("h2", null, "Refused at the door"),
        h("p", null, REFUSED_WHY[r.code] ?? r.message, " ", h("code", { class: "rule" }, r.code)),
        item.preview ? h("pre", { class: "raw", "aria-label": "Start of the file, shown as plain text" }, item.preview) : null,
      ),
    );
  }
}

async function renderTape() {
  const log = displayLog();
  state.verification = await verifyChain(log, state.head || undefined);
  const v = state.verification;
  clear(tapeHead);
  tapeHead.append(
    h("strong", null, "Audit log"),
    h("span", { class: `chain ${v.ok ? "ok" : "bad"}`, role: "status" },
      log.length === 0 ? "Empty" : v.ok ? `Chain intact, ${log.length} entries` : `Chain broken at entry ${v.brokenAt}`),
    h("span", { class: "tape-actions" },
      h("button", { type: "button", class: "btn small", disabled: state.head ? null : true,
        onclick: () => { void navigator.clipboard?.writeText(state.head); say("Head hash copied."); } }, "Copy head hash"),
      state.tamperedAt === null
        ? h("button", { type: "button", class: "btn small", disabled: state.log.length < 2 ? true : null,
            onclick: () => { state.tamperedAt = Math.min(1, state.log.length - 1); void renderTape(); } }, "Simulate tampering")
        : h("button", { type: "button", class: "btn small primary", onclick: () => { state.tamperedAt = null; void renderTape(); } }, "Undo tampering"),
    ),
  );
  clear(tapeList);
  const broken = v.ok ? -1 : v.brokenAt;
  log.forEach((e, i) => {
    tapeList.append(
      h("li", { class: `entry${i === broken ? " broken" : ""}${broken >= 0 && i > broken ? " after" : ""}` },
        h("span", { class: "n" }, `#${e.seq}`),
        h("span", { class: "t" }, `${deDate(e.at.slice(0, 10))} ${e.at.slice(11, 16)}`),
        h("span", { class: "a" }, e.action),
        h("span", { class: "s" }, e.subject),
        h("code", { class: "hash" }, e.hash.slice(0, 10)),
      ),
    );
  });
  tapeList.scrollLeft = tapeList.scrollWidth;
}

async function refreshAll() {
  renderInbox();
  renderBench();
  await renderTape();
}

async function readFiles(list: FileList | File[]) {
  const files = await Promise.all([...list].map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })));
  if (files.length) await receive(files);
}

function build() {
  root.append(
    live,
    h("header", { class: "top" },
      h("h1", { class: "brand" }, "RechnungsRadar"),
      h("p", { class: "claim" }, "Checks e-invoices before anyone pays them."),
      h("div", { class: "top-actions" },
        h("button", { type: "button", class: "btn", onclick: () => void loadDemo() }, "Load demo inbox"),
        h("button", { type: "button", class: "btn primary", onclick: () => fileInput.click() }, "Choose files"),
        h("button", { type: "button", class: "btn", onclick: () => void clearAll() }, "Clear this browser")),
    ),
    h("main", { class: "grid" },
      h("aside", { class: "tray" }, h("div", { class: "drop", "aria-hidden": "true" }, "Drop XML or ZUGFeRD PDF anywhere"), inboxEl),
      benchEl),
    h("footer", { class: "tape" }, tapeHead, tapeList,
      h("p", { class: "fine" }, persistent ? "History and log are kept in this browser only." : "Storage is blocked here, so history lasts until you close the tab.")),
    fileInput,
  );
  fileInput.addEventListener("change", () => { if (fileInput.files) void readFiles(fileInput.files).then(() => { fileInput.value = ""; }); });
  window.addEventListener("dragover", (e) => { e.preventDefault(); document.body.classList.add("dragging"); });
  window.addEventListener("dragleave", (e) => { if (!e.relatedTarget) document.body.classList.remove("dragging"); });
  window.addEventListener("drop", (e) => {
    e.preventDefault();
    document.body.classList.remove("dragging");
    if (e.dataTransfer?.files.length) void readFiles(e.dataTransfer.files);
  });
  let t = 0;
  window.addEventListener("resize", () => { clearTimeout(t); t = window.setTimeout(() => stage?.layout(), 80); });
}

async function boot() {
  state.history = (await load<Invoice[]>("history")) ?? [];
  state.log = (await load<LogEntry[]>("log")) ?? [];
  try { state.head = localStorage.getItem("rr.head") ?? ""; } catch { state.head = ""; }
  if (!state.head && state.log.length) state.head = state.log[state.log.length - 1].hash;
  build();
  await refreshAll();
}
void boot();
