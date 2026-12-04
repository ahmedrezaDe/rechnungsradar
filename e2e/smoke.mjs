import { chromium } from "playwright";
const url = process.env.BASE_URL ?? "http://127.0.0.1:4173/";
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ["--no-sandbox"] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
const problems = [];
const ignorable = (t) => /fonts\.(googleapis|gstatic)|ERR_(NAME|INTERNET|CONNECTION|TUNNEL|PROXY)|Failed to load resource/i.test(t);
page.on("console", (m) => { if (m.type() === "error" && !ignorable(m.text())) problems.push("console: " + m.text()); });
page.on("pageerror", (e) => problems.push("pageerror: " + e.message));
await page.addInitScript(() => {
  document.addEventListener("securitypolicyviolation", (e) => {
    if (!/fonts\./.test(e.blockedURI)) (window.__csp ??= []).push(e.violatedDirective + " " + e.blockedURI);
  });
});
const check = (name, ok, extra = "") => { console.log((ok ? "PASS " : "FAIL ") + name + (extra ? "  " + extra : "")); if (!ok) problems.push("assert: " + name); };

await page.goto(url, { waitUntil: "load" });
await page.getByRole("button", { name: "Load the demo inbox" }).click();
await page.waitForSelector(".item");
await page.waitForTimeout(800);

const rows = await page.$$eval(".item", (els) => els.map((e) => ({ who: e.querySelector(".who").textContent, sub: e.querySelector(".sub span").textContent, chip: e.querySelector(".chip").textContent })));
check("nine items in the inbox", rows.length === 9, String(rows.length));
const want = ["GEPRÜFT","GEPRÜFT","AUFFÄLLIG","AUFFÄLLIG","PRÜFEN","PRÜFEN","PRÜFEN","ABGEWIESEN","PRÜFEN"];
const got = rows.map((r) => r.chip.toUpperCase());
check("verdicts match the demo design", JSON.stringify(got) === JSON.stringify(want), got.join(","));

// hostile invoice
const bad = `<?xml version="1.0"?><Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2"><cbc:ID>&lt;img src=x onerror=&quot;window.__pwned=1&quot;&gt;</cbc:ID><cbc:IssueDate>2026-12-01</cbc:IssueDate><cbc:Note>&lt;script&gt;window.__pwned=2&lt;/script&gt;</cbc:Note><cbc:DocumentCurrencyCode>EUR</cbc:DocumentCurrencyCode><cac:AccountingSupplierParty><cac:Party><cac:PartyLegalEntity><cbc:RegistrationName>&lt;b onmouseover=window.__pwned=3&gt;Evil &amp; Co&lt;/b&gt;</cbc:RegistrationName></cac:PartyLegalEntity></cac:Party></cac:AccountingSupplierParty><cac:AccountingCustomerParty><cac:Party><cac:PartyLegalEntity><cbc:RegistrationName>Buyer</cbc:RegistrationName></cac:PartyLegalEntity></cac:Party></cac:AccountingCustomerParty></Invoice>`;
await page.setInputFiles("input[type=file]", { name: "hostile.xml", mimeType: "text/xml", buffer: Buffer.from(bad) });
await page.waitForTimeout(800);
const inj = await page.evaluate(() => ({
  pwned: window.__pwned,
  imgs: document.querySelectorAll(".sheet img, .sheet script, .sheet b, .bench img, .inbox img, .inbox b").length,
  shows: document.querySelector(".sheet")?.textContent.includes("<img src=x"),
}));
check("hostile markup is shown as text, never executed", inj.pwned === undefined && inj.imgs === 0 && inj.shows === true, JSON.stringify(inj));

// tamper simulation
await page.getByRole("button", { name: "Simulate tampering" }).click();
await page.waitForTimeout(300);
const broken = await page.textContent(".chain");
check("tampering is detected", /broken at entry 1/.test(broken), broken);
await page.getByRole("button", { name: "Undo tampering" }).click();
await page.waitForTimeout(300);
check("undo restores the chain", /intact/.test(await page.textContent(".chain")));

// accept, reload, persistence, duplicate detection
await page.locator(".item", { hasText: "RE-2026-0431" }).click();
await page.getByRole("button", { name: "Add to supplier history" }).click();
await page.waitForTimeout(500);
const entriesBefore = await page.$$eval(".entry", (e) => e.length);
await page.reload({ waitUntil: "load" });
await page.waitForSelector(".chain");
await page.waitForTimeout(500);
const entriesAfter = await page.$$eval(".entry", (e) => e.length);
check("log survives a reload and the chain still verifies", entriesAfter === entriesBefore && /intact/.test(await page.textContent(".chain")), `${entriesBefore} -> ${entriesAfter}`);

await page.evaluate(() => document.fonts.ready);
const fonts = await page.evaluate(() => ({ b: document.fonts.check('700 20px "Barlow Condensed"'), t: document.fonts.check('400 15px Barlow'), loaded: [...document.fonts].filter(f => f.status === "loaded").length }));
check("self-hosted Barlow fonts load", fonts.b && fonts.t && fonts.loaded >= 3, JSON.stringify(fonts));
const external = await page.evaluate(() => performance.getEntriesByType("resource").map(r => new URL(r.name).host).filter(h => h !== location.host));
check("no request leaves this origin", external.length === 0, external.join(","));
const csp = await page.evaluate(() => window.__csp ?? []);
check("no CSP violations in the whole session", csp.length === 0, csp.join(" | "));
await browser.close();
console.log(problems.length ? "\nPROBLEMS:\n" + problems.join("\n") : "\nall clear");
process.exit(problems.length ? 1 : 0);
