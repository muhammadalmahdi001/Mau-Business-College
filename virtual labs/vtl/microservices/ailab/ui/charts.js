// Dependency-free SVG charts. Every function returns a DOM node; sizes come from a fixed viewBox so charts scale with their container.
import { svg, h } from "./kit.js";

export const PALETTE = [
  "#4a3fb5",
  "#d1572e",
  "#1f8a70",
  "#c9a227",
  "#2b7bb9",
  "#b03a7a",
  "#6d7a8a",
  "#7a5c3e",
];
export const colorOf = (i) => PALETTE[i % PALETTE.length];

const W = 640;

/** Round-number ticks covering [lo, hi]. */
export function niceTicks(lo, hi, count = 5) {
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return [0, 1];
  if (lo === hi) {
    lo -= 1;
    hi += 1;
  }
  const span = hi - lo;
  const rough = span / Math.max(1, count);
  const mag = 10 ** Math.floor(Math.log10(rough));
  const norm = rough / mag;
  const step = (norm < 1.5 ? 1 : norm < 3 ? 2 : norm < 7 ? 5 : 10) * mag;
  const start = Math.floor(lo / step) * step;
  const ticks = [];
  for (let v = start; v <= hi + step * 0.5; v += step)
    ticks.push(Math.abs(v) < step * 1e-9 ? 0 : Number(v.toPrecision(12)));
  return ticks;
}

export const fmtTick = (v) => {
  if (typeof v !== "number" || !Number.isFinite(v)) return "–";
  const a = Math.abs(v);
  if (a !== 0 && (a >= 1e6 || a < 1e-3)) return v.toExponential(0);
  if (Number.isInteger(v)) return String(v);
  return a >= 100
    ? v.toFixed(0)
    : a >= 10
      ? v.toFixed(1)
      : a >= 1
        ? v.toFixed(2)
        : v.toPrecision(2);
};

function frame({ height, title, xLabel, yLabel, left = 52, right = 14, top, bottom = 38 }) {
  const t = top ?? (title ? 28 : 12);
  const root = svg("svg", {
    class: "chart",
    viewBox: `0 0 ${W} ${height}`,
    role: "img",
    "aria-label": title || "chart",
  });
  if (title) root.append(svg("text", { class: "title", x: left, y: 16 }, title));
  const box = { x0: left, x1: W - right, y0: t, y1: height - bottom };
  if (xLabel)
    root.append(
      svg("text", { x: (box.x0 + box.x1) / 2, y: height - 6, "text-anchor": "middle" }, xLabel),
    );
  if (yLabel)
    root.append(
      svg(
        "text",
        {
          x: 12,
          y: (box.y0 + box.y1) / 2,
          "text-anchor": "middle",
          transform: `rotate(-90 12 ${(box.y0 + box.y1) / 2})`,
        },
        yLabel,
      ),
    );
  return { root, box };
}

function scales(box, xDomain, yDomain) {
  const sx = (v) =>
    box.x0 + ((v - xDomain[0]) / (xDomain[1] - xDomain[0] || 1)) * (box.x1 - box.x0);
  const sy = (v) =>
    box.y1 - ((v - yDomain[0]) / (yDomain[1] - yDomain[0] || 1)) * (box.y1 - box.y0);
  return { sx, sy };
}

function axes(
  root,
  box,
  xTicks,
  yTicks,
  { sx, sy },
  { xFormat = fmtTick, yFormat = fmtTick, xCategories } = {},
) {
  for (const v of yTicks) {
    root.append(
      svg("line", { class: "gridl", x1: box.x0, x2: box.x1, y1: sy(v), y2: sy(v) }),
      svg("text", { x: box.x0 - 6, y: sy(v) + 4, "text-anchor": "end" }, yFormat(v)),
    );
  }
  root.append(
    svg("line", { class: "axis", x1: box.x0, x2: box.x1, y1: box.y1, y2: box.y1 }),
    svg("line", { class: "axis", x1: box.x0, x2: box.x0, y1: box.y0, y2: box.y1 }),
  );
  if (!xCategories)
    for (const v of xTicks)
      root.append(
        svg("line", { class: "axis", x1: sx(v), x2: sx(v), y1: box.y1, y2: box.y1 + 4 }),
        svg("text", { x: sx(v), y: box.y1 + 16, "text-anchor": "middle" }, xFormat(v)),
      );
}

