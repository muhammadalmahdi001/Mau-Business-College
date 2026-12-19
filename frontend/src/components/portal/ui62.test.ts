// A62 — the number helpers, the result view and the shared tables of the batch 62 desks.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { countOf, nowLocal, numOf, real, ResultView, whole } from "./ui62";
import { GROUPS, PACKS, packOf, packPath } from "./testing/packs";
import { ROUTES, TOOL, routesOf } from "./testing/packRoutes";
import { KINDS, PERF } from "./perf62/perfRoutes";

describe("number helpers", () => {
  it("whole rounds and refuses empty or non-numbers", () => {
    expect(whole("12")).toBe(12);
    expect(whole("12.6")).toBe(13);
    expect(whole("")).toBeNull();
    expect(whole("  ")).toBeNull();
    expect(whole("abc")).toBeNull();
    expect(whole("-3")).toBe(-3);
  });
  it("real keeps decimals", () => {
    expect(real("0.25")).toBe(0.25);
    expect(real("")).toBeNull();
    expect(real("1e3")).toBe(1000);
    expect(real("x")).toBeNull();
  });
  it("nowLocal gives a datetime-local value", () => {
    expect(nowLocal()).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
  });
  it("countOf and numOf read nested answers", () => {
    expect(countOf({ rows: [1, 2, 3] }, "rows")).toBe(3);
    expect(countOf({}, "rows")).toBe(0);
    expect(numOf({ a: null, b: 7 }, "a", "b")).toBe(7);
    expect(numOf({}, "a")).toBe(0);
  });
});

describe("ResultView", () => {
  const html = (data: unknown) => renderToStaticMarkup(createElement(ResultView, { data }));
  it("shows nothing for null", () => expect(html(null)).toBe(""));
  it("says so when a list is empty", () => expect(html([])).toContain("Nothing came back"));
  it("lists plain strings", () => {
    const out = html(["alpha", "beta"]);
    expect(out).toContain("<li>alpha</li>");
    expect(out).toContain("<li>beta</li>");
  });
  it("shows a table for rows and a heading for each inner list", () => {
    const out = html({ total: 2, items: [{ name: "x", n: 1 }], steps: ["a"] });
    expect(out).toContain("<table");
    expect(out).toContain("Items");
    expect(out).toContain("Steps");
  });
});

describe("test pack catalogue", () => {
  it("has twenty-nine packs with unique codes and slugs", () => {
    expect(PACKS).toHaveLength(29);
    expect(new Set(PACKS.map((p) => p.code)).size).toBe(29);
    expect(new Set(PACKS.map((p) => p.slug)).size).toBe(29);
  });
  it("every pack belongs to a known group", () => {
    const ids = new Set(GROUPS.map((g) => g.id));
    for (const p of PACKS) expect(ids.has(p.group)).toBe(true);
    for (const g of GROUPS) expect(PACKS.some((p) => p.group === g.id)).toBe(true);
  });
  it("route table agrees with the catalogue", () => {
    for (const p of PACKS) {
      const r = routesOf(p.code);
      expect(r, p.code).toBeDefined();
      for (const v of Object.values(r)) expect(v.startsWith(packPath(p))).toBe(true);
    }
    expect(Object.keys(ROUTES)).toHaveLength(29);
    expect(packOf("TST027")?.tool).toBe("load");
    expect(packOf("NOPE")).toBeUndefined();
  });
  it("tools point at real pack routes", () => {
    for (const v of Object.values(TOOL)) expect(v).toMatch(/^\/registry-tst4[56]\//);
    for (const p of PACKS.filter((x) => x.tool && x.tool !== "acceptance"))
      expect(p.tool).toBeTruthy();
  });
});

describe("performance route table", () => {
  it("covers the five kinds of test", () => {
    expect(Object.keys(KINDS).sort()).toEqual(["endurance", "exam", "live", "load", "stress"]);
    for (const k of Object.values(KINDS)) {
      expect(k.plan).toMatch(/^\/registry-perf40\//);
      expect(k.script).toMatch(/^\/registry-perf40\//);
      expect(k.result).toMatch(/^\/registry-perf40\//);
    }
    expect(KINDS.exam.requirements).toBeDefined();
    expect(KINDS.load.requirements).toBeUndefined();
  });
  it("every other path is under perf40", () => {
    for (const v of Object.values(PERF)) expect(v).toMatch(/^\/registry-perf40\//);
  });
});
