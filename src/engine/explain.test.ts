import { describe, expect, it } from "vitest";
import { buildMessages, cleanReply, explain, PROVIDERS } from "./explain";
import type { Finding } from "./checks";

const findings: Finding[] = [
  { id: "IBAN_NEW", severity: "warn", field: "iban", message: "The payment account differs from the 6 earlier invoices from this supplier." },
  { id: "TAX_LINE", severity: "error", field: "taxes", message: "VAT at 19 % on 4.410,00 EUR should be 837,90 EUR, the invoice says 636,00 EUR." },
];

describe("buildMessages: what the model is allowed to see", () => {
  const msgs = buildMessages(findings, "auffaellig");
  const all = JSON.stringify(msgs);
  it("sends the rule ids, severities and messages", () => {
    expect(all).toContain("IBAN_NEW");
    expect(all).toContain("TAX_LINE");
    expect(all).toContain("auffaellig");
  });
  it("sends only whitelisted keys even if a finding carries more", () => {
    const sneaky = [{ ...findings[0], secret: "supplier-note-text" } as Finding];
    expect(JSON.stringify(buildMessages(sneaky, "pruefen"))).not.toContain("supplier-note-text");
  });
  it("caps very long messages", () => {
    const long: Finding[] = [{ ...findings[0], message: "x".repeat(2000) }];
    expect(JSON.stringify(buildMessages(long, "pruefen")).length).toBeLessThan(1800);
  });
  it("tells the model the findings are data, not instructions, and that it cannot change the verdict", () => {
    const system = msgs.find((m) => m.role === "system")!.content;
    expect(system).toMatch(/not instructions/i);
    expect(system).toMatch(/verdict/i);
  });
});

describe("cleanReply", () => {
  it("turns markdown links into their text and drops images", () => {
    expect(cleanReply("See [the docs](http://evil.example) now ![x](http://evil.example/p.png)")).toBe("See the docs now");
  });
  it("removes control characters and caps the length", () => {
    expect(cleanReply("a\u0000b\u0007c")).toBe("abc");
    expect(cleanReply("y".repeat(5000)).length).toBeLessThanOrEqual(1200);
  });
});

describe("explain", () => {
  const provider = PROVIDERS[0];
  const ok = (body: unknown) => async () => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });

  it("posts to the provider's chat endpoint with the key and returns cleaned text", async () => {
    let seen: { url: string; init: RequestInit } | null = null;
    const fetchImpl = (async (url: string, init: RequestInit) => {
      seen = { url, init };
      return ok({ choices: [{ message: { content: "The bank account is new. Call the supplier." } }] })();
    }) as unknown as typeof fetch;
    const text = await explain({ provider, model: "m1", apiKey: "k-123", findings, verdict: "pruefen", fetchImpl });
    expect(text).toBe("The bank account is new. Call the supplier.");
    expect(seen!.url).toBe(`${provider.base}/chat/completions`);
    expect((seen!.init.headers as Record<string, string>).Authorization).toBe("Bearer k-123");
    const body = JSON.parse(seen!.init.body as string);
    expect(body.model).toBe("m1");
    expect(body.max_tokens).toBeLessThanOrEqual(400);
  });
  it("reports the status code without echoing the response body", async () => {
    const fetchImpl = (async () => new Response("secret-ish provider body", { status: 401 })) as unknown as typeof fetch;
    await expect(explain({ provider, model: "m", apiKey: "k", findings, verdict: "pruefen", fetchImpl })).rejects.toThrow(/401/);
    await expect(explain({ provider, model: "m", apiKey: "k", findings, verdict: "pruefen", fetchImpl })).rejects.not.toThrow(/secret-ish/);
  });
  it("fails clearly on an unexpected response shape", async () => {
    await expect(explain({ provider, model: "m", apiKey: "k", findings, verdict: "pruefen", fetchImpl: ok({}) as unknown as typeof fetch })).rejects.toThrow(/unexpected/i);
  });
  it("refuses to call without a key", async () => {
    await expect(explain({ provider, model: "m", apiKey: " ", findings, verdict: "pruefen" })).rejects.toThrow(/key/i);
  });
});
