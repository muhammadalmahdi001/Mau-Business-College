import { describe, expect, it } from "vitest";
import { asArr, clip, first, inDays, label, num, parseCsv, rec, seconds, str } from "./ui57";

describe("ui57 loose readers (A57)", () => {
  it("reads lists from arrays or from the first matching key", () => {
    expect(asArr([1, 2])).toEqual([1, 2]);
    expect(asArr({ items: [3], rows: [4] }, "rows", "items")).toEqual([4]);
    expect(asArr({ x: 1 }, "items")).toEqual([]);
    expect(asArr(null, "items")).toEqual([]);
  });
  it("never throws on odd values", () => {
    expect(num("12.5")).toBe(12.5);
    expect(num("abc", 7)).toBe(7);
    expect(num(Infinity, 3)).toBe(3);
    expect(str(null, "x")).toBe("x");
    expect(rec([1])).toEqual({});
    expect(first(undefined, "", "b", "c")).toBe("b");
  });
  it("formats words and short text", () => {
    expect(label("document_check")).toBe("Document check");
    expect(label("camelCaseWord")).toBe("Camel Case Word");
    expect(clip("abcdefghij", 5)).toBe("abcd…");
    expect(seconds(125)).toBe("2m 05s");
  });
  it("counts days to a date", () => {
    const now = new Date("2026-11-19T00:00:00Z").getTime();
    expect(inDays("2026-11-24T00:00:00Z", now)).toBe(5);
    expect(inDays(null, now)).toBeNull();
  });
});

describe("parseCsv (A57)", () => {
  it("handles quotes, doubled quotes, commas and CRLF", () => {
    const rows = parseCsv('title,author\r\n"Maths, Book 1","O""Neil"\nPlain,Person\n');
    expect(rows).toEqual([
      ["title", "author"],
      ["Maths, Book 1", 'O"Neil'],
      ["Plain", "Person"],
    ]);
  });
  it("skips blank lines and keeps a final row with no newline", () => {
    expect(parseCsv("a,b\n\n1,2")).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
  });
});
