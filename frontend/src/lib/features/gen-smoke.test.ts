// A49 — every designed page: each action builds a valid request from dummy values, every {placeholder} is satisfiable, no duplicate tab ids.
import { describe, expect, it } from "vitest";
import { FEATURE_INDEX } from "./index";
import { buildAct, type FAct, type FField } from "../feature-kit";

const sample = (f: FField): string | boolean =>
  f.kind === "bool"
    ? true
    : f.kind === "number"
      ? "1"
      : f.kind === "datetime"
        ? "2026-11-15T09:00"
        : f.kind === "json"
          ? f.hint?.includes("list")
            ? "[1]"
            : "{}"
          : f.kind === "select"
            ? (f.options?.[0] ?? "x")
            : "x";
function acts(
  spec: Awaited<ReturnType<(typeof FEATURE_INDEX)[number]["load"]>>["default"],
): FAct[] {
  const out: FAct[] = [];
  for (const t of spec.tabs)
    for (const p of t.panels) {
      if (p.t === "records") {
        out.push({ label: p.title, method: "GET", path: p.path, fields: p.query });
        if (p.open) out.push(p.open);
        if (p.create) out.push(p.create);
        p.rowActions?.forEach((a) => out.push(a));
      } else if (p.t === "form" || p.t === "run") out.push(p.act);
    }
  return out;
}
describe("designed pages", () => {
  for (const m of FEATURE_INDEX)
    it(`${m.slug} builds requests`, async () => {
      const spec = (await m.load()).default;
      const ids = new Set<string>();
      expect(spec.slug).toBe(m.slug);
      for (const t of spec.tabs) {
        expect(ids.has(t.id)).toBe(false);
        ids.add(t.id);
        expect(t.panels.length).toBeGreaterThan(0);
      }
      for (const a of acts(spec)) {
        const vals = Object.fromEntries((a.fields ?? []).map((f) => [f.name, sample(f)]));
        const row = Object.fromEntries(
          [...a.path.matchAll(/\{(\w+)\}/g)]
            .filter((m) => !(a.fields ?? []).some((f) => f.name === m[1]) || m[1] === "id")
            .map((m) => [m[1], "r1"]),
        ); // a clicked row supplies its own keys
        const { url, init } = buildAct(a, row, vals);
        expect(url.startsWith("/")).toBe(true);
        expect(url).not.toMatch(/[{}]/);
        if (init) expect(() => JSON.parse(String(init.body))).not.toThrow();
      }
    });
});
