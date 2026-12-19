// Dependency-free SVG charts. All colours are CSS variables so charts follow the theme.
import { h, s } from "./dom.mjs";
import { clamp } from "./util.mjs";

const PALETTE = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
  "var(--chart-6)",
  "var(--chart-7)",
  "var(--chart-8)",
];
export const colourAt = (i) => PALETTE[i % PALETTE.length];

/** "Nice" axis maximum and tick step for a data maximum. */
export function niceScale(max, ticks = 4) {
  if (!(max > 0)) return { max: 1, step: 0.25 };
  const rough = max / ticks;
  const mag = 10 ** Math.floor(Math.log10(rough));
  const norm = rough / mag;
  const step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10) * mag;
  return { max: Math.ceil(max / step) * step, step };
}

function svgRoot(w, hgt, label) {
  return s("svg", {
    class: "chart",
    viewBox: `0 0 ${w} ${hgt}`,
    role: "img",
    "aria-label": label,
    preserveAspectRatio: "xMidYMid meet",
  });
}

export function barChart({
  data,
  width = 520,
  height = 220,
  label = "Bar chart",
  format = (v) => String(v),
  colour,
}) {
  const m = { t: 14, r: 10, b: 34, l: 38 };
  const svg = svgRoot(width, height, label);
  const { max, step } = niceScale(Math.max(0, ...data.map((d) => d.value)));
  const iw = width - m.l - m.r;
  const ih = height - m.t - m.b;
  for (let v = 0; v <= max + 1e-9; v += step) {
    const y = m.t + ih - (v / max) * ih;
    svg.append(
      s("line", { class: v === 0 ? "axis" : "grid-line", x1: m.l, x2: width - m.r, y1: y, y2: y }),
    );
    svg.append(
      s("text", { x: m.l - 6, y: y + 4, "text-anchor": "end" }, format(Math.round(v * 100) / 100)),
    );
  }
  const bw = iw / Math.max(1, data.length);
  data.forEach((d, i) => {
    const bh = max ? (d.value / max) * ih : 0;
    const x = m.l + i * bw + bw * 0.15;
    const y = m.t + ih - bh;
    const bar = s(
      "rect",
      {
        x,
        y,
        width: bw * 0.7,
        height: Math.max(0, bh),
        rx: 3,
        fill: d.colour || colour || "var(--chart-1)",
      },
      s("title", null, `${d.label}: ${format(d.value)}`),
    );
    svg.append(bar);
    if (data.length <= 16 || i % Math.ceil(data.length / 14) === 0)
      svg.append(
        s("text", { x: x + (bw * 0.7) / 2, y: height - 14, "text-anchor": "middle" }, d.label),
      );
  });
  return svg;
}

/** series: [{ name, colour, values: number[] }] sharing `labels`. */
export function lineChart({
  series,
  labels,
  width = 520,
  height = 220,
  label = "Line chart",
  format = (v) => String(v),
  area = false,
}) {
  const m = { t: 14, r: 12, b: 34, l: 38 };
  const svg = svgRoot(width, height, label);
  const all = series.flatMap((x) => x.values);
  const { max, step } = niceScale(Math.max(0, ...all));
  const iw = width - m.l - m.r;
  const ih = height - m.t - m.b;
  for (let v = 0; v <= max + 1e-9; v += step) {
    const y = m.t + ih - (v / max) * ih;
    svg.append(
      s("line", { class: v === 0 ? "axis" : "grid-line", x1: m.l, x2: width - m.r, y1: y, y2: y }),
    );
    svg.append(
      s("text", { x: m.l - 6, y: y + 4, "text-anchor": "end" }, format(Math.round(v * 100) / 100)),
    );
  }
  const n = Math.max(1, labels.length - 1);
  const X = (i) => m.l + (i / n) * iw;
  const Y = (v) => m.t + ih - (max ? (v / max) * ih : 0);
  labels.forEach((l, i) => {
    if (labels.length <= 12 || i % Math.ceil(labels.length / 10) === 0)
      svg.append(s("text", { x: X(i), y: height - 14, "text-anchor": "middle" }, l));
  });
  series.forEach((ser, k) => {
    const col = ser.colour || colourAt(k);
    const pts = ser.values.map((v, i) => `${X(i).toFixed(1)},${Y(v).toFixed(1)}`);
    if (area && pts.length > 1)
      svg.append(
        s("polygon", {
          points: `${X(0)},${Y(0)} ${pts.join(" ")} ${X(ser.values.length - 1)},${Y(0)}`,
          fill: col,
          "fill-opacity": 0.12,
        }),
      );
    svg.append(
      s("polyline", {
        points: pts.join(" "),
        fill: "none",
        stroke: col,
        "stroke-width": 2.2,
        "stroke-linejoin": "round",
        "stroke-linecap": "round",
      }),
    );
    ser.values.forEach((v, i) =>
      svg.append(
        s(
          "circle",
          { cx: X(i), cy: Y(v), r: 3, fill: col },
          s("title", null, `${ser.name ? `${ser.name} · ` : ""}${labels[i]}: ${format(v)}`),
        ),
      ),
    );
  });
  return svg;
}

