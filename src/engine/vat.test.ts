import { describe, expect, it } from "vitest";
import { checkVatIdFormat } from "./vat";

describe("checkVatIdFormat", () => {
  it("accepts a German VAT ID shape", () => {
    expect(checkVatIdFormat("DE123456789")).toEqual({ ok: true, country: "DE" });
    expect(checkVatIdFormat("de 123 456 789").ok).toBe(true);
  });
  it("rejects wrong length for DE", () => {
    expect(checkVatIdFormat("DE12345678").ok).toBe(false);
  });
  it("accepts Austrian, French and Dutch shapes", () => {
    expect(checkVatIdFormat("ATU12345678").ok).toBe(true);
    expect(checkVatIdFormat("FR12345678901").ok).toBe(true);
    expect(checkVatIdFormat("NL123456789B01").ok).toBe(true);
  });
  it("flags a country it has no pattern for as unknown, not wrong", () => {
    const r = checkVatIdFormat("SE123456789001");
    expect(r.ok).toBe(true);
    expect(r.unchecked).toBe(true);
  });
  it("rejects empty and garbage", () => {
    expect(checkVatIdFormat("").ok).toBe(false);
    expect(checkVatIdFormat("12").ok).toBe(false);
  });
});
