import { useState } from "react";
import { useLabels, useDesign } from "./provider";
import { formatNumber } from "./format";
import { useStableId } from "./hooks";
import { cx } from "./cx";

/* Small SVG charts in the brand palette. Each has direct labels and a table alternative; none depends on colour alone. */
const SERIES = [
  "var(--brand-text)",
  "var(--accent-400)",
  "var(--info)",
  "var(--tint-4-ink)",
  "var(--ink-2)",
];
const color = (i: number) => SERIES[i % SERIES.length];

function TableAlt({
  caption,
  head,
  rows,
}: {
  caption: string;
  head: string[];
  rows: Array<Array<string | number>>;
}) {
  const [on, setOn] = useState(false);
  const labels = useLabels();
  return (
    <div className="poe-chart__alt">
      <button type="button" className="poe-link" aria-pressed={on} onClick={() => setOn((v) => !v)}>
        {labels.tableAlternative}
      </button>
      {on ? (
        <div className="poe-table-wrap">
          <table className="poe-table poe-table--plain">
            <caption className="poe-sr-only">{caption}</caption>
            <thead>
              <tr>
                {head.map((h) => (
                  <th scope="col" key={h}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i}>
                  {r.map((c, j) => (
                    <td key={j} data-label={head[j]} className="poe-tnum">
                      {c}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}

export interface BarDatum {
  label: string;
  value: number;
}
export function BarChart({
  data,
  title,
  unit = "",
  max,
  className,
}: {
  data: BarDatum[];
  title: string;
  unit?: string;
  max?: number;
  className?: string;
}) {
  const { locale } = useDesign();
  const labels = useLabels();
  const top = max ?? Math.max(1, ...data.map((d) => d.value));
  return (
    <figure className={cx("poe-chart", className)} aria-label={title}>
      <figcaption className="poe-chart__title">{title}</figcaption>
      <ul className="poe-bars" role="list">
        {data.map((d) => (
          <li key={d.label} className="poe-bars__row">
            <span className="poe-bars__label">{d.label}</span>
            <span className="poe-bars__track">
              <span
                className="poe-bars__fill"
                style={{ width: `${Math.max(2, (d.value / top) * 100)}%` }}
              />
            </span>
            <span className="poe-bars__value poe-tnum">
              {formatNumber(d.value, locale)}
              {unit}
            </span>
          </li>
        ))}
      </ul>
      <TableAlt
        caption={title}
        head={[labels.criterion, title]}
        rows={data.map((d) => [d.label, `${formatNumber(d.value, locale)}${unit}`])}
      />
    </figure>
  );
}

export interface StackPart {
  label: string;
  value: number;
  tone?: "success" | "warning" | "danger" | "info" | "neutral";
}
export function StackedBar({
  parts,
  title,
  className,
}: {
  parts: StackPart[];
  title: string;
  className?: string;
}) {
  const { locale } = useDesign();
  const labels = useLabels();
  const total = parts.reduce((n, p) => n + p.value, 0) || 1;
  return (
    <figure className={cx("poe-chart", className)} aria-label={title}>
      <figcaption className="poe-chart__title">{title}</figcaption>
      <div
        className="poe-stack"
        role="img"
        aria-label={parts.map((p) => `${p.label}: ${p.value}`).join(", ")}
      >
        {parts
          .filter((p) => p.value > 0)
          .map((p) => (
            <span
              key={p.label}
              className={cx("poe-stack__part", `is-${p.tone ?? "neutral"}`)}
              style={{ flexGrow: p.value }}
            />
          ))}
      </div>
      <ul className="poe-chart__legend" role="list">
        {parts.map((p) => (
          <li key={p.label}>
            <span
              className={cx("poe-chart__swatch", `is-${p.tone ?? "neutral"}`)}
              aria-hidden="true"
            />
            <span>{p.label}</span>
            <strong className="poe-tnum">{formatNumber(p.value, locale)}</strong>
          </li>
        ))}
      </ul>
      <TableAlt
        caption={title}
        head={[labels.status, title]}
        rows={parts.map((p) => [p.label, p.value])}
      />
    </figure>
  );
}

export interface LinePoint {
  x: string;
  actual: number;
  expected?: number;
}
/** Actual progress (solid) against the plan (dashed), with the last value labelled directly. */
export function LineChart({
  points,
  title,
  className,
  unit = "%",
}: {
  points: LinePoint[];
  title: string;
  className?: string;
  unit?: string;
}) {
  const { locale } = useDesign();
  const labels = useLabels();
  const id = useStableId("lc");
  const W = 560,
    H = 220,
    P = { l: 36, r: 16, t: 16, b: 28 };
  const n = Math.max(1, points.length - 1);
  const X = (i: number) => P.l + (i / n) * (W - P.l - P.r);
  const Y = (v: number) => P.t + (1 - Math.min(100, Math.max(0, v)) / 100) * (H - P.t - P.b);
  const path = (get: (p: LinePoint) => number | undefined) =>
    points
      .map((p, i) => {
        const v = get(p);
        return v == null
          ? null
          : `${i === 0 || get(points[i - 1]) == null ? "M" : "L"}${X(i).toFixed(1)} ${Y(v).toFixed(1)}`;
      })
      .filter(Boolean)
      .join(" ");
  const last = points[points.length - 1];
  return (
    <figure className={cx("poe-chart", className)} aria-label={title}>
      <figcaption className="poe-chart__title">{title}</figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-labelledby={`${id}-t`} className="poe-line">
        <title id={`${id}-t`}>{title}</title>
        {[0, 25, 50, 75, 100].map((g) => (
          <g key={g}>
            <line x1={P.l} x2={W - P.r} y1={Y(g)} y2={Y(g)} className="poe-line__grid" />
            <text x={P.l - 8} y={Y(g) + 4} textAnchor="end" className="poe-line__tick">
              {g}
            </text>
          </g>
        ))}
        {points.map((p, i) =>
          i % Math.ceil(points.length / 6) === 0 ? (
            <text key={p.x} x={X(i)} y={H - 8} textAnchor="middle" className="poe-line__tick">
              {p.x}
            </text>
          ) : null,
        )}
        {points.some((p) => p.expected != null) ? (
          <path d={path((p) => p.expected)} className="poe-line__plan" />
        ) : null}
        <path d={path((p) => p.actual)} className="poe-line__actual" />
        {last ? (
          <g>
            <circle cx={X(points.length - 1)} cy={Y(last.actual)} r={5} className="poe-line__dot" />
            <text
              x={X(points.length - 1) - 8}
              y={Y(last.actual) - 10}
              textAnchor="end"
              className="poe-line__label"
            >
              {formatNumber(last.actual, locale)}
              {unit}
            </text>
          </g>
        ) : null}
      </svg>
      <ul className="poe-chart__legend" role="list">
        <li>
          <span className="poe-chart__swatch is-line" aria-hidden="true" />
          <span>{labels.status}</span>
        </li>
        {points.some((p) => p.expected != null) ? (
          <li>
            <span className="poe-chart__swatch is-dash" aria-hidden="true" />
            <span>{labels.criterion}</span>
          </li>
        ) : null}
      </ul>
      <TableAlt
        caption={title}
        head={["", title, ...(points.some((p) => p.expected != null) ? ["Plan"] : [])]}
        rows={points.map((p) => [
          p.x,
          `${p.actual}${unit}`,
          ...(p.expected != null ? [`${p.expected}${unit}`] : []),
        ])}
      />
    </figure>
  );
}

export function Donut({
  value,
  total,
  label,
  title,
  size = 132,
}: {
  value: number;
  total: number;
  label: string;
  title: string;
  size?: number;
}) {
  const { locale } = useDesign();
  const r = size / 2 - 10;
  const c = 2 * Math.PI * r;
  const f = total ? value / total : 0;
  return (
    <figure className="poe-chart poe-donut" aria-label={title}>
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        role="img"
        aria-label={`${title}: ${value} / ${total}`}
      >
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--track)"
          strokeWidth={14}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--brand-text)"
          strokeWidth={14}
          strokeLinecap="round"
          strokeDasharray={`${c * f} ${c}`}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
        <text
          x="50%"
          y="50%"
          textAnchor="middle"
          dominantBaseline="central"
          className="poe-donut__num"
        >
          {formatNumber(value, locale)}
        </text>
      </svg>
      <figcaption className="poe-donut__cap">
        <strong>{title}</strong>
        <span>{label}</span>
      </figcaption>
    </figure>
  );
}

export function Heatmap({
  rows,
  columns,
  values,
  title,
  className,
}: {
  rows: string[];
  columns: string[];
  values: number[][];
  title: string;
  className?: string;
}) {
  const labels = useLabels();
  const hi = Math.max(1, ...values.flat());
  return (
    <figure className={cx("poe-chart", className)} aria-label={title}>
      <figcaption className="poe-chart__title">{title}</figcaption>
      <div
        className="poe-heat"
        style={{ gridTemplateColumns: `minmax(6rem, auto) repeat(${columns.length}, 1fr)` }}
        role="table"
        aria-label={title}
      >
        <div role="row" className="poe-heat__row">
          {[
            <span key="_" role="columnheader" />,
            ...columns.map((c) => (
              <span key={c} role="columnheader" className="poe-heat__head">
                {c}
              </span>
            )),
          ]}
        </div>
        {rows.map((r, i) => (
          <div role="row" key={r} className="poe-heat__row">
            <span role="rowheader" className="poe-heat__head">
              {r}
            </span>
            {columns.map((c, j) => (
              <span
                role="cell"
                key={c}
                className="poe-heat__cell poe-tnum"
                style={{
                  background: `color-mix(in srgb, var(--btn-bg) ${Math.round(((values[i]?.[j] ?? 0) / hi) * 85)}%, var(--track))`,
                  color: (values[i]?.[j] ?? 0) / hi > 0.5 ? "var(--btn-ink)" : "var(--ink)",
                }}
              >
                {values[i]?.[j] ?? 0}
              </span>
            ))}
          </div>
        ))}
      </div>
      <TableAlt
        caption={title}
        head={["", ...columns]}
        rows={rows.map((r, i) => [r, ...columns.map((_, j) => values[i]?.[j] ?? 0)])}
      />
    </figure>
  );
}