export function donut({ segments, size = 180, thickness = 26, centre, label = "Donut chart" }) {
  const svg = svgRoot(size, size, label);
  const total = segments.reduce((n, x) => n + x.value, 0);
  const r = (size - thickness) / 2;
  const c = 2 * Math.PI * r;
  svg.append(
    s("circle", {
      cx: size / 2,
      cy: size / 2,
      r,
      fill: "none",
      stroke: "var(--surface-3)",
      "stroke-width": thickness,
    }),
  );
  let offset = 0;
  segments.forEach((seg, i) => {
    if (!total || seg.value <= 0) return;
    const len = (seg.value / total) * c;
    svg.append(
      s(
        "circle",
        {
          cx: size / 2,
          cy: size / 2,
          r,
          fill: "none",
          stroke: seg.colour || colourAt(i),
          "stroke-width": thickness,
          "stroke-dasharray": `${len} ${c - len}`,
          "stroke-dashoffset": -offset,
          transform: `rotate(-90 ${size / 2} ${size / 2})`,
        },
        s("title", null, `${seg.label}: ${seg.value}`),
      ),
    );
    offset += len;
  });
  if (centre) {
    svg.append(
      s(
        "text",
        {
          x: size / 2,
          y: size / 2 - 2,
          "text-anchor": "middle",
          style: "font-size:22px;font-weight:700;fill:var(--text)",
        },
        centre.main,
      ),
    );
    if (centre.sub)
      svg.append(s("text", { x: size / 2, y: size / 2 + 16, "text-anchor": "middle" }, centre.sub));
  }
  return svg;
}

/** Circular progress ring with a centre label. */
export function ring({ pct, size = 84, thickness = 9, colour = "var(--brand)", label, sub }) {
  const p = clamp(Number(pct) || 0, 0, 100);
  const r = (size - thickness) / 2;
  const c = 2 * Math.PI * r;
  const svg = s(
    "svg",
    {
      width: size,
      height: size,
      viewBox: `0 0 ${size} ${size}`,
      role: "img",
      "aria-label": `${label || "Progress"} ${Math.round(p)} percent`,
    },
    s("circle", {
      cx: size / 2,
      cy: size / 2,
      r,
      fill: "none",
      stroke: "var(--surface-3)",
      "stroke-width": thickness,
    }),
    s("circle", {
      cx: size / 2,
      cy: size / 2,
      r,
      fill: "none",
      stroke: colour,
      "stroke-width": thickness,
      "stroke-linecap": "round",
      "stroke-dasharray": `${(p / 100) * c} ${c}`,
      transform: `rotate(-90 ${size / 2} ${size / 2})`,
    }),
  );
  return h(
    "div",
    { class: "ring-wrap" },
    svg,
    h(
      "div",
      { class: "ring-label" },
      h("b", null, `${Math.round(p)}%`),
      sub && h("span", { class: "small mut" }, sub),
    ),
  );
}

export function sparkline(values, { width = 120, height = 32, colour = "var(--brand)" } = {}) {
  const svg = s("svg", { width, height, viewBox: `0 0 ${width} ${height}`, "aria-hidden": "true" });
  if (!values.length) return svg;
  const max = Math.max(1, ...values);
  const X = (i) => (values.length === 1 ? width / 2 : (i / (values.length - 1)) * (width - 4) + 2);
  const Y = (v) => height - 3 - (v / max) * (height - 6);
  svg.append(
    s("polyline", {
      points: values.map((v, i) => `${X(i)},${Y(v)}`).join(" "),
      fill: "none",
      stroke: colour,
      "stroke-width": 2,
      "stroke-linejoin": "round",
    }),
  );
  return svg;
}

