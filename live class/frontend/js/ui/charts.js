// Dependency-free SVG charts: bars, sparkline and donut. Colours come from CSS variables so dark mode just works.
import { svg, h } from '../core/dom.js';

export function barChart(data, { width = 520, height = 180, valueFormat = v => v, amberKeys = [] } = {}) {
  const pad = { l: 34, r: 8, t: 10, b: 30 };
  const max = Math.max(1, ...data.map(d => d.value));
  const bw = (width - pad.l - pad.r) / Math.max(1, data.length);
  const root = svg('svg', {
    class: 'chart',
    viewBox: `0 0 ${width} ${height}`,
    role: 'img',
    'aria-label': 'Bar chart: ' + data.map(d => `${d.label} ${valueFormat(d.value)}`).join(', '),
  });
  for (let i = 0; i <= 4; i++) {
    const y = pad.t + (height - pad.t - pad.b) * (1 - i / 4);
    root.append(
      svg('line', { class: 'grid', x1: pad.l, x2: width - pad.r, y1: y, y2: y }),
      svg('text', { x: pad.l - 6, y: y + 4, 'text-anchor': 'end' }, String(Math.round((max * i) / 4))),
    );
  }
  data.forEach((d, i) => {
    const bh = (height - pad.t - pad.b) * (d.value / max);
    const x = pad.l + i * bw + bw * 0.18;
    root.append(
      svg(
        'rect',
        {
          class: ['bar', amberKeys.includes(d.label) && 'amber'].filter(Boolean).join(' '),
          x,
          y: height - pad.b - bh,
          width: bw * 0.64,
          height: Math.max(1, bh),
          rx: 3,
        },
        svg('title', {}, `${d.label}: ${valueFormat(d.value)}`),
      ),
    );
    root.append(
      svg('text', { x: x + bw * 0.32, y: height - 10, 'text-anchor': 'middle' }, String(d.label).slice(0, 8)),
    );
  });
  return root;
}

export function sparkline(values, { width = 160, height = 40, color = 'var(--green)' } = {}) {
  const root = svg('svg', {
    class: 'chart',
    viewBox: `0 0 ${width} ${height}`,
    width,
    height,
    role: 'img',
    'aria-label': 'Trend: ' + values.join(', '),
  });
  if (values.length < 2) return root;
  const min = Math.min(...values),
    max = Math.max(...values),
    span = max - min || 1;
  const pts = values.map((v, i) => [
    3 + (i * (width - 6)) / (values.length - 1),
    height - 4 - ((v - min) / span) * (height - 8),
  ]);
  root.append(
    svg('polyline', {
      points: pts.map(p => p.join(',')).join(' '),
      fill: 'none',
      stroke: color,
      'stroke-width': 2.5,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    }),
  );
  const last = pts[pts.length - 1];
  root.append(svg('circle', { cx: last[0], cy: last[1], r: 3.5, fill: color }));
  return root;
}

export function donut(parts, { size = 140, label } = {}) {
  const total = parts.reduce((a, p) => a + p.value, 0) || 1;
  const r = 52,
    c = 2 * Math.PI * r;
  const root = svg('svg', {
    class: 'chart',
    viewBox: '0 0 140 140',
    width: size,
    height: size,
    role: 'img',
    'aria-label': (label ? label + ': ' : '') + parts.map(p => `${p.label} ${p.value}`).join(', '),
  });
  root.append(
    svg('circle', { cx: 70, cy: 70, r, fill: 'none', stroke: 'var(--line-soft)', 'stroke-width': 16 }),
  );
  let offset = 0;
  for (const p of parts) {
    const len = (p.value / total) * c;
    root.append(
      svg('circle', {
        cx: 70,
        cy: 70,
        r,
        fill: 'none',
        stroke: p.color,
        'stroke-width': 16,
        'stroke-dasharray': `${len} ${c - len}`,
        'stroke-dashoffset': -offset,
        transform: 'rotate(-90 70 70)',
      }),
    );
    offset += len;
  }
  root.append(
    svg(
      'text',
      { x: 70, y: 76, 'text-anchor': 'middle', style: 'font-size:22px;font-weight:700;fill:var(--ink)' },
      String(total),
    ),
  );
  return root;
}

export function legend(parts) {
  return h(
    'div',
    { class: 'legend' },
    parts.map(p => h('span', {}, h('i', { style: { background: p.color } }), `${p.label} (${p.value})`)),
  );
}

// Horizontal bars for labelled values (used by reports).
export function hbars(rows, { format = v => v, max } = {}) {
  const top = max ?? Math.max(1, ...rows.map(r => r.value));
  return h(
    'div',
    { class: 'report-bars' },
    rows.map(r =>
      h(
        'div',
        { class: 'report-bar' },
        h('span', { class: 'truncate', title: r.label }, r.label),
        h(
          'div',
          { class: 'track', role: 'img', 'aria-label': `${r.label}: ${format(r.value)}` },
          h('div', { class: 'fill', style: { width: Math.min(100, (r.value / top) * 100) + '%' } }),
        ),
        h('span', { class: 'num' }, format(r.value)),
      ),
    ),
  );
}