const extent = (arrays, pick) => {
  let lo = Infinity;
  let hi = -Infinity;
  for (const a of arrays)
    for (const p of a) {
      const v = pick(p);
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
  return [lo, hi];
};

function legend(series) {
  const named = series.filter((s) => s.name);
  if (!named.length) return null;
  return h(
    "div",
    { class: "legend-row" },
    named.map((s, i) =>
      h("span", null, h("i", { style: { background: s.color || colorOf(i) } }), s.name),
    ),
  );
}

export function box(title, chartNode, ...extra) {
  return h("div", { class: "chart-box" }, title ? h("h4", null, title) : null, chartNode, ...extra);
}

// ---------------------------------------------------------------- line chart
/** series: [{name, color, points:[[x,y]], dashed, band:[[x,lo,hi]]}] */
export function lineChart({
  series,
  title,
  xLabel,
  yLabel,
  height = 260,
  yMin,
  yMax,
  xMin,
  xMax,
  xFormat,
  yFormat,
  markers = false,
  logY = false,
}) {
  const { root, box: b } = frame({ height, title, xLabel, yLabel });
  const all = series.filter((s) => s.points?.length);
  if (!all.length) {
    root.append(svg("text", { x: W / 2, y: height / 2, "text-anchor": "middle" }, "No data yet"));
    return root;
  }
  const tf = logY ? (v) => Math.log10(Math.max(v, 1e-12)) : (v) => v;
  const [x0, x1] = extent(
    all.map((s) => s.points),
    (p) => p[0],
  );
  let [y0, y1] = extent(
    all.map((s) => s.points),
    (p) => tf(p[1]),
  );
  for (const s of all)
    if (s.band)
      for (const p of s.band) {
        y0 = Math.min(y0, tf(p[1]));
        y1 = Math.max(y1, tf(p[2]));
      }
  if (yMin !== undefined) y0 = tf(yMin);
  if (yMax !== undefined) y1 = tf(yMax);
  const xt = niceTicks(xMin ?? x0, xMax ?? x1, 6);
  const yt = logY ? niceTicks(y0, y1, 4) : niceTicks(y0, y1, 5);
  const xd = [xMin ?? Math.min(x0, xt[0]), xMax ?? Math.max(x1, xt[xt.length - 1])];
  const yd = [
    yMin !== undefined ? tf(yMin) : Math.min(y0, yt[0]),
    yMax !== undefined ? tf(yMax) : Math.max(y1, yt[yt.length - 1]),
  ];
  const sc = scales(b, xd, yd);
  axes(
    root,
    b,
    xt,
    yt.filter((v) => v >= yd[0] - 1e-9 && v <= yd[1] + 1e-9),
    sc,
    { xFormat, yFormat: logY ? (v) => fmtTick(10 ** v) : yFormat },
  );
  all.forEach((s, i) => {
    const color = s.color || colorOf(i);
    if (s.band) {
      const up = s.band.map((p) => `${sc.sx(p[0])},${sc.sy(tf(p[2]))}`);
      const dn = [...s.band].reverse().map((p) => `${sc.sx(p[0])},${sc.sy(tf(p[1]))}`);
      root.append(svg("polygon", { points: [...up, ...dn].join(" "), fill: color, opacity: 0.16 }));
    }
    const d = s.points
      .map((p, k) => `${k ? "L" : "M"}${sc.sx(p[0]).toFixed(1)},${sc.sy(tf(p[1])).toFixed(1)}`)
      .join(" ");
    root.append(
      svg("path", {
        d,
        fill: "none",
        stroke: color,
        "stroke-width": 2,
        "stroke-dasharray": s.dashed ? "6 4" : null,
        "stroke-linejoin": "round",
      }),
    );
    if (markers || s.points.length <= 24)
      for (const p of s.points)
        root.append(
          svg(
            "circle",
            { cx: sc.sx(p[0]), cy: sc.sy(tf(p[1])), r: 2.8, fill: color },
            svg("title", null, `${s.name || ""} (${fmtTick(p[0])}, ${fmtTick(p[1])})`),
          ),
        );
  });
  const wrap = h("div", null, root, legend(all));
  return wrap;
}

// ---------------------------------------------------------------- bars
/** items: [{label, value, color, error}]; horizontal bars scale to the widest label. */
export function barChart({
  items,
  title,
  height,
  horizontal = true,
  format = fmtTick,
  color = PALETTE[0],
  xLabel,
  domain,
}) {
  const n = items.length;
  if (!n) return h("p", { class: "muted" }, "Nothing to plot.");
  if (horizontal) {
    const rowH = 22;
    const labelW = Math.min(190, 7 * Math.max(...items.map((i) => String(i.label).length)) + 10);
    const ht = height || n * rowH + (title ? 42 : 24) + (xLabel ? 20 : 0);
    const { root, box: b } = frame({
      height: ht,
      title,
      xLabel,
      left: labelW + 8,
      bottom: xLabel ? 30 : 14,
      top: title ? 26 : 8,
    });
    const lo = Math.min(0, ...items.map((i) => i.value));
    const hi = Math.max(0, ...items.map((i) => i.value + (i.error || 0)));
    const dom = domain || [lo, hi === lo ? lo + 1 : hi];
    const { sx } = scales(b, dom, [0, 1]);
    root.append(svg("line", { class: "axis", x1: sx(0), x2: sx(0), y1: b.y0, y2: b.y1 }));
    items.forEach((it, i) => {
      const y = b.y0 + i * rowH + 3;
      const x1 = sx(it.value);
      const x0 = sx(0);
      root.append(
        svg(
          "text",
          { x: b.x0 - 6, y: y + 12, "text-anchor": "end" },
          String(it.label).slice(0, 28),
        ),
        svg(
          "rect",
          {
            x: Math.min(x0, x1),
            y,
            width: Math.abs(x1 - x0),
            height: rowH - 8,
            fill: it.color || color,
            rx: 2,
          },
          svg("title", null, `${it.label}: ${format(it.value)}`),
        ),
        svg(
          "text",
          {
            x: it.value >= 0 ? Math.max(x0, x1) + 4 : Math.min(x0, x1) - 4,
            y: y + 12,
            "text-anchor": it.value >= 0 ? "start" : "end",
            class: "small",
          },
          format(it.value),
        ),
      );
      if (it.error)
        root.append(
          svg("line", {
            x1: sx(it.value - it.error),
            x2: sx(it.value + it.error),
            y1: y + 7,
            y2: y + 7,
            stroke: "#1f1d2b",
            "stroke-width": 1.2,
          }),
        );
    });
    return root;
  }
  const ht = height || 240;
  const { root, box: b } = frame({ height: ht, title, xLabel, bottom: 54 });
  const hi = Math.max(...items.map((i) => i.value));
  const lo = Math.min(0, ...items.map((i) => i.value));
  const yt = niceTicks(lo, hi, 4);
  const yd = [Math.min(lo, yt[0]), Math.max(hi, yt[yt.length - 1])];
  const { sy } = scales(b, [0, 1], yd);
  axes(root, b, [], yt, { sx: () => 0, sy }, { xCategories: true });
  const bw = (b.x1 - b.x0) / n;
  items.forEach((it, i) => {
    const x = b.x0 + i * bw + bw * 0.15;
    root.append(
      svg(
        "rect",
        {
          x,
          y: Math.min(sy(it.value), sy(0)),
          width: bw * 0.7,
          height: Math.abs(sy(it.value) - sy(0)),
          fill: it.color || color,
          rx: 2,
        },
        svg("title", null, `${it.label}: ${format(it.value)}`),
      ),
    );
    root.append(
      svg(
        "text",
        {
          x: x + bw * 0.35,
          y: b.y1 + 14,
          "text-anchor": "end",
          transform: `rotate(-35 ${x + bw * 0.35} ${b.y1 + 14})`,
          class: "small",
        },
        String(it.label).slice(0, 14),
      ),
    );
  });
  return root;
}

// ---------------------------------------------------------------- scatter
/** points: [{x, y, c (class index or colour), label}]. classNames add a legend. contour: [{x,y,v}] not used here. */
export function scatterChart({
  points,
  title,
  xLabel,
  yLabel,
  height = 300,
  classNames,
  diagonal = false,
  radius = 3,
  xDomain,
  yDomain,
  opacity = 0.75,
  regions,
}) {
  const { root, box: b } = frame({ height, title, xLabel, yLabel });
  if (!points.length && !regions) {
    root.append(svg("text", { x: W / 2, y: height / 2, "text-anchor": "middle" }, "No points"));
    return root;
  }
  const [x0, x1] = xDomain || extent([points], (p) => p.x);
  const [y0, y1] = yDomain || extent([points], (p) => p.y);
  const padX = (x1 - x0) * 0.04 || 1;
  const padY = (y1 - y0) * 0.04 || 1;
  const xt = niceTicks(x0 - padX, x1 + padX, 6);
  const yt = niceTicks(y0 - padY, y1 + padY, 5);
  const xd = [
    xDomain ? x0 : Math.min(x0 - padX, xt[0]),
    xDomain ? x1 : Math.max(x1 + padX, xt[xt.length - 1]),
  ];
  const yd = [
    yDomain ? y0 : Math.min(y0 - padY, yt[0]),
    yDomain ? y1 : Math.max(y1 + padY, yt[yt.length - 1]),
  ];
  const sc = scales(b, xd, yd);
  if (regions) {
    const { n, values, classes } = regions; // values: flat n*n array of class index (row-major, y ascending)
    const cw = (b.x1 - b.x0) / n;
    const ch = (b.y1 - b.y0) / n;
    for (let r = 0; r < n; r++)
      for (let c = 0; c < n; c++)
        root.append(
          svg("rect", {
            x: b.x0 + c * cw,
            y: b.y1 - (r + 1) * ch,
            width: cw + 0.5,
            height: ch + 0.5,
            fill: colorOf(values[r * n + c]),
            opacity: 0.16,
          }),
        );
    void classes;
  }
  axes(root, b, xt, yt, sc);
  if (diagonal)
    root.append(
      svg("line", {
        x1: sc.sx(Math.max(xd[0], yd[0])),
        y1: sc.sy(Math.max(xd[0], yd[0])),
        x2: sc.sx(Math.min(xd[1], yd[1])),
        y2: sc.sy(Math.min(xd[1], yd[1])),
        stroke: "#7b788d",
        "stroke-dasharray": "5 4",
      }),
    );
  const limit =
    points.length > 3000
      ? points.filter((_, i) => i % Math.ceil(points.length / 3000) === 0)
      : points;
  for (const p of limit) {
    const fill = typeof p.c === "string" ? p.c : colorOf(p.c ?? 0);
    root.append(
      svg(
        "circle",
        {
          cx: sc.sx(p.x),
          cy: sc.sy(p.y),
          r: p.r || radius,
          fill,
          opacity,
          stroke: p.ring ? "#1f1d2b" : null,
        },
        p.label ? svg("title", null, p.label) : null,
      ),
    );
  }
  return h(
    "div",
    null,
    root,
    classNames ? legend(classNames.map((n, i) => ({ name: n, color: colorOf(i) }))) : null,
  );
}

// ---------------------------------------------------------------- heatmap (confusion matrix, correlations)
export function heatmap({
  rows,
  cols,
  values,
  title,
  format = (v) => String(v),
  scale = "seq",
  rowTitle,
  colTitle,
  min,
  max,
  cell = 46,
}) {
  const lo = min ?? Math.min(...values.flat().filter(Number.isFinite));
  const hi = max ?? Math.max(...values.flat().filter(Number.isFinite));
  const colour = (v) => {
    if (!Number.isFinite(v)) return "transparent";
    if (scale === "div") {
      const m = Math.max(Math.abs(lo), Math.abs(hi)) || 1;
      const t = Math.min(1, Math.abs(v) / m);
      return v >= 0 ? `rgba(74,63,181,${0.08 + t * 0.8})` : `rgba(209,87,46,${0.08 + t * 0.8})`;
    }
    const t = hi === lo ? 0 : (v - lo) / (hi - lo);
    return `rgba(74,63,181,${0.05 + t * 0.85})`;
  };
  const table = h(
    "table",
    { class: "matrix" },
    h(
      "thead",
      null,
      h(
        "tr",
        null,
        h("th", null, rowTitle && colTitle ? `${rowTitle} \\ ${colTitle}` : ""),
        cols.map((c) =>
          h(
            "th",
            { title: String(c) },
            String(c).length > 12 ? `${String(c).slice(0, 11)}…` : String(c),
          ),
        ),
      ),
    ),
    h(
      "tbody",
      null,
      rows.map((r, i) =>
        h(
          "tr",
          null,
          h(
            "th",
            { title: String(r) },
            String(r).length > 14 ? `${String(r).slice(0, 13)}…` : String(r),
          ),
          cols.map((_, j) => {
            const v = values[i][j];
            const dark =
              Number.isFinite(v) &&
              (scale === "div"
                ? Math.abs(v) / (Math.max(Math.abs(lo), Math.abs(hi)) || 1) > 0.55
                : hi !== lo && (v - lo) / (hi - lo) > 0.55);
            return h(
              "td",
              {
                class: "cell-heat",
                style: {
                  background: colour(v),
                  color: dark ? "#fff" : "var(--ink)",
                  minWidth: `${cell}px`,
                  height: `${cell * 0.7}px`,
                },
                title: `${rows[i]} / ${cols[j]}: ${format(v)}`,
              },
              format(v),
            );
          }),
        ),
      ),
    ),
  );
  return h("div", { style: { overflow: "auto" } }, title ? h("h4", null, title) : null, table);
}

// ---------------------------------------------------------------- histograms
/** counts per bin with edges (length counts+1). groups: [{name, counts}] for overlaid histograms. */
export function histogram({ edges, groups, title, xLabel, height = 200, normalise = false }) {
  const { root, box: b } = frame({ height, title, xLabel, yLabel: normalise ? "share" : "count" });
  const data = groups.map((g) =>
    normalise ? g.counts.map((c) => c / (g.counts.reduce((a, v) => a + v, 0) || 1)) : g.counts,
  );
  const hi = Math.max(1e-9, ...data.flat());
  const yt = niceTicks(0, hi, 4);
  const yd = [0, Math.max(hi, yt[yt.length - 1])];
  const xt = niceTicks(edges[0], edges[edges.length - 1], 6);
  const sc = scales(b, [edges[0], edges[edges.length - 1]], yd);
  axes(root, b, xt, yt, sc);
  groups.forEach((g, gi) =>
    data[gi].forEach((v, i) => {
      const x = sc.sx(edges[i]);
      const w = Math.max(1, sc.sx(edges[i + 1]) - x - 0.5);
      root.append(
        svg(
          "rect",
          {
            x,
            y: sc.sy(v),
            width: w,
            height: b.y1 - sc.sy(v),
            fill: g.color || colorOf(gi),
            opacity: groups.length > 1 ? 0.55 : 0.85,
          },
          svg("title", null, `${fmtTick(edges[i])} to ${fmtTick(edges[i + 1])}: ${g.counts[i]}`),
        ),
      );
    }),
  );
  return h("div", null, root, groups.length > 1 ? legend(groups) : null);
}

/** Tiny inline histogram for table cells: counts only. */
export function miniHist(counts) {
  const hi = Math.max(1, ...counts);
  return h(
    "div",
    { class: "hist", title: counts.join(", ") },
    counts.map((c) => h("i", { style: { height: `${(c / hi) * 100}%` } })),
  );
}

export function sparkline(values, { width = 110, height = 28, color = PALETTE[0] } = {}) {
  if (!values.length) return h("span", { class: "muted" }, "–");
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const pts = values
    .map(
      (v, i) =>
        `${(i / Math.max(1, values.length - 1)) * (width - 2) + 1},${height - 2 - ((v - lo) / (hi - lo || 1)) * (height - 4)}`,
    )
    .join(" ");
  return svg(
    "svg",
    { viewBox: `0 0 ${width} ${height}`, width, height },
    svg("polyline", { points: pts, fill: "none", stroke: color, "stroke-width": 1.6 }),
  );
}

// ---------------------------------------------------------------- composite helpers
/** ROC or precision-recall curves: curves = [{name, points:[[x,y]], auc}] */
export function curveChart({ curves, title, xLabel, yLabel, diagonal = true }) {
  const lines = curves.map((c, i) => ({
    name: c.auc !== undefined ? `${c.name} (${c.auc.toFixed(3)})` : c.name,
    color: colorOf(i),
    points: c.points,
  }));
  const base = lineChart({
    series: lines,
    title,
    xLabel,
    yLabel,
    height: 300,
    xMin: 0,
    xMax: 1,
    yMin: 0,
    yMax: 1.02,
  });
  if (diagonal) {
    const svgEl = base.querySelector ? base.querySelector("svg.chart") : base;
    if (svgEl) {
      const x0 = 52;
      const x1 = W - 14;
      const y0 = 28;
      const y1 = 300 - 38;
      svgEl.append(
        svg("line", {
          x1: x0,
          y1,
          x2: x1,
          y2: y0 + (y1 - y0) * 0.02,
          stroke: "#9d9ab0",
          "stroke-dasharray": "5 4",
        }),
      );
    }
  }
  return base;
}

/** Calibration plot: bins [{confidence, accuracy, n}] as returned by the evaluation report. */
export function calibrationChart({ bins, title = "Calibration" }) {
  const pts = bins
    .filter((b) => b.n > 0)
    .map((b) => ({
      x: b.confidence,
      y: b.accuracy,
      r: 3 + Math.min(6, Math.sqrt(b.n) / 2),
      label: `${b.n} predictions`,
    }));
  return scatterChart({
    points: pts,
    title,
    xLabel: "predicted confidence",
    yLabel: "observed accuracy",
    diagonal: true,
    xDomain: [0, 1],
    yDomain: [0, 1],
    height: 280,
  });
}

/** Paint a square grid of class indices (decision boundary) onto a canvas. values length n*n, row 0 at bottom. */
export function gridCanvas({ n, values, probs, palette = PALETTE }) {
  const canvas = h("canvas", { class: "grid-canvas", width: n, height: n });
  const ctx = canvas.getContext?.("2d");
  if (!ctx) return canvas;
  const img = ctx.createImageData(n, n);
  const rgb = (hex) => [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ];
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) {
      const v = r * n + c;
      const k = ((n - 1 - r) * n + c) * 4;
      let color;
      if (probs) {
        const p = probs[v];
        const a = rgb(palette[1]);
        const bb = rgb(palette[0]);
        color = [
          bb[0] + (a[0] - bb[0]) * p,
          bb[1] + (a[1] - bb[1]) * p,
          bb[2] + (a[2] - bb[2]) * p,
        ];
      } else color = rgb(palette[values[v] % palette.length]);
      img.data[k] = color[0];
      img.data[k + 1] = color[1];
      img.data[k + 2] = color[2];
      img.data[k + 3] = 110;
    }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

// ---------------------------------------------------------------- box plots
/** groups: [{label, values: number[]}]. Draws min, quartiles, median and max, with outliers beyond 1.5 IQR as dots. */
export function boxPlot({ groups, title, yLabel, height = 300 }) {
  const { root, box: b } = frame({ height, title, yLabel, bottom: 56 });
  const stats = groups
    .filter((g) => g.values.length)
    .map((g) => {
      const v = [...g.values].sort((x, y) => x - y);
      const q = (p) => {
        const i = (v.length - 1) * p;
        const lo = Math.floor(i);
        const hi = Math.ceil(i);
        return v[lo] + (v[hi] - v[lo]) * (i - lo);
      };
      const q1 = q(0.25);
      const med = q(0.5);
      const q3 = q(0.75);
      const iqr = q3 - q1;
      const inside = v.filter((x) => x >= q1 - 1.5 * iqr && x <= q3 + 1.5 * iqr);
      return {
        label: g.label,
        n: v.length,
        q1,
        med,
        q3,
        lo: inside[0],
        hi: inside[inside.length - 1],
        outliers: v.filter((x) => x < q1 - 1.5 * iqr || x > q3 + 1.5 * iqr),
      };
    });
  if (!stats.length) {
    root.append(
      svg("text", { x: W / 2, y: height / 2, "text-anchor": "middle" }, "No numeric values"),
    );
    return root;
  }
  const lo = Math.min(...stats.map((s) => Math.min(s.lo, ...s.outliers)));
  const hi = Math.max(...stats.map((s) => Math.max(s.hi, ...s.outliers)));
  const yt = niceTicks(lo, hi, 5);
  const yd = [Math.min(lo, yt[0]), Math.max(hi, yt[yt.length - 1])];
  const { sy } = scales(b, [0, 1], yd);
  axes(root, b, [], yt, { sx: () => 0, sy }, { xCategories: true });
  const slot = (b.x1 - b.x0) / stats.length;
  stats.forEach((s, i) => {
    const cx = b.x0 + slot * (i + 0.5);
    const w = Math.min(60, slot * 0.55);
    const color = colorOf(i);
    root.append(
      svg("line", {
        x1: cx,
        x2: cx,
        y1: sy(s.lo),
        y2: sy(s.hi),
        stroke: color,
        "stroke-width": 1.5,
      }),
      svg("line", {
        x1: cx - w / 4,
        x2: cx + w / 4,
        y1: sy(s.lo),
        y2: sy(s.lo),
        stroke: color,
        "stroke-width": 1.5,
      }),
      svg("line", {
        x1: cx - w / 4,
        x2: cx + w / 4,
        y1: sy(s.hi),
        y2: sy(s.hi),
        stroke: color,
        "stroke-width": 1.5,
      }),
      svg(
        "rect",
        {
          x: cx - w / 2,
          y: sy(s.q3),
          width: w,
          height: Math.max(1, sy(s.q1) - sy(s.q3)),
          fill: color,
          opacity: 0.3,
          stroke: color,
          "stroke-width": 1.5,
          rx: 2,
        },
        svg(
          "title",
          null,
          `${s.label}: n=${s.n}, median ${fmtTick(s.med)}, IQR ${fmtTick(s.q1)} to ${fmtTick(s.q3)}`,
        ),
      ),
      svg("line", {
        x1: cx - w / 2,
        x2: cx + w / 2,
        y1: sy(s.med),
        y2: sy(s.med),
        stroke: "#1f1d2b",
        "stroke-width": 2.2,
      }),
      svg(
        "text",
        { x: cx, y: b.y1 + 16, "text-anchor": "middle", class: "small" },
        String(s.label).slice(0, 12),
      ),
      svg("text", { x: cx, y: b.y1 + 29, "text-anchor": "middle", class: "small" }, `n=${s.n}`),
    );
    for (const o of s.outliers.slice(0, 60))
      root.append(svg("circle", { cx, cy: sy(o), r: 2.4, fill: "none", stroke: color }));
  });
  return root;
}
