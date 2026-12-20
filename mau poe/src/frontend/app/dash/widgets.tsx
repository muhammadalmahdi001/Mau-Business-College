import { useMemo, useState } from "react";
import {
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  Icon,
  Skeleton,
  formatNumber,
  useDesign,
  useLabels,
  useStableId,
  type IconName,
} from "../design";
import { cx } from "../design/cx";
import type { ApiError } from "../api";
import { LoadError } from "../ui";
import "./dash.css";

/* ------------------------------------------------------------------------------------------------
 * Dashboard widgets (batch F4). Small, self-contained SVG/HTML pieces used by every role's dashboard.
 * Rules every widget follows:
 *  - colour comes from design tokens only, so light and dark both work;
 *  - nothing depends on colour alone (direct labels, icons, patterns);
 *  - every chart has a screen-reader summary and a "show as table" alternative;
 *  - widgets draw what they are given; they never compute a business number.
 * ---------------------------------------------------------------------------------------------- */

export type Tone = "neutral" | "success" | "warning" | "danger" | "info" | "brand";

/* ------------------------------------------------------------------ table alternative */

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
  const id = useStableId("dta");
  return (
    <div className="poe-dwa__alt">
      <button
        type="button"
        className="poe-link"
        aria-pressed={on}
        aria-controls={on ? id : undefined}
        onClick={() => setOn((v) => !v)}
      >
        {labels.tableAlternative}
      </button>
      {on ? (
        <div id={id} className="poe-table-wrap">
          <table className="poe-table poe-table--plain">
            <caption className="poe-sr-only">{caption}</caption>
            <thead>
              <tr>
                {head.map((h, i) => (
                  <th scope="col" key={`${h}-${i}`}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i}>
                  {r.map((cell, j) =>
                    j === 0 ? (
                      <th scope="row" key={j}>
                        {cell}
                      </th>
                    ) : (
                      <td key={j} className="poe-tnum">
                        {cell}
                      </td>
                    ),
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ widget frame */

export interface WidgetProps {
  title: string;
  kicker?: string;
  /** Right-hand slot: a link, a segmented control, a chip. */
  action?: any;
  /** Loading skeleton while the model is `null`. */
  loading?: boolean;
  error?: ApiError | null;
  onRetry?: () => void;
  /** Set when there is nothing to draw; shows an empty state instead of the children. */
  empty?: { title: string; description?: string; action?: any; illustration?: any } | null;
  span?: 1 | 2 | 3 | 4;
  className?: string;
  children?: any;
  id?: string;
  footer?: any;
}

/** The frame every dashboard card uses, so loading, error and empty look the same everywhere. */
export function Widget({
  title,
  kicker,
  action,
  loading,
  error,
  onRetry,
  empty,
  span = 1,
  className,
  children,
  id,
  footer,
}: WidgetProps) {
  const body = error ? (
    <LoadError error={error} onRetry={onRetry ?? (() => {})} />
  ) : loading ? (
    <Skeleton variant="block" height={120} />
  ) : empty ? (
    <EmptyState
      compact
      illustration={empty.illustration ?? "success"}
      title={empty.title}
      description={empty.description}
      action={empty.action}
      level={3}
    />
  ) : (
    children
  );
  return (
    <Card
      className={cx("poe-dw", `poe-dw--span-${span}`, className)}
      aria-labelledby={id ? `${id}-h` : undefined}
    >
      <CardHeader title={title} kicker={kicker} action={action} id={id ? `${id}-h` : undefined} />
      <CardBody>{body}</CardBody>
      {footer ? <div className="poe-dw__footer">{footer}</div> : null}
    </Card>
  );
}

/** Responsive 4-column grid. Children choose a span with `Widget span={2}`. */
export function DashGrid({ children, className }: { children?: any; className?: string }) {
  return <div className={cx("poe-dgrid", className)}>{children}</div>;
}

/** A band of metric tiles across the top of a dashboard. */
export function TileRow({ children, className }: { children?: any; className?: string }) {
  return <div className={cx("poe-tiles", className)}>{children}</div>;
}

/* ------------------------------------------------------------------ delta + sparkline + metric tile */

export interface DeltaProps {
  change: number;
  /** Says whether an increase is good, so colour and icon match the meaning. */
  goodWhen?: "up" | "down";
  suffix?: string;
  /** Spoken text, for example "up 3 compared with last week". */
  label: string;
}
export function DeltaBadge({ change, goodWhen = "up", suffix = "", label }: DeltaProps) {
  const { locale } = useDesign();
  if (change === 0) {
    return (
      <span className="poe-delta is-flat" role="img" aria-label={label}>
        <Icon name="minus" size={14} />
        <span aria-hidden="true">0{suffix}</span>
      </span>
    );
  }
  const up = change > 0;
  const good = (goodWhen === "up") === up;
  return (
    <span className={cx("poe-delta", good ? "is-good" : "is-bad")} role="img" aria-label={label}>
      <Icon name={up ? "chevron-up" : "chevron-down"} size={14} />
      <span aria-hidden="true">
        {up ? "+" : "−"}
        {formatNumber(Math.abs(change), locale)}
        {suffix}
      </span>
    </span>
  );
}

export interface SparkPoint {
  x: string;
  y: number;
}
export interface SparklineProps {
  points: SparkPoint[];
  title: string;
  width?: number;
  height?: number;
  tone?: Tone;
  /** Draw a filled area under the line. */
  area?: boolean;
  /** Hide the table alternative (used inside tiles, where the tile already states the number). */
  bare?: boolean;
}
export function Sparkline({
  points,
  title,
  width = 160,
  height = 44,
  tone = "brand",
  area = true,
  bare = true,
}: SparklineProps) {
  const { locale } = useDesign();
  const hi = Math.max(1, ...points.map((p) => p.y));
  const lo = Math.min(0, ...points.map((p) => p.y));
  const n = Math.max(1, points.length - 1);
  const pad = 3;
  const X = (i: number) => pad + (i / n) * (width - pad * 2);
  const Y = (v: number) => pad + (1 - (v - lo) / (hi - lo || 1)) * (height - pad * 2);
  const line = points
    .map((p, i) => `${i ? "L" : "M"}${X(i).toFixed(1)} ${Y(p.y).toFixed(1)}`)
    .join(" ");
  const areaPath = points.length
    ? `${line} L${X(points.length - 1).toFixed(1)} ${height - pad} L${X(0).toFixed(1)} ${height - pad} Z`
    : "";
  const last = points[points.length - 1];
  return (
    <figure className={cx("poe-spark", `is-${tone}`)} aria-label={title}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        width={width}
        height={height}
        role="img"
        aria-label={`${title}: ${points.map((p) => `${p.x} ${p.y}`).join(", ")}`}
      >
        {area && points.length > 1 ? <path d={areaPath} className="poe-spark__area" /> : null}
        <path d={line} className="poe-spark__line" />
        {last ? (
          <circle cx={X(points.length - 1)} cy={Y(last.y)} r={3} className="poe-spark__dot" />
        ) : null}
      </svg>
      {bare ? null : (
        <TableAlt
          caption={title}
          head={["", title]}
          rows={points.map((p) => [p.x, formatNumber(p.y, locale)])}
        />
      )}
    </figure>
  );
}

export interface MetricTileProps {
  label: string;
  value: any;
  caption?: string;
  icon?: IconName;
  tone?: Tone;
  href?: string;
  onClick?: (e: any) => void;
  delta?: DeltaProps;
  spark?: { points: SparkPoint[]; title: string };
  /** 0-100: draws a thin meter under the number. */
  meter?: number;
}
/** One number that matters: the label, the number, how it moved, and a small trend. */
export function MetricTile({
  label,
  value,
  caption,
  icon,
  tone = "neutral",
  href,
  onClick,
  delta: d,
  spark,
  meter,
}: MetricTileProps) {
  const interactive = !!(href || onClick);
  return (
    <Card
      variant={interactive ? "interactive" : "plain"}
      href={href}
      onClick={onClick}
      className={cx("poe-tile", `poe-tile--${tone}`)}
    >
      <span className="poe-tile__top">
        <span className="poe-tile__label">{label}</span>
        {icon ? (
          <span className="poe-tile__icon">
            <Icon name={icon} size={18} />
          </span>
        ) : null}
      </span>
      <span className="poe-tile__mid">
        <span className="poe-tile__value poe-display poe-tnum">{value}</span>
        {d ? <DeltaBadge {...d} /> : null}
      </span>
      {meter !== undefined ? (
        <span className="poe-tile__meter" role="presentation">
          <span style={{ width: `${Math.max(0, Math.min(100, meter))}%` }} />
        </span>
      ) : null}
      <span className="poe-tile__foot">
        {caption ? <span className="poe-tile__caption">{caption}</span> : <span />}
        {spark ? (
          <Sparkline
            points={spark.points}
            title={spark.title}
            width={96}
            height={28}
            tone={tone === "neutral" ? "brand" : tone}
          />
        ) : null}
      </span>
    </Card>
  );
}

/* ------------------------------------------------------------------ radar */

export interface RadarAxis {
  label: string;
  /** 0-100. */
  value: number;
  /** Optional goal drawn as a second outline. */
  target?: number;
}
export function RadarChart({
  axes,
  title,
  size = 280,
  valueLabel,
  targetLabel,
}: {
  axes: RadarAxis[];
  title: string;
  size?: number;
  valueLabel: string;
  targetLabel?: string;
}) {
  const { locale } = useDesign();
  const id = useStableId("radar");
  const cx0 = size / 2;
  const cy0 = size / 2;
  const R = size / 2 - 44;
  const n = axes.length;
  const angle = (i: number) => (Math.PI * 2 * i) / Math.max(1, n) - Math.PI / 2;
  const pt = (i: number, v: number) => {
    const r = (Math.max(0, Math.min(100, v)) / 100) * R;
    return [cx0 + r * Math.cos(angle(i)), cy0 + r * Math.sin(angle(i))] as const;
  };
  const poly = (vals: number[]) =>
    vals
      .map((v, i) =>
        pt(i, v)
          .map((q) => q.toFixed(1))
          .join(","),
      )
      .join(" ");
  const hasTarget = axes.some((a) => a.target !== undefined);
  if (n < 3) return <p className="poe-muted">{title}</p>;
  return (
    <figure className="poe-chart poe-radar" aria-label={title}>
      <svg
        viewBox={`0 0 ${size} ${size}`}
        role="img"
        aria-labelledby={`${id}-t`}
        className="poe-radar__svg"
      >
        <title id={`${id}-t`}>{title}</title>
        {[25, 50, 75, 100].map((ring) => (
          <polygon key={ring} points={poly(axes.map(() => ring))} className="poe-radar__ring" />
        ))}
        {axes.map((a, i) => {
          const [x, y] = pt(i, 100);
          const [lx, ly] = pt(i, 122);
          const anchor = Math.abs(lx - cx0) < 6 ? "middle" : lx > cx0 ? "start" : "end";
          return (
            <g key={a.label}>
              <line x1={cx0} y1={cy0} x2={x} y2={y} className="poe-radar__spoke" />
              <text
                x={lx}
                y={ly}
                textAnchor={anchor}
                dominantBaseline="middle"
                className="poe-radar__label"
              >
                {a.label.length > 14 ? `${a.label.slice(0, 13)}…` : a.label}
              </text>
            </g>
          );
        })}
        {hasTarget ? (
          <polygon points={poly(axes.map((a) => a.target ?? 0))} className="poe-radar__target" />
        ) : null}
        <polygon points={poly(axes.map((a) => a.value))} className="poe-radar__value" />
        {axes.map((a, i) => {
          const [x, y] = pt(i, a.value);
          return <circle key={a.label} cx={x} cy={y} r={3.5} className="poe-radar__dot" />;
        })}
      </svg>
      <ul className="poe-chart__legend" role="list">
        <li>
          <span className="poe-chart__swatch is-line" aria-hidden="true" />
          <span>{valueLabel}</span>
        </li>
        {hasTarget && targetLabel ? (
          <li>
            <span className="poe-chart__swatch is-dash" aria-hidden="true" />
            <span>{targetLabel}</span>
          </li>
        ) : null}
      </ul>
      <TableAlt
        caption={title}
        head={["", valueLabel, ...(hasTarget && targetLabel ? [targetLabel] : [])]}
        rows={axes.map((a) => [
          a.label,
          `${formatNumber(a.value, locale)}%`,
          ...(hasTarget ? [`${formatNumber(a.target ?? 0, locale)}%`] : []),
        ])}
      />
    </figure>
  );
}

/* ------------------------------------------------------------------ activity grid (weeks x weekdays) */

export interface ActivityGridProps {
  /** YYYY-MM-DD -> count. Missing days count as 0. */
  days: Record<string, number>;
  /** The last day shown (usually today). */
  end: string;
  weeks?: number;
  title: string;
  /** Spoken text for one cell, for example "3 pieces of evidence on 4 Nov". */
  cellLabel: (day: string, count: number) => string;
  weekdayLabels: string[];
  lessLabel: string;
  moreLabel: string;
}
const DAY_MS = 86_400_000;
export function ActivityGrid({
  days,
  end,
  weeks = 14,
  title,
  cellLabel,
  weekdayLabels,
  lessLabel,
  moreLabel,
}: ActivityGridProps) {
  const { locale } = useDesign();
  const cells = useMemo(() => {
    const endMs = Date.parse(end);
    const dow = (new Date(endMs).getUTCDay() + 6) % 7;
    const startMs = endMs - (dow + (weeks - 1) * 7) * DAY_MS;
    const cols: Array<Array<{ day: string; count: number; future: boolean }>> = [];
    for (let w = 0; w < weeks; w++) {
      const col: Array<{ day: string; count: number; future: boolean }> = [];
      for (let d = 0; d < 7; d++) {
        const ms = startMs + (w * 7 + d) * DAY_MS;
        const day = new Date(ms).toISOString().slice(0, 10);
        col.push({ day, count: days[day] ?? 0, future: ms > endMs });
      }
      cols.push(col);
    }
    return cols;
  }, [days, end, weeks]);
  const hi = Math.max(1, ...Object.values(days));
  const level = (n: number) => (n === 0 ? 0 : Math.min(4, Math.ceil((n / hi) * 4)));
  const total = Object.values(days).reduce((a, b) => a + b, 0);
  return (
    <figure className="poe-chart poe-agrid" aria-label={title}>
      <div className="poe-agrid__wrap">
        <div className="poe-agrid__days" aria-hidden="true">
          {weekdayLabels.map((d, i) => (
            <span key={d} style={{ visibility: i % 2 === 0 ? "visible" : "hidden" }}>
              {d}
            </span>
          ))}
        </div>
        <div
          className="poe-agrid__cols"
          role="img"
          aria-label={`${title}: ${formatNumber(total, locale)}`}
        >
          {cells.map((col, i) => (
            <div key={i} className="poe-agrid__col">
              {col.map((c) => (
                <span
                  key={c.day}
                  className={cx("poe-agrid__cell", `lv-${level(c.count)}`, c.future && "is-future")}
                  title={c.future ? undefined : cellLabel(c.day, c.count)}
                />
              ))}
            </div>
          ))}
        </div>
      </div>
      <div className="poe-agrid__legend" aria-hidden="true">
        <span>{lessLabel}</span>
        {[0, 1, 2, 3, 4].map((l) => (
          <span key={l} className={cx("poe-agrid__cell", `lv-${l}`)} />
        ))}
        <span>{moreLabel}</span>
      </div>
      <TableAlt
        caption={title}
        head={["", title]}
        rows={Object.entries(days)
          .filter(([, n]) => n > 0)
          .sort(([a], [b]) => b.localeCompare(a))
          .slice(0, 30)
          .map(([d, n]) => [d, n])}
      />
    </figure>
  );
}

/* ------------------------------------------------------------------ segmented donut */

export interface DonutPart {
  label: string;
  value: number;
  tone?: "success" | "warning" | "danger" | "info" | "neutral" | "brand";
}
export function SegmentedDonut({
  parts,
  title,
  centre,
  centreCaption,
  size = 152,
}: {
  parts: DonutPart[];
  title: string;
  centre: any;
  centreCaption?: string;
  size?: number;
}) {
  const { locale } = useDesign();
  const total = parts.reduce((n, p) => n + p.value, 0);
  const r = size / 2 - 12;
  const c = 2 * Math.PI * r;
  let acc = 0;
  return (
    <figure className="poe-chart poe-sdonut" aria-label={title}>
      <div className="poe-sdonut__body">
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          role="img"
          aria-label={`${title}: ${parts.map((p) => `${p.label} ${p.value}`).join(", ")}`}
        >
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke="var(--track)"
            strokeWidth={16}
          />
          {total > 0
            ? parts
                .filter((p) => p.value > 0)
                .map((p) => {
                  const len = (p.value / total) * c;
                  const gap = parts.filter((x) => x.value > 0).length > 1 ? 2 : 0;
                  const el = (
                    <circle
                      key={p.label}
                      cx={size / 2}
                      cy={size / 2}
                      r={r}
                      fill="none"
                      className={cx("poe-sdonut__seg", `is-${p.tone ?? "neutral"}`)}
                      strokeWidth={16}
                      strokeDasharray={`${Math.max(0, len - gap)} ${c}`}
                      strokeDashoffset={-acc}
                      transform={`rotate(-90 ${size / 2} ${size / 2})`}
                    />
                  );
                  acc += len;
                  return el;
                })
            : null}
          <text
            x="50%"
            y={centreCaption ? "46%" : "50%"}
            textAnchor="middle"
            dominantBaseline="central"
            className="poe-donut__num"
          >
            {centre}
          </text>
          {centreCaption ? (
            <text
              x="50%"
              y="62%"
              textAnchor="middle"
              dominantBaseline="central"
              className="poe-sdonut__cap"
            >
              {centreCaption}
            </text>
          ) : null}
        </svg>
        <ul className="poe-chart__legend poe-sdonut__legend" role="list">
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
      </div>
    </figure>
  );
}

/* ------------------------------------------------------------------ semicircle gauge */

export function Gauge({
  value,
  max = 100,
  title,
  caption,
  tone = "brand",
  thresholds,
}: {
  value: number;
  max?: number;
  title: string;
  caption?: string;
  tone?: Tone;
  thresholds?: { warn: number; bad: number; higherIsWorse?: boolean };
}) {
  const { locale } = useDesign();
  const v = Math.max(0, Math.min(max, value));
  const f = max ? v / max : 0;
  const R = 70;
  const arc = Math.PI * R;
  let t: Tone = tone;
  if (thresholds) {
    const worse = thresholds.higherIsWorse ?? false;
    t = worse
      ? value >= thresholds.bad
        ? "danger"
        : value >= thresholds.warn
          ? "warning"
          : "success"
      : value <= thresholds.bad
        ? "danger"
        : value <= thresholds.warn
          ? "warning"
          : "success";
  }
  return (
    <figure className="poe-chart poe-gauge" aria-label={title}>
      <svg
        viewBox="0 0 180 104"
        role="img"
        aria-label={`${title}: ${formatNumber(value, locale)} / ${formatNumber(max, locale)}`}
      >
        <path
          d="M20 90 A70 70 0 0 1 160 90"
          fill="none"
          stroke="var(--track)"
          strokeWidth={14}
          strokeLinecap="round"
        />
        <path
          d="M20 90 A70 70 0 0 1 160 90"
          fill="none"
          className={cx("poe-gauge__fill", `is-${t}`)}
          strokeWidth={14}
          strokeLinecap="round"
          strokeDasharray={`${arc * f} ${arc}`}
        />
        <text x="90" y="82" textAnchor="middle" className="poe-donut__num">
          {formatNumber(Math.round(value), locale)}
        </text>
      </svg>
      <figcaption className="poe-donut__cap">
        <strong>{title}</strong>
        {caption ? <span>{caption}</span> : null}
      </figcaption>
    </figure>
  );
}

/* ------------------------------------------------------------------ column chart over time buckets */

export interface ColumnDatum {
  label: string;
  value: number;
  /** Second, stacked value (for example "waiting" on top of "decided"). */
  stack?: number;
  highlight?: boolean;
}
export function ColumnChart({
  data,
  title,
  valueLabel,
  stackLabel,
  height = 160,
  unit = "",
}: {
  data: ColumnDatum[];
  title: string;
  valueLabel: string;
  stackLabel?: string;
  height?: number;
  unit?: string;
}) {
  const { locale } = useDesign();
  const hi = Math.max(1, ...data.map((d) => d.value + (d.stack ?? 0)));
  const every = Math.max(1, Math.ceil(data.length / 8));
  return (
    <figure className="poe-chart poe-cols" aria-label={title}>
      <div
        className="poe-cols__plot"
        style={{ height }}
        role="img"
        aria-label={`${title}: ${data.map((d) => `${d.label} ${d.value}${d.stack ? `+${d.stack}` : ""}`).join(", ")}`}
      >
        {data.map((d) => (
          <div
            key={d.label}
            className="poe-cols__col"
            title={`${d.label}: ${d.value}${unit}${d.stack ? ` + ${d.stack}${unit}` : ""}`}
          >
            <span
              className="poe-cols__stack"
              style={{ height: `${((d.value + (d.stack ?? 0)) / hi) * 100}%` }}
            >
              {d.stack ? (
                <span className="poe-cols__bar is-stack" style={{ flexGrow: d.stack }} />
              ) : null}
              <span
                className={cx("poe-cols__bar", d.highlight && "is-hi")}
                style={{ flexGrow: d.value || 0.0001 }}
              />
            </span>
          </div>
        ))}
      </div>
      <div className="poe-cols__axis" aria-hidden="true">
        {data.map((d, i) => (
          <span key={d.label} style={{ visibility: i % every === 0 ? "visible" : "hidden" }}>
            {d.label}
          </span>
        ))}
      </div>
      <ul className="poe-chart__legend" role="list">
        <li>
          <span className="poe-chart__swatch is-line" aria-hidden="true" />
          <span>{valueLabel}</span>
        </li>
        {stackLabel ? (
          <li>
            <span className="poe-chart__swatch is-warning" aria-hidden="true" />
            <span>{stackLabel}</span>
          </li>
        ) : null}
      </ul>
      <TableAlt
        caption={title}
        head={["", valueLabel, ...(stackLabel ? [stackLabel] : [])]}
        rows={data.map((d) => [
          d.label,
          `${formatNumber(d.value, locale)}${unit}`,
          ...(stackLabel ? [`${formatNumber(d.stack ?? 0, locale)}${unit}`] : []),
        ])}
      />
    </figure>
  );
}

/* ------------------------------------------------------------------ ranked list, funnel, bullet */

export interface RankItem {
  id: string;
  label: string;
  sub?: string;
  value: number;
  /** Bar is drawn against this (defaults to the largest value). */
  max?: number;
  display?: string;
  tone?: Tone;
  href?: string;
  onClick?: (e: any) => void;
}
export function RankList({
  items,
  title,
  empty,
}: {
  items: RankItem[];
  title: string;
  empty?: string;
}) {
  const { locale } = useDesign();
  const hi = Math.max(1, ...items.map((i) => i.max ?? i.value));
  if (!items.length) return <p className="poe-muted">{empty}</p>;
  return (
    <ol className="poe-rank" aria-label={title}>
      {items.map((i, idx) => {
        const inner = (
          <>
            <span className="poe-rank__n poe-tnum" aria-hidden="true">
              {idx + 1}
            </span>
            <span className="poe-rank__t">
              <span className="poe-rank__label">{i.label}</span>
              {i.sub ? <span className="poe-rank__sub">{i.sub}</span> : null}
              <span className="poe-rank__bar" aria-hidden="true">
                <span
                  className={`is-${i.tone ?? "brand"}`}
                  style={{ width: `${Math.max(2, (i.value / (i.max ?? hi)) * 100)}%` }}
                />
              </span>
            </span>
            <span className="poe-rank__v poe-tnum">
              {i.display ?? formatNumber(i.value, locale)}
            </span>
          </>
        );
        return (
          <li key={i.id}>
            {i.href || i.onClick ? (
              <a className="poe-rank__row is-link" href={i.href} onClick={i.onClick}>
                {inner}
              </a>
            ) : (
              <div className="poe-rank__row">{inner}</div>
            )}
          </li>
        );
      })}
    </ol>
  );
}

export interface FunnelStage {
  id: string;
  label: string;
  value: number;
  tone?: Tone;
}
/** Stages as bars, each showing its share of the largest stage (so no bar or percentage can exceed 100% when a later stage is bigger than the first). */
export function Funnel({ stages, title }: { stages: FunnelStage[]; title: string }) {
  const { locale } = useDesign();
  const top = Math.max(1, ...stages.map((x) => x.value));
  return (
    <figure className="poe-chart poe-funnel" aria-label={title}>
      <ol className="poe-funnel__list">
        {stages.map((s) => (
          <li key={s.id} className="poe-funnel__row">
            <span className="poe-funnel__label">{s.label}</span>
            <span className="poe-funnel__track" aria-hidden="true">
              <span
                className={`is-${s.tone ?? "brand"}`}
                style={{ width: `${Math.max(3, (s.value / top) * 100)}%` }}
              />
            </span>
            <span className="poe-funnel__n poe-tnum">
              {formatNumber(s.value, locale)}
              <span className="poe-funnel__pct"> · {Math.round((s.value / top) * 100)}%</span>
            </span>
          </li>
        ))}
      </ol>
    </figure>
  );
}

/** A value against a target, with the target marked on the bar. */
export function BulletBar({
  label,
  value,
  target,
  caption,
  tone = "brand",
  unit = "%",
}: {
  label: string;
  value: number;
  target: number;
  caption?: string;
  tone?: Tone;
  unit?: string;
}) {
  const { locale } = useDesign();
  const top = Math.max(target, value, 1) * 1.1;
  const id = useStableId("bullet");
  return (
    <div className="poe-bullet">
      <div className="poe-bullet__head">
        <span id={id} className="poe-bullet__label">
          {label}
        </span>
        <span className="poe-tnum">
          {formatNumber(value, locale)}
          {unit}
        </span>
      </div>
      <div
        className="poe-bullet__track"
        role="meter"
        aria-labelledby={id}
        aria-valuemin={0}
        aria-valuemax={Math.round(top)}
        aria-valuenow={Math.round(value)}
        aria-valuetext={caption}
      >
        <span
          className={cx("poe-bullet__fill", `is-${tone}`)}
          style={{ width: `${(value / top) * 100}%` }}
        />
        <span className="poe-bullet__target" style={{ left: `${(target / top) * 100}%` }} />
      </div>
      {caption ? <div className="poe-bullet__cap">{caption}</div> : null}
    </div>
  );
}

/* ------------------------------------------------------------------ month calendar */

export interface CalendarMark {
  /** YYYY-MM-DD */
  day: string;
  label: string;
  tone?: Tone;
  href?: string;
}
export interface MonthCalendarProps {
  /** Any date inside the month to show (YYYY-MM-DD). */
  month: string;
  marks: CalendarMark[];
  today: string;
  weekdayLabels: string[];
  title: string;
  onPrev?: () => void;
  onNext?: () => void;
  prevLabel?: string;
  nextLabel?: string;
  onSelect?: (day: string) => void;
  selected?: string | null;
}
/** A real month grid (Monday first). Days with marks show a dot per tone and are announced with their marks. */
export function MonthCalendar({
  month,
  marks,
  today,
  weekdayLabels,
  title,
  onPrev,
  onNext,
  prevLabel,
  nextLabel,
  onSelect,
  selected,
}: MonthCalendarProps) {
  const { locale, timeZone } = useDesign();
  const first = new Date(`${month.slice(0, 7)}-01T00:00:00Z`);
  const dow = (first.getUTCDay() + 6) % 7;
  const daysInMonth = new Date(
    Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0),
  ).getUTCDate();
  const byDay = useMemo(() => {
    const m = new Map<string, CalendarMark[]>();
    for (const k of marks) m.set(k.day, [...(m.get(k.day) ?? []), k]);
    return m;
  }, [marks]);
  const heading = new Intl.DateTimeFormat(locale, {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(first);
  const cells: Array<string | null> = [
    ...Array(dow).fill(null),
    ...Array.from(
      { length: daysInMonth },
      (_, i) => `${month.slice(0, 7)}-${String(i + 1).padStart(2, "0")}`,
    ),
  ];
  while (cells.length % 7) cells.push(null);
  void timeZone;
  return (
    <div className="poe-mcal" role="group" aria-label={title}>
      <div className="poe-mcal__head">
        <button
          type="button"
          className="poe-mcal__nav"
          onClick={onPrev}
          disabled={!onPrev}
          aria-label={prevLabel}
        >
          <Icon name="chevron-left" size={18} />
        </button>
        <strong aria-live="polite">{heading}</strong>
        <button
          type="button"
          className="poe-mcal__nav"
          onClick={onNext}
          disabled={!onNext}
          aria-label={nextLabel}
        >
          <Icon name="chevron-right" size={18} />
        </button>
      </div>
      <div className="poe-mcal__grid" role="group" aria-label={heading}>
        {weekdayLabels.map((w) => (
          <span key={w} aria-hidden="true" className="poe-mcal__wd">
            {w}
          </span>
        ))}
        {cells.map((d, i) => {
          if (!d)
            return <span key={`e${i}`} className="poe-mcal__cell is-empty" aria-hidden="true" />;
          const ms = byDay.get(d) ?? [];
          const num = Number(d.slice(8));
          const spoken = ms.length ? `${num}: ${ms.map((m) => m.label).join("; ")}` : String(num);
          return (
            <button
              key={d}
              type="button"
              className={cx(
                "poe-mcal__cell",
                d === today && "is-today",
                selected === d && "is-selected",
                ms.length && "has-marks",
              )}
              aria-label={spoken}
              aria-current={d === today ? "date" : undefined}
              aria-pressed={selected === d}
              onClick={() => onSelect?.(d)}
            >
              <span className="poe-mcal__num poe-tnum">{num}</span>
              {ms.length ? (
                <span className="poe-mcal__dots" aria-hidden="true">
                  {ms.slice(0, 3).map((m, j) => (
                    <i key={j} className={`is-${m.tone ?? "info"}`} />
                  ))}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ misc small pieces */

/** A short "label · value" row list for facts that are not worth a chart. */
export function FactList({
  items,
  className,
}: {
  items: Array<{ label: string; value: any; tone?: Tone }>;
  className?: string;
}) {
  return (
    <dl className={cx("poe-facts", className)}>
      {items.map((i) => (
        <div key={i.label} className={cx("poe-facts__row", i.tone && `is-${i.tone}`)}>
          <dt>{i.label}</dt>
          <dd className="poe-tnum">{i.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** A segmented time-range switch (7 days / 30 days / term). */
export function RangeSwitch<T extends string>({
  value,
  onChange,
  options,
  label,
}: {
  value: T;
  onChange: (v: T) => void;
  options: Array<{ id: T; label: string }>;
  label: string;
}) {
  return (
    <div className="poe-range" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          role="radio"
          aria-checked={value === o.id}
          className={value === o.id ? "is-on" : ""}
          onClick={() => onChange(o.id)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** A coloured dot and word for a status that is not an evidence status (risk, health, load). */
export function Pip({ tone, children }: { tone: Tone; children?: any }) {
  const icon: IconName =
    tone === "success"
      ? "check-circle"
      : tone === "danger"
        ? "alert"
        : tone === "warning"
          ? "clock"
          : "info";
  return (
    <span className={cx("poe-pip", `is-${tone}`)}>
      <Icon name={icon} size={14} />
      {children}
    </span>
  );
}

/** Quick-link grid shown at the bottom of a dashboard. */
export function QuickLinks({
  items,
}: {
  items: Array<{
    id: string;
    label: string;
    hint?: string;
    icon: IconName;
    href: string;
    onClick?: (e: any) => void;
    count?: number;
  }>;
}) {
  return (
    <ul className="poe-quick" role="list">
      {items.map((i) => (
        <li key={i.id}>
          <a href={i.href} onClick={i.onClick} className="poe-quick__link">
            <span className="poe-quick__icon">
              <Icon name={i.icon} size={20} />
            </span>
            <span className="poe-quick__t">
              <span className="poe-quick__label">{i.label}</span>
              {i.hint ? <span className="poe-quick__hint">{i.hint}</span> : null}
            </span>
            {i.count ? <span className="poe-quick__count poe-tnum">{i.count}</span> : null}
          </a>
        </li>
      ))}
    </ul>
  );
}
