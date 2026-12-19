import { describe, expect, it } from "vitest";
import {
  cleanNumber,
  lengthOf,
  numText,
  numOrNull,
  sizeOf,
  sortBy,
  tallyBy,
  wholeOrNull,
} from "./ui60";
import { scaleProblems } from "./custom/GradingScalesPanel";

describe("ui60 helpers", () => {
  it("writes lengths of time in words", () => {
    expect(lengthOf(0)).toBe("0 min");
    expect(lengthOf(45)).toBe("45 min");
    expect(lengthOf(130)).toBe("2 h 10 min");
    expect(lengthOf(60 * 24 * 3)).toBe("3 days");
    expect(lengthOf(60 * 24)).toBe("1 day");
  });
  it("writes sizes", () => {
    expect(sizeOf(0)).toBe("0 B");
    expect(sizeOf(1536)).toBe("1.5 KB");
    expect(sizeOf(5 * 1024 * 1024)).toBe("5.0 MB".replace(".0", ""));
  });
  it("reads numbers safely", () => {
    expect(cleanNumber("a1b2.5")).toBe("12.5");
    expect(wholeOrNull("12")).toBe(12);
    expect(wholeOrNull("1.5")).toBeNull();
    expect(numOrNull("")).toBeNull();
    expect(numOrNull("3.2")).toBe(3.2);
    expect(numText(undefined)).toBe("—");
    expect(numText("2.456", "%")).toBe("2.46%");
  });
  it("sorts and tallies", () => {
    expect(sortBy([{ n: "b" }, { n: "A" }], "n").map((r) => r.n)).toEqual(["A", "b"]);
    expect(tallyBy([{ s: "open" }, { s: "open" }, { s: "closed" }], (r) => String(r.s))[0]).toEqual(
      { label: "Open", value: 2 },
    );
  });
});

describe("grading scale check", () => {
  const ok = [
    { grade: "A", min: "70", max: "100" },
    { grade: "B", min: "50", max: "69" },
    { grade: "C", min: "0", max: "49" },
  ];
  it("accepts a scale that covers 0 to 100 without gaps", () => {
    expect(scaleProblems(ok, 50)).toEqual([]);
  });
  it("finds a gap", () => {
    expect(
      scaleProblems(
        [
          { grade: "A", min: "70", max: "100" },
          { grade: "C", min: "0", max: "40" },
        ],
        50,
      ).join(" "),
    ).toMatch(/gap/);
  });
  it("finds an overlap and a missing top", () => {
    expect(
      scaleProblems(
        [
          { grade: "A", min: "60", max: "90" },
          { grade: "B", min: "0", max: "70" },
        ],
        50,
      ).length,
    ).toBeGreaterThan(0);
  });
  it("needs a start at zero", () => {
    expect(scaleProblems([{ grade: "A", min: "10", max: "100" }], 50)).toContain(
      "The lowest band must start at 0.",
    );
  });
});

import { keysOf, listIn, numberOf, plainFacts, split } from "./ui60";
import { previewTerms } from "./platform/PlatformCampus";

describe("reading responses", () => {
  it("turns a record into plain facts and skips empty values and nested objects", () => {
    const facts = plainFacts({
      fullName: "Amina",
      empty: "",
      nothing: null,
      nested: { a: 1 },
      tags: ["a", "b"],
      count: 3,
    });
    expect(facts).toHaveLength(3);
    expect(facts.find((f) => f.v === "a, b")).toBeTruthy();
    expect(facts.some((f) => f.k.toLowerCase().includes("nested"))).toBe(false);
  });
  it("lists keys from an object, an array of strings or an array of records", () => {
    expect(keysOf({ a: 1, b: 2 })).toEqual(["a", "b"]);
    expect(keysOf(["x", "y"])).toEqual(["x", "y"]);
    expect(keysOf([{ key: "k1" }, { key: "k2" }])).toEqual(["k1", "k2"]);
    expect(keysOf({ flags: [{ key: "f1" }] }, "key", "flags")).toEqual(["f1"]);
  });
  it("finds the first list in a response however it is named", () => {
    expect(listIn([{ id: 1 }])).toHaveLength(1);
    expect(listIn({ total: 2, rows: [{ id: 1 }, { id: 2 }] })).toHaveLength(2);
    expect(listIn(null)).toEqual([]);
  });
  it("reads the first number found under several names", () => {
    expect(numberOf({ failed: 4 }, "failures", "failed")).toBe(4);
    expect(numberOf({}, "a", "b")).toBe(0);
  });
  it("splits a list on a test", () => {
    const [even, odd] = split([1, 2, 3, 4, 5], (n) => n % 2 === 0);
    expect(even).toEqual([2, 4]);
    expect(odd).toEqual([1, 3, 5]);
  });
});

describe("term preview", () => {
  it("lays terms end to end with no gaps", () => {
    const t = previewTerms("2026-01-05", 12, 4);
    expect(t).toHaveLength(4);
    for (let i = 1; i < t.length; i++) {
      expect(t[i].start.getTime() - t[i - 1].end.getTime()).toBe(86400000);
    }
  });
  it("makes each term exactly the number of weeks asked for", () => {
    const [first] = previewTerms("2026-01-05", 8, 1);
    expect(Math.round((first.end.getTime() - first.start.getTime()) / 86400000) + 1).toBe(56);
  });
  it("numbers terms within an academic year and then starts a new year", () => {
    const t = previewTerms("2026-01-05", 17, 5);
    expect(t.map((x) => x.n)).toEqual([1, 2, 3, 1, 2]);
    expect(t[3].year).not.toBe(t[0].year);
  });
  it("returns nothing for an impossible start or length", () => {
    expect(previewTerms("not a date", 8)).toEqual([]);
    expect(previewTerms("2026-01-05", 0)).toEqual([]);
  });
});

describe("more grading scale checks", () => {
  it("accepts a scale with a single band from 0 to 100", () => {
    expect(scaleProblems([{ grade: "P", min: "0", max: "100" }], 50)).toEqual([]);
  });
  it("asks for a grade label on every band", () => {
    expect(scaleProblems([{ grade: "", min: "0", max: "100" }], 50).join(" ")).toMatch(
      /grade label/,
    );
  });
  it("rejects a band that starts above where it ends", () => {
    expect(scaleProblems([{ grade: "A", min: "80", max: "60" }], 50).join(" ")).toMatch(
      /starts above/,
    );
  });
  it("rejects a pass mark outside 0 to 100", () => {
    expect(scaleProblems([{ grade: "P", min: "0", max: "100" }], 120).join(" ")).toMatch(
      /pass mark/i,
    );
  });
  it("needs at least one band", () => {
    expect(scaleProblems([], 50)).toEqual(["Add at least one band."]);
  });
});
