import { describe, expect, it } from "vitest";
import { levenshtein, median, mad } from "./stats";

describe("levenshtein", () => {
  it("is zero for equal strings and counts single edits", () => {
    expect(levenshtein("abc", "abc")).toBe(0);
    expect(levenshtein("abc", "abd")).toBe(1);
    expect(levenshtein("abc", "abcd")).toBe(1);
    expect(levenshtein("kitten", "sitting")).toBe(3);
    expect(levenshtein("", "abc")).toBe(3);
  });
});

describe("median and mad", () => {
  it("median of odd and even lists", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([1, 2, 3, 4])).toBe(2.5);
  });
  it("mad is the median absolute deviation", () => {
    expect(mad([1, 1, 2, 2, 4, 6, 9])).toBe(1);
  });
});
