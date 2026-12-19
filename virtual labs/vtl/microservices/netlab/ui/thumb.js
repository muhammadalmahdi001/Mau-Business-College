// Small static drawings of a topology, used on cards and in dialogs. The live canvas lives in canvas.js.
import { svg } from "./kit.js";
import { isHost, isSwitch } from "./netutil.js";

const FILL = {
  router: "#0a6e8a",
  firewall: "#b42318",
  l3switch: "#5b4bb7",
  switch: "#3d6b8c",
  pc: "#75879a",
  server: "#1f6f4a",
};

export function thumbnail(topology, { width = 260, height = 150 } = {}) {
  const devices = Object.values(topology.devices);
  const root = svg("svg", {
    viewBox: `0 0 ${width} ${height}`,
    width: "100%",
    height,
    role: "img",
    "aria-label": `Topology with ${devices.length} devices`,
  });
  if (!devices.length) return root;
  const xs = devices.map((d) => d.pos.x);
  const ys = devices.map((d) => d.pos.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const pad = 18;
  const sx = maxX > minX ? (width - pad * 2) / (maxX - minX) : 1;
  const sy = maxY > minY ? (height - pad * 2) / (maxY - minY) : 1;
  const k = Math.min(sx, sy);
  const ox = (width - (maxX - minX) * k) / 2;
  const oy = (height - (maxY - minY) * k) / 2;
  const at = (d) => ({ x: ox + (d.pos.x - minX) * k, y: oy + (d.pos.y - minY) * k });
  for (const l of topology.links) {
    const a = topology.devices[l.a.dev];
    const b = topology.devices[l.b.dev];
    if (!a || !b) continue;
    const pa = at(a);
    const pb = at(b);
    root.append(
      svg("line", {
        x1: pa.x,
        y1: pa.y,
        x2: pb.x,
        y2: pb.y,
        stroke: l.up ? "#8a9aab" : "#b42318",
        "stroke-width": 1.6,
        "stroke-dasharray": l.up ? null : "4 3",
      }),
    );
  }
  for (const d of devices) {
    const p = at(d);
    const fill = FILL[d.kind] || "#75879a";
    if (isHost(d))
      root.append(svg("rect", { x: p.x - 5, y: p.y - 4, width: 10, height: 8, rx: 1.5, fill }));
    else if (isSwitch(d))
      root.append(svg("rect", { x: p.x - 7, y: p.y - 4, width: 14, height: 8, rx: 1.5, fill }));
    else root.append(svg("circle", { cx: p.x, cy: p.y, r: 6, fill }));
  }
  return root;
}
