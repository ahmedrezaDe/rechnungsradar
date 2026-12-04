import { describe, expect, it } from "vitest";
import { normalizeIban, validateIban } from "./iban";

describe("normalizeIban", () => {
  it("strips spaces and upper-cases", () => {
    expect(normalizeIban("de89 3704 0044 0532 0130 00")).toBe("DE89370400440532013000");
  });
});

describe("validateIban", () => {
  it("accepts well-known valid IBANs", () => {
    expect(validateIban("DE89370400440532013000").ok).toBe(true);
    expect(validateIban("GB82WEST12345698765432").ok).toBe(true);
    expect(validateIban("FR1420041010050500013M02606").ok).toBe(true);
  });
  it("rejects a wrong check digit", () => {
    const r = validateIban("DE89370400440532013001");
    expect(r.ok).toBe(false);
    expect(r.reason).toBe("checksum");
  });
  it("rejects wrong length for the country", () => {
    const r = validateIban("DE8937040044053201300");
    expect(r.ok).toBe(false);
    expect(r.reason).toBe("length");
  });
  it("rejects bad characters and unknown country", () => {
    expect(validateIban("DE89-3704").reason).toBe("format");
    expect(validateIban("XX89370400440532013000").reason).toBe("country");
  });
  it("reports the country", () => {
    expect(validateIban("DE89370400440532013000").country).toBe("DE");
  });
});
