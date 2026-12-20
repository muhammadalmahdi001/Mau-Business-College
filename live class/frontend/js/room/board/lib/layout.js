// Tidy layouts for mind maps: a tree of nodes joined by connectors is arranged left to right with even spacing.
// nodes: [{id, w, h}], edges: [{from, to}] (parent -> child). Returns Map id -> {x, y} centre positions.
export function layoutTree(nodes, edges, rootId, { gapX = 70, gapY = 18, origin = [0, 0] } = {}) {
  const byId = new Map(nodes.map(n => [n.id, n]));
  const kids = new Map();
  for (const e of edges)
    if (byId.has(e.from) && byId.has(e.to)) (kids.get(e.from) || kids.set(e.from, []).get(e.from)).push(e.to);
  const seen = new Set();
  const height = id => {
    if (seen.has(id)) return 0;
    seen.add(id);
    const ks = (kids.get(id) || []).filter(k => !seen.has(k));
    const own = byId.get(id).h;
    if (!ks.length) return own;
    const sum = ks.reduce((s, k) => s + height(k), 0) + gapY * (ks.length - 1);
    return Math.max(own, sum);
  };
  const hcache = new Map();
  const H = id => {
    if (hcache.has(id)) return hcache.get(id);
    const ks = kids.get(id) || [];
    const own = byId.get(id).h;
    const v = ks.length ? Math.max(own, ks.reduce((s, k) => s + H(k), 0) + gapY * (ks.length - 1)) : own;
    hcache.set(id, v);
    return v;
  };
  void height;
  const out = new Map();
  const place = (id, x, top, depth) => {
    if (out.has(id) || depth > 60) return;
    const n = byId.get(id),
      total = H(id);
    out.set(id, { x: x + n.w / 2, y: top + total / 2 });
    let cy = top;
    for (const k of kids.get(id) || []) {
      place(k, x + n.w + gapX, cy, depth + 1);
      cy += H(k) + gapY;
    }
  };
  const root = byId.get(rootId);
  if (!root) return out;
  place(rootId, origin[0] - root.w / 2, origin[1] - H(rootId) / 2, 0);
  return out;
}