/** Stacked horizontal bar of proportions with a legend. */
export function stackedBar(items, { height = 14 } = {}) {
  const total = items.reduce((n, x) => n + x.value, 0) || 1;
  return h(
    "div",
    null,
    h(
      "div",
      {
        style: {
          display: "flex",
          height: `${height}px`,
          borderRadius: "999px",
          overflow: "hidden",
          background: "var(--surface-3)",
        },
        role: "img",
        "aria-label": items.map((x) => `${x.label} ${x.value}`).join(", "),
      },
      items.map((x, i) =>
        h("div", {
          title: `${x.label}: ${x.value}`,
          style: { width: `${(x.value / total) * 100}%`, background: x.colour || colourAt(i) },
        }),
      ),
    ),
    legend(items),
  );
}

export function legend(items) {
  return h(
    "div",
    { class: "legend mt-2" },
    items.map((x, i) =>
      h(
        "span",
        null,
        h("i", { style: { background: x.colour || colourAt(i) } }),
        `${x.label} (${x.value})`,
      ),
    ),
  );
}

/** Calendar heat-map: cells are { day, count, level } oldest→newest, laid out Mon–Sun in columns. */
export function heatmap(cells) {
  if (!cells.length) return h("div");
  const first = new Date(`${cells[0].day}T00:00:00Z`);
  const lead = (first.getUTCDay() + 6) % 7;
  const grid = h("div", {
    class: "heatmap",
    role: "img",
    "aria-label": `Activity over the last ${cells.length} days`,
  });
  for (let i = 0; i < lead; i++)
    grid.append(h("span", { style: { width: "12px", height: "12px" } }));
  for (const c of cells)
    grid.append(
      h("span", {
        class: "cell",
        dataset: { l: c.level },
        title: `${c.day}: ${c.count} run${c.count === 1 ? "" : "s"}`,
      }),
    );
  const key = h(
    "div",
    { class: "heatmap-legend" },
    "Less",
    [0, 1, 2, 3, 4].map((l) =>
      h("span", { class: "cell", style: { background: `var(--heat-${l})` } }),
    ),
    "More",
  );
  return h("div", null, grid, key);
}

/** 24-hour distribution as a compact bar chart. */
export function hourChart(hours) {
  return barChart({
    data: hours.map((v, i) => ({ label: String(i).padStart(2, "0"), value: v })),
    height: 160,
    label: "Runs by hour of day",
  });
}

/** Radar chart. axes: [{ label, value }] with value 0–100. Needs at least 3 axes. */
export function radar({ axes, size = 340, label = "Radar chart", levels = 4 }) {
  const n = axes.length;
  const cx = size / 2;
  const cy = size / 2;
  const R = size / 2 - 52;
  const svg = svgRoot(size, size, label);
  const pt = (i, frac) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
    return [cx + Math.cos(a) * R * frac, cy + Math.sin(a) * R * frac];
  };
  for (let l = 1; l <= levels; l++) {
    svg.append(
      s("polygon", {
        points: axes.map((_, i) => pt(i, l / levels).join(",")).join(" "),
        fill: "none",
        stroke: "var(--border)",
        "stroke-dasharray": l === levels ? "" : "3 3",
      }),
    );
  }
  axes.forEach((ax, i) => {
    const [x, y] = pt(i, 1);
    svg.append(s("line", { x1: cx, y1: cy, x2: x, y2: y, stroke: "var(--border)" }));
    const [lx, ly] = pt(i, 1.16);
    const anchor = Math.abs(lx - cx) < 8 ? "middle" : lx > cx ? "start" : "end";
    svg.append(s("text", { x: lx, y: ly + 4, "text-anchor": anchor }, ax.label));
  });
  const pts = axes.map((ax, i) => pt(i, clamp(ax.value, 0, 100) / 100));
  svg.append(
    s("polygon", {
      points: pts.map((p) => p.join(",")).join(" "),
      fill: "var(--chart-1)",
      "fill-opacity": 0.22,
      stroke: "var(--chart-1)",
      "stroke-width": 2,
      "stroke-linejoin": "round",
    }),
  );
  pts.forEach(([x, y], i) =>
    svg.append(
      s(
        "circle",
        { cx: x, cy: y, r: 3.5, fill: "var(--chart-1)" },
        s("title", null, `${axes[i].label}: ${Math.round(axes[i].value)}%`),
      ),
    ),
  );
  return svg;
}
