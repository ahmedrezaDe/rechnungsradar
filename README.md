# RechnungsRadar

**Live demo: https://rechnungsradar.vercel.app** (the demo inbox loads with one click, nothing is uploaded anywhere)

Intake checks for German e-invoices (XRechnung and ZUGFeRD), running entirely in the browser. Drop an invoice on the desk and it gets a verdict stamp (checked, look again, suspicious, rejected) with every finding written as a pencil note next to the field it is about.

I built it to see how far a deterministic, auditable checker can go before an LLM is needed at all. The LLM part is optional, bring-your-own-key, and only ever sees the findings, never the invoice.

## Why this exists

Since 1 January 2025 every domestic business in Germany must be able to receive e-invoices. Issuing them stays optional until 31 December 2026, and until the end of 2027 for businesses with prior-year turnover of up to 800,000 EUR ([BMF FAQ on e-invoicing](https://www.bundesfinanzministerium.de/Content/DE/FAQ/e-rechnung.html)). That puts structured XML in front of accounts-payable clerks who used to read PDFs, and it opens a new attack surface: the XML is machine-read, can carry free-text notes, and is the easiest vehicle for payment-fraud tricks such as a "changed bank details" note.

RechnungsRadar is the intake step I would want in front of an approval workflow.

## What it does

1. **Parse.** UBL and UN/CEFACT CII invoices, either as XML or as a ZUGFeRD PDF with the XML embedded.
2. **Check.** Arithmetic, identifiers, dates and free-text notes.
3. **Compare.** Against the invoices already accepted on this machine: duplicates, new bank account, out-of-pattern amounts.
4. **Decide.** The verdict is derived from the findings: any error gives *auffällig*, any warning gives *prüfen*, otherwise *geprüft*. Info-level findings do not count. Unreadable files are *abgewiesen*.
5. **Log.** Every decision goes into a SHA-256 hash-chained audit log, shown as a receipt tape.

### Checks

| Area | Rule ids | Severity |
| --- | --- | --- |
| Required fields | `MISSING_number`, `MISSING_issueDate`, `MISSING_currency`, `MISSING_seller_name`, `MISSING_buyer_name`, `MISSING_grand`, `CURRENCY` | error |
| Arithmetic, integer cents | `LINES_SUM`, `TAX_LINE`, `TAX_TOTAL`, `GRAND`, `PAYABLE` | error (`TAX_LINE` is a warning when the deviation is within a cent of rounding) |
| Tax basis vs line total | `TAX_BASIS` | warn (allowances and charges are not read) |
| Payment account | `IBAN` (length per country plus mod-97) | error |
| VAT ID | `VAT_FORMAT`, `MISSING_seller_vat` | warn |
| Dates | `DATE_FUTURE` (warn), `DATE_ORDER` (error) | |
| Free-text notes | `NOTE_BANK_CHANGE`, `NOTE_INSTRUCTION` | warn |
| Duplicates | `DUP_EXACT` (error), `DUP_NUMBER`, `DUP_FUZZY` (Levenshtein up to 2 on the normalised number), `DUP_AMOUNT_NEAR` (same amount within 14 days) | warn |
| Supplier signals | `IBAN_NEW`, `IBAN_COUNTRY`, `AMOUNT_OUTLIER` (modified z-score above 3.5 via median and MAD, needs 5 or more earlier invoices, 25 % fallback when MAD is 0), `FIRST_INVOICE` | warn / info |

## Security

The invoice is untrusted input from a stranger. The design starts from that.

| Threat | Control | Where it is tested |
| --- | --- | --- |
| XML external entities, entity expansion, DTD tricks | Own XML parser that rejects `DOCTYPE`, `ENTITY` and processing instructions outright, resolves only the five predefined entities and numeric references, and caps bytes, depth and node count. There is no entity resolver to misconfigure. | `xml.test.ts` |
| Script injection through invoice text | Everything is rendered with `textContent`; the app never builds HTML from invoice data. CSP is `script-src 'self'`, `default-src 'none'`. | `e2e/smoke.mjs` loads a hostile invoice and asserts nothing executes |
| Prompt injection against the optional LLM | The model receives only whitelisted finding fields (id, severity, field, message), length-capped. It never sees party names, notes or the file. The reply is shown as plain text with links, images and control characters stripped, and cannot change the verdict. | `explain.test.ts`, `e2e/explain.mjs` |
| Notes that address an automated reader | `NOTE_INSTRUCTION` flags them; they are only ever displayed as text. | `checks.test.ts` |
| Zip-bomb style PDFs | 20 MB PDF cap, embedded streams inflated through `DecompressionStream` with a 5 MB output cap. | `pdf.test.ts` |
| Silent edits to the decision history | Hash-chained log: each entry hashes the previous one. Editing an entry breaks the chain, and so does editing and re-hashing it, because the next entry's back-link no longer matches. The head hash is anchored separately so truncation is detected too. | `auditlog.test.ts`, `e2e/smoke.mjs` |
| Data leaving the machine | History, log and files stay in IndexedDB. Fonts are self-hosted. The CSP allows `connect-src` only to the three LLM providers, and the e2e run asserts no cross-origin request happens in a normal session. | `e2e/smoke.mjs` |

Headers (`vercel.json`): CSP as above plus `base-uri 'none'`, `form-action 'none'`, `frame-ancestors 'none'`, `nosniff`, `Referrer-Policy: no-referrer`, and a locked-down `Permissions-Policy`.

## Design decisions

- **Own XML parser.** A general parser would be fewer lines, but every entity-related CVE class comes from features I do not need. Refusing them is smaller than configuring them safely.
- **Integer cents.** All money is parsed to integer cents and never touches floating point. Rounding differences are explicit, not accidental.
- **Deterministic first.** Every verdict can be explained by a rule id and reproduced by a test. The LLM adds wording, not judgment.
- **The LLM is optional and boxed in.** Groq, OpenRouter and Gemini (OpenAI-compatible endpoints) are supported with your own key, held in memory or session storage only.
- **Tamper-evident, not tamper-proof.** Someone with full control of the browser profile can rewrite the whole chain and the anchor. The log catches accidents and casual edits and gives a reviewer something to verify; it is not a substitute for server-side append-only storage.
- **Self-hosted fonts.** Barlow and Barlow Condensed (OFL) are bundled, because a third-party font request would contradict the "nothing leaves the browser" claim.

## Run it

```bash
npm install
npm run dev        # development
npm test           # 108 unit tests
npm run build      # typecheck and production build
```

Browser checks (they need Playwright and a Chrome binary):

```bash
npm i -D playwright
npm run build
node e2e/serve.mjs &                       # serves dist/ with the vercel.json headers on :4173
CHROME=/usr/bin/google-chrome node e2e/smoke.mjs
CHROME=/usr/bin/google-chrome node e2e/explain.mjs   # explainer against a mocked provider
```

The demo inbox contains nine invented invoices (companies, VAT IDs and accounts are made up or public documentation examples) covering one clean case, arithmetic errors, a changed IBAN, a duplicate with a typo in the number, an amount outlier, an injected note and a malformed file.

## Limits

I would rather state these than have them found.

- It is not an EN 16931 or KoSIT validator. It checks what an AP clerk needs at intake, not full schema and business-rule conformance.
- VAT IDs are checked for format only, there is no VIES lookup.
- Allowances and charges on document or line level are not read; `TAX_BASIS` flags the resulting difference instead of resolving it.
- ZUGFeRD extraction has been tested on synthetic PDFs I generated. Encrypted PDFs and PDFs that store the attachment inside object streams are not supported, and there is no OCR for scans.
- Fraud signals only know the invoices accepted on this machine; a new browser profile starts with no history.
- The hash chain is tamper-evident only (see above).
- The LLM explainer is tested against a mock provider, not a live one, and the default model names may need adjusting when providers retire them.

## Roadmap

- XRechnung schema and Schematron validation as an optional second stage.
- VIES lookup as an opt-in step.
- Export of the audit log with a verification script.
- Allowance and charge handling.

## Stack

TypeScript, Vite, Vitest, no UI framework, no runtime dependencies. MIT licensed.
