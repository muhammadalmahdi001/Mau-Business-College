import { useMemo } from "react";
import { fmtNum } from "../lib/format";

const PALETTE = ["#7fb0e8", "#c6ccd8", "#62c3a0", "#e3b560", "#e8767f", "#a78bfa", "#4f86c6", "#f0abfc"];

function niceMax(v: number): number {
  if (v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}

export function Sparkline({
  values,
  width = 120,
  height = 32,
  color = "#7fb0e8",
}: {
  values: number[];
  width?: number;
  height?: number;
  color?: string;
}) {
  if (!values || values.length < 2) return <span className="muted">—</span>;
  const min = Math.min(...values),
    max = Math.max(...values),
    span = max - min || 1;
  const pts = values
    .map((v, i) => `${(i / (values.length - 1)) * (width - 4) + 2},${height - 3 - ((v - min) / span) * (height - 6)}`)
    .join(" ");
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label="trend">
      <polyline
        points={pts}
        fill="none"
        stroke={color}
        strokeWidth="1.8"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <circle cx={pts.split(" ").pop()!.split(",")[0]} cy={pts.split(" ").pop()!.split(",")[1]} r="2.6" fill={color} />
    </svg>
  );
}

export interface Series {
  name: string;
  values: (number | null)[];
  color?: string;
  dashed?: boolean;
}
export function LineChart({
  labels,
  series,
  height = 240,
  yLabel,
  band,
}: {
  labels: string[];
  series: Series[];
  height?: number;
  yLabel?: string;
  band?: { lower: (number | null)[]; upper: (number | null)[] };
}) {
  const W = 760,
    H = height,
    pl = 52,
    pr = 16,
    pt = 14,
    pb = 34;
  const all = series
    .flatMap((s) => s.values)
    .concat(band ? [...band.lower, ...band.upper] : [])
    .filter((v): v is number => typeof v === "number");
  if (!all.length || labels.length < 2) return <div className="muted small">Not enough points to draw a chart.</div>;
  const lo = Math.min(0, ...all),
    hi = niceMax(Math.max(...all)),
    span = hi - lo || 1;
  const x = (i: number) => pl + (i / (labels.length - 1)) * (W - pl - pr);
  const y = (v: number) => pt + (1 - (v - lo) / span) * (H - pt - pb);
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => lo + t * span);
  const every = Math.ceil(labels.length / 8);
  const path = (vals: (number | null)[]) =>
    vals
      .map((v, i) =>
        v === null ? "" : `${i === 0 || vals[i - 1] === null ? "M" : "L"}${x(i).toFixed(1)},${y(v).toFixed(1)}`,
      )
      .join(" ");
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      style={{ width: "100%", height: "auto" }}
      role="img"
      aria-label={yLabel || "line chart"}
    >
      {ticks.map((t, i) => (
        <g key={i}>
          <line x1={pl} x2={W - pr} y1={y(t)} y2={y(t)} stroke="rgba(124,160,215,.12)" />
          <text x={pl - 8} y={y(t) + 4} textAnchor="end" fontSize="10.5" fill="#75839c">
            {fmtNum(t, 1)}
          </text>
        </g>
      ))}
      {labels.map(
        (l, i) =>
          i % every === 0 && (
            <text key={i} x={x(i)} y={H - 12} textAnchor="middle" fontSize="10.5" fill="#75839c">
              {l.length > 10 ? l.slice(0, 10) : l}
            </text>
          ),
      )}
      {band &&
        (() => {
          const up = band.upper.map((v, i) => (v === null ? null : `${x(i)},${y(v)}`)).filter(Boolean);
          const lw = band.lower
            .map((v, i) => (v === null ? null : `${x(i)},${y(v)}`))
            .filter(Boolean)
            .reverse();
          return <polygon points={[...up, ...lw].join(" ")} fill="rgba(127,176,232,.16)" />;
        })()}
      {series.map((s, si) => (
        <path
          key={si}
          d={path(s.values)}
          fill="none"
          stroke={s.color || PALETTE[si % PALETTE.length]}
          strokeWidth="2"
          strokeDasharray={s.dashed ? "6 4" : undefined}
          strokeLinejoin="round"
        />
      ))}
      {yLabel && (
        <text x={12} y={H / 2} transform={`rotate(-90 12 ${H / 2})`} textAnchor="middle" fontSize="10.5" fill="#75839c">
          {yLabel}
        </text>
      )}
      {series.length > 1 &&
        series.map((s, si) => (
          <g key={si} transform={`translate(${pl + si * 130},4)`}>
            <rect width="10" height="3" y="3" fill={s.color || PALETTE[si % PALETTE.length]} rx="1" />
            <text x="15" y="8" fontSize="10.5" fill="#aab7cd">
              {s.name}
            </text>
          </g>
        ))}
    </svg>
  );
}

