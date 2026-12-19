// B9-135 client: mounts an annotation overlay on any element that shows one page of a class file.
// window.__lcB9.annotate.mount(container, { materialId, page, layer }) draws visible annotations and lets the user drag a rectangle to add a highlight.
export default async function ({ api }) {
  const H = { authorization: 'Bearer ' + api.token, 'content-type': 'application/json' };
  const NS = 'http://www.w3.org/2000/svg';
  const colour = { trainer: '#d33', class: '#27a', private: '#393' };
  const draw = (svg, list, W, Hh) => {
    svg.replaceChildren();
    for (const a of list) {
      let el;
      if (a.kind === 'highlight') {
        el = document.createElementNS(NS, 'rect');
        el.setAttribute('x', a.rect.x * W);
        el.setAttribute('y', a.rect.y * Hh);
        el.setAttribute('width', a.rect.w * W);
        el.setAttribute('height', a.rect.h * Hh);
        el.setAttribute('fill-opacity', '.25');
      } else if (a.kind === 'note') {
        el = document.createElementNS(NS, 'text');
        el.setAttribute('x', a.rect.x * W);
        el.setAttribute('y', a.rect.y * Hh);
        el.textContent = '● ' + a.text;
        el.setAttribute('font-size', 13);
      } else {
        el = document.createElementNS(NS, 'polyline');
        el.setAttribute('fill', 'none');
        el.setAttribute('points', a.points.map(p => `${p[0] * W},${p[1] * Hh}`).join(' '));
      }
      el.setAttribute('fill', el.getAttribute('fill') ?? colour[a.layer]);
      el.setAttribute('stroke', colour[a.layer]);
      svg.append(el);
    }
  };
  const mount = async (container, { materialId, page = 1, layer = 'private' }) => {
    if (getComputedStyle(container).position === 'static') container.style.position = 'relative';
    const svg = document.createElementNS(NS, 'svg');
    svg.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;cursor:crosshair';
    container.append(svg);
    const load = async () => {
      const r = await fetch(`/api/v1/b9/cap/annotations?materialId=${encodeURIComponent(materialId)}`, {
        headers: H,
      });
      const j = await r.json();
      const b = container.getBoundingClientRect();
      draw(
        svg,
        (j.rows || []).filter(a => a.page === page),
        b.width,
        b.height,
      );
    };
    let start = null;
    svg.addEventListener('pointerdown', e => {
      const b = svg.getBoundingClientRect();
      start = [(e.clientX - b.left) / b.width, (e.clientY - b.top) / b.height];
      svg.setPointerCapture(e.pointerId);
    });
    svg.addEventListener('pointerup', async e => {
      if (!start) return;
      const b = svg.getBoundingClientRect();
      const end = [(e.clientX - b.left) / b.width, (e.clientY - b.top) / b.height];
      const x = Math.min(start[0], end[0]),
        y = Math.min(start[1], end[1]),
        w = Math.abs(end[0] - start[0]),
        h = Math.abs(end[1] - start[1]);
      start = null;
      if (w < 0.01 || h < 0.01) return;
      await fetch('/api/v1/b9/cap/annotations', {
        method: 'POST',
        headers: H,
        body: JSON.stringify({ materialId, page, kind: 'highlight', layer, x, y, w, h }),
      });
      load();
    });
    await load();
    return { reload: load, unmount: () => svg.remove() };
  };
  window.__lcB9 = Object.assign(window.__lcB9 || {}, { annotate: { mount } });
}
