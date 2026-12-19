// A42 ACC028 — accessible tables and data visualisations. Source audit for tables without header cells and charts without a text alternative, plus a generator that turns chart data into a plain-language description and a data table so every chart has an equivalent for a screen reader.
import {
  sourceAudit,
  sourceFile,
  sourceAvailable,
  mustViewA11y,
  fail,
  type Actor,
  type SourceOpts,
} from "./a42-kit.js";
export type Series = { name: string; points: { label: string; value: number }[] };
export function describeSeries(series: Series[], unit = "") {
  if (!series.length || series.length > 6) return fail(400, "Give 1 to 6 series.");
  const u = unit ? ` ${unit}` : "";
  const parts = series.map((s) => {
    if (!s.points.length) return `${s.name}: no data.`;
    const v = s.points.map((p) => p.value);
    const hi = s.points[v.indexOf(Math.max(...v))],
      lo = s.points[v.indexOf(Math.min(...v))];
    const first = s.points[0],
      last = s.points[s.points.length - 1];
    const trend =
      last.value > first.value ? "rose" : last.value < first.value ? "fell" : "stayed level";
    return `${s.name}: ${s.points.length} points. It ${trend} from ${first.value}${u} at ${first.label} to ${last.value}${u} at ${last.label}. Highest ${hi.value}${u} at ${hi.label}; lowest ${lo.value}${u} at ${lo.label}.`;
  });
  const labels = [...new Set(series.flatMap((s) => s.points.map((p) => p.label)))];
  return {
    summary: parts.join(" "),
    table: {
      columns: ["Label", ...series.map((s) => s.name)],
      rows: labels.map((l) => [
        l,
        ...series.map((s) => s.points.find((p) => p.label === l)?.value ?? ""),
      ]),
    },
  };
}
export function audit(actor: Actor, o: SourceOpts = {}) {
  mustViewA11y(actor);
  const a = sourceAudit("tables", o);
  const prim = sourceAvailable() ? (sourceFile("components/portal/Primitives.tsx") ?? "") : "";
  return {
    ...a,
    sharedTable: sourceAvailable()
      ? {
          usesHeaderCells: /<th\b/.test(prim),
          usesScope: /scope=["']col["']/.test(prim),
          hasCaption: /<caption/.test(prim),
        }
      : null,
  };
}
