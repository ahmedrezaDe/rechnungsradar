import { describe, expect, it } from "vitest";
import { parseCents, formatCents, vatCents, sumCents, toDecimal } from "./money";

describe("parseCents", () => {
  it("reads plain decimals without float error", () => {
    expect(parseCents("0.10")).toBe(10);
    expect(parseCents("19.99")).toBe(1999);
    expect(parseCents("1234.5")).toBe(123450);
    expect(parseCents("100")).toBe(10000);
  });
  it("handles negatives and surrounding whitespace", () => {
    expect(parseCents(" -12.30 ")).toBe(-1230);
  });
  it("keeps sub-cent precision by rounding half away from zero", () => {
    expect(parseCents("1.005")).toBe(101);
    expect(parseCents("-1.005")).toBe(-101);
  });
  it("rejects anything that is not a plain decimal", () => {
    expect(parseCents("1,234.56")).toBeNull();
    expect(parseCents("12,50")).toBeNull();
    expect(parseCents("abc")).toBeNull();
    expect(parseCents("")).toBeNull();
    expect(parseCents("1e3")).toBeNull();
  });
});

describe("vatCents", () => {
  it("rounds half up on the cent", () => {
    expect(vatCents(10000, 19)).toBe(1900);
    expect(vatCents(1050, 19)).toBe(200); // 199.5 -> 200
    expect(vatCents(333, 7)).toBe(23); // 23.31
  });
  it("is zero for zero rate", () => {
    expect(vatCents(99999, 0)).toBe(0);
  });
});

describe("sumCents and formatCents", () => {
  it("sums exactly", () => {
    expect(sumCents([10, 20, 30])).toBe(60);
  });
  it("formats with two decimals and a currency", () => {
    expect(formatCents(123456, "EUR")).toBe("1.234,56 EUR");
    expect(formatCents(-5, "EUR")).toBe("-0,05 EUR");
  });
});

describe("toDecimal", () => {
  it("writes cents as a plain decimal for XML", () => {
    expect(toDecimal(1999)).toBe("19.99");
    expect(toDecimal(5)).toBe("0.05");
    expect(toDecimal(-5)).toBe("-0.05");
    expect(toDecimal(100)).toBe("1.00");
  });
});