export function BarChart({
  labels,
  values,
  height = 220,
  color = "#4f86c6",
  format,
  horizontal,
}: {
  labels: string[];
  values: number[];
  height?: number;
  color?: string;
  format?: (n: number) => string;
  horizontal?: boolean;
}) {
  const f = format || ((n: number) => fmtNum(n, 1));
  if (!values.length) return null;
  const hi = niceMax(Math.max(...values, 0)) || 1;
  if (horizontal) {
    return (
      <div className="barlist">
        {labels.map((l, i) => (
          <div className="b" key={i}>
            <span className="name" title={l}>
              {l}
            </span>
            <div className="progress">
              <i style={{ width: `${Math.max(0, (values[i] / hi) * 100)}%`, background: color }} />
            </div>
            <span className="val">{f(values[i])}</span>
          </div>
        ))}
      </div>
    );
  }
  const W = 760,
    H = height,
    pl = 48,
    pr = 12,
    pt = 12,
    pb = 40,
    bw = (W - pl - pr) / values.length;
  const y = (v: number) => pt + (1 - v / hi) * (H - pt - pb);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "auto" }} role="img" aria-label="bar chart">
      {[0, 0.25, 0.5, 0.75, 1].map((t, i) => (
        <g key={i}>
          <line x1={pl} x2={W - pr} y1={y(t * hi)} y2={y(t * hi)} stroke="rgba(124,160,215,.12)" />
          <text x={pl - 8} y={y(t * hi) + 4} textAnchor="end" fontSize="10.5" fill="#75839c">
            {f(t * hi)}
          </text>
        </g>
      ))}
      {values.map((v, i) => (
        <g key={i}>
          <rect
            x={pl + i * bw + bw * 0.16}
            y={y(v)}
            width={bw * 0.68}
            height={Math.max(1, H - pb - y(v))}
            rx="4"
            fill={color}
          >
            <title>{`${labels[i]}: ${f(v)}`}</title>
          </rect>
          <text x={pl + i * bw + bw / 2} y={H - 20} textAnchor="middle" fontSize="10.5" fill="#75839c">
            {labels[i].length > 12 ? labels[i].slice(0, 11) + "…" : labels[i]}
          </text>
        </g>
      ))}
    </svg>
  );
}

export function Histogram({ edges, counts, height = 200 }: { edges: number[]; counts: number[]; height?: number }) {
  const labels = counts.map((_, i) => fmtNum(edges[i], 1));
  return <BarChart labels={labels} values={counts} height={height} format={(n) => String(Math.round(n))} />;
}

/** Heat table for correlation / cross-tab matrices. */
export function Heatmap({
  rows,
  cols,
  matrix,
  diverging = true,
  digits = 2,
}: {
  rows: string[];
  cols: string[];
  matrix: (number | null)[][];
  diverging?: boolean;
  digits?: number;
}) {
  const max = useMemo(
    () =>
      Math.max(
        1e-9,
        ...matrix
          .flat()
          .filter((v): v is number => typeof v === "number")
          .map(Math.abs),
      ),
    [matrix],
  );
  const color = (v: number | null) => {
    if (v === null || Number.isNaN(v)) return "transparent";
    const a = Math.min(1, Math.abs(v) / max) * 0.75;
    return diverging && v < 0 ? `rgba(232,118,127,${a})` : `rgba(79,134,198,${a})`;
  };
  return (
    <div className="table-wrap">
      <table className="table compact">
        <thead>
          <tr>
            <th />
            {cols.map((c) => (
              <th key={c} className="num">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r}>
              <td style={{ fontWeight: 600 }}>{r}</td>
              {matrix[i].map((v, j) => (
                <td key={j} className="num" style={{ background: color(v) }}>
                  {v === null ? "—" : fmtNum(v, digits)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Simple horizontal range gauge (e.g. confidence interval). */
export function RangeBar({
  low,
  high,
  point,
  min,
  max,
}: {
  low: number;
  high: number;
  point?: number;
  min: number;
  max: number;
}) {
  const span = max - min || 1;
  const pct = (v: number) => `${Math.max(0, Math.min(100, ((v - min) / span) * 100))}%`;
  return (
    <div style={{ position: "relative", height: 18 }}>
      <div style={{ position: "absolute", left: 0, right: 0, top: 8, height: 2, background: "var(--line-2)" }} />
      <div
        style={{
          position: "absolute",
          left: pct(low),
          width: `calc(${pct(high)} - ${pct(low)})`,
          top: 5,
          height: 8,
          borderRadius: 4,
          background: "var(--grad-accent)",
        }}
      />
      {point !== undefined && (
        <div
          style={{
            position: "absolute",
            left: pct(point),
            top: 2,
            width: 3,
            height: 14,
            background: "var(--silver-100)",
            borderRadius: 2,
          }}
        />
      )}
    </div>
  );
}

export function Donut({
  value,
  max = 100,
  label,
  size = 96,
  kind = "",
}: {
  value: number;
  max?: number;
  label?: string;
  size?: number;
  kind?: "ok" | "warn" | "bad" | "";
}) {
  const r = size / 2 - 8,
    c = 2 * Math.PI * r,
    p = Math.max(0, Math.min(1, max ? value / max : 0));
  const col = kind === "ok" ? "#62c3a0" : kind === "warn" ? "#e3b560" : kind === "bad" ? "#e8767f" : "#7fb0e8";
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(124,160,215,.14)" strokeWidth="8" />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke={col}
        strokeWidth="8"
        strokeLinecap="round"
        strokeDasharray={`${c * p} ${c}`}
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
      />
      <text
        x="50%"
        y="50%"
        textAnchor="middle"
        dominantBaseline="central"
        fontSize={size / 4.2}
        fill="#e9eff9"
        fontFamily="var(--font-display)"
      >
        {label ?? `${Math.round(p * 100)}%`}
      </text>
    </svg>
  );
}
