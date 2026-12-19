// Tiny dependency-free SVG chart helpers. Output is rendered by the UI when a result has an `svg` property.
const esc = (s) =>
  String(s).replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
  );
const COL = ["#1f6feb", "#e36209", "#1a7f37", "#8250df", "#c62828", "#0a7e8c"];
const wrap = (w, h, inner, title) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${esc(title || "chart")}" font-family="system-ui,sans-serif" font-size="11">${inner}</svg>`;
const nice = (v) => {
  const p = 10 ** Math.floor(Math.log10(v || 1)),
    n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
};
export function lineChart({ title = "", xs, series, w = 460, h = 240 }) {
  const L = 44,
    R = 10,
    T = 22,
    B = 28,
    all = series.flatMap((s) => s.values).filter(Number.isFinite);
  let lo = Math.min(0, ...all),
    hi = Math.max(...all, 1e-9);
  if (hi === lo) hi = lo + 1;
  hi = lo + nice(hi - lo);
  const X = (i) => L + (xs.length < 2 ? 0 : (i / (xs.length - 1)) * (w - L - R)),
    Y = (v) => T + (1 - (v - lo) / (hi - lo)) * (h - T - B);
  let g = `<text x="${L}" y="14" font-weight="600" fill="currentColor">${esc(title)}</text>`;
  for (let k = 0; k <= 4; k++) {
    const v = lo + ((hi - lo) * k) / 4;
    g += `<line x1="${L}" x2="${w - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="currentColor" opacity=".15"/><text x="${L - 4}" y="${Y(v) + 3}" text-anchor="end" fill="currentColor">${+v.toPrecision(3)}</text>`;
  }
  const step = Math.ceil(xs.length / 8);
  xs.forEach((x, i) => {
    if (i % step === 0)
      g += `<text x="${X(i)}" y="${h - 12}" text-anchor="middle" fill="currentColor">${esc(x)}</text>`;
  });
  series.forEach((s, k) => {
    const pts = s.values
      .map((v, i) => (Number.isFinite(v) ? `${X(i).toFixed(1)},${Y(v).toFixed(1)}` : null))
      .filter(Boolean);
    g += `<polyline fill="none" stroke="${COL[k % COL.length]}" stroke-width="2" points="${pts.join(" ")}"/><text x="${w - R}" y="${14 + k * 0}" dx="${-k * 90}" text-anchor="end" fill="${COL[k % COL.length]}">${esc(s.name || "")}</text>`;
  });
  return wrap(w, h, g, title);
}
export function barChart({ title = "", labels, series, w = 460, h = 240 }) {
  const L = 44,
    R = 10,
    T = 22,
    B = 36,
    all = series.flatMap((s) => s.values),
    hi = nice(Math.max(...all, 1e-9)),
    lo = Math.min(0, ...all),
    n = labels.length,
    bw = (w - L - R) / n,
    Y = (v) => T + (1 - (v - lo) / (hi - lo)) * (h - T - B);
  let g = `<text x="${L}" y="14" font-weight="600" fill="currentColor">${esc(title)}</text>`;
  for (let k = 0; k <= 4; k++) {
    const v = lo + ((hi - lo) * k) / 4;
    g += `<line x1="${L}" x2="${w - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="currentColor" opacity=".15"/><text x="${L - 4}" y="${Y(v) + 3}" text-anchor="end" fill="currentColor">${+v.toPrecision(3)}</text>`;
  }
  labels.forEach((lb, i) => {
    const sw = (bw * 0.8) / series.length;
    series.forEach((s, k) => {
      const v = s.values[i],
        y = Y(Math.max(v, 0)),
        hh = Math.abs(Y(v) - Y(0));
      g += `<rect x="${L + i * bw + bw * 0.1 + k * sw}" y="${y}" width="${sw - 1}" height="${hh}" fill="${COL[k % COL.length]}"><title>${esc(lb)}: ${v}</title></rect>`;
    });
    g += `<text x="${L + i * bw + bw / 2}" y="${h - 20}" text-anchor="middle" fill="currentColor">${esc(String(lb).slice(0, 10))}</text>`;
  });
  if (series.length > 1)
    series.forEach((s, k) => {
      g += `<text x="${w - R}" dx="${-k * 90}" y="14" text-anchor="end" fill="${COL[k % COL.length]}">${esc(s.name || "")}</text>`;
    });
  return wrap(w, h, g, title);
}
export function gantt({ title = "", rows, w = 520 }) {
  const L = 110,
    R = 10,
    T = 22,
    rh = 20,
    h = T + rows.length * rh + 24,
    max = Math.max(...rows.map((r) => r.end), 1),
    X = (v) => L + (v / max) * (w - L - R);
  let g = `<text x="4" y="14" font-weight="600" fill="currentColor">${esc(title)}</text>`;
  rows.forEach((r, i) => {
    const y = T + i * rh;
    g += `<text x="${L - 4}" y="${y + 13}" text-anchor="end" fill="currentColor">${esc(String(r.label).slice(0, 16))}</text><rect x="${X(r.start)}" y="${y + 2}" width="${Math.max(1, X(r.end) - X(r.start))}" height="${rh - 6}" rx="2" fill="${r.critical ? "#c62828" : COL[0]}"><title>${esc(r.label)} ${r.start}→${r.end}</title></rect>`;
  });
  g += `<text x="${L}" y="${h - 6}" fill="currentColor">0</text><text x="${w - R}" y="${h - 6}" text-anchor="end" fill="currentColor">${max}</text>`;
  return wrap(w, h, g, title);
}
export function graphSvg({ title = "", nodes, edges, w = 460, h = 300, highlight = [] }) {
  const n = nodes.length,
    cx = w / 2,
    cy = h / 2 + 8,
    r = Math.min(w, h) / 2 - 40,
    pos = new Map(
      nodes.map((id, i) => [
        id,
        [
          cx + r * Math.cos((2 * Math.PI * i) / n - Math.PI / 2),
          cy + r * Math.sin((2 * Math.PI * i) / n - Math.PI / 2),
        ],
      ]),
    ),
    hl = new Set(highlight.map((p) => [p[0], p[1]].sort().join("|")));
  let g = `<text x="6" y="14" font-weight="600" fill="currentColor">${esc(title)}</text>`;
  for (const e of edges) {
    const a = pos.get(e.a),
      b = pos.get(e.b);
    if (!a || !b) continue;
    const on = hl.has([e.a, e.b].sort().join("|"));
    g += `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="${on ? "#c62828" : "currentColor"}" stroke-width="${on ? 3 : 1.2}" opacity="${on ? 1 : 0.5}"/>`;
    if (e.w !== undefined)
      g += `<text x="${(a[0] + b[0]) / 2}" y="${(a[1] + b[1]) / 2 - 3}" text-anchor="middle" fill="currentColor">${esc(e.w)}</text>`;
  }
  for (const [id, [x, y]] of pos)
    g += `<circle cx="${x}" cy="${y}" r="14" fill="var(--card,#f6f8fa)" stroke="#1f6feb" stroke-width="2"/><text x="${x}" y="${y + 4}" text-anchor="middle" fill="currentColor">${esc(String(id).slice(0, 5))}</text>`;
  return wrap(w, h, g, title);
}
