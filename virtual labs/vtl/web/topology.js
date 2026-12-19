import { $, esc, api, nav, needLogin } from "./common.js";
nav("topology.html");
const cv = $("#cv"),
  g = cv.getContext("2d"),
  ICON = {
    router: "#1f6feb",
    switch: "#2da44e",
    firewall: "#c62828",
    server: "#8250df",
    pc: "#6e7781",
  };
let nodes = [],
  links = [],
  sel = null,
  selLink = null,
  drag = null,
  seq = {},
  hot = [],
  bridges = new Set();
const example = () => {
  nodes = [
    ["FW1", "firewall", 120, 80],
    ["CORE1", "router", 340, 80],
    ["SW1", "switch", 240, 220],
    ["SW2", "switch", 460, 220],
    ["SRV1", "server", 140, 360],
    ["PC1", "pc", 300, 400],
    ["PC2", "pc", 520, 400],
  ].map(([id, type, x, y]) => ({ id, type, x, y }));
  links = [
    ["FW1", "CORE1"],
    ["CORE1", "SW1"],
    ["CORE1", "SW2"],
    ["SW1", "SW2"],
    ["SW1", "SRV1"],
    ["SW1", "PC1"],
    ["SW2", "PC2"],
  ].map(([a, b]) => ({ a, b, w: 1 }));
  seq = { FW: 1, CORE: 1, SW: 2, SRV: 1, PC: 2 };
  sel = selLink = null;
  hot = [];
  bridges = new Set();
  sync();
  draw();
};
const prefix = { router: "R", switch: "SW", firewall: "FW", server: "SRV", pc: "PC" };
const pos = (id) => nodes.find((n) => n.id === id);
const key = (a, b) => [a, b].sort().join("|");
function sync() {
  const o = nodes.map((n) => `<option>${esc(n.id)}</option>`).join("");
  const f = $("#from").value,
    t = $("#to").value;
  $("#from").innerHTML = o;
  $("#to").innerHTML = o;
  if (nodes.some((n) => n.id === f)) $("#from").value = f;
  if (nodes.length > 1) $("#to").value = nodes.some((n) => n.id === t) ? t : nodes.at(-1).id;
}
function draw() {
  g.clearRect(0, 0, cv.width, cv.height);
  g.lineWidth = 2;
  g.font = "12px system-ui";
  g.textAlign = "center";
  const dark = matchMedia("(prefers-color-scheme: dark)").matches,
    fg = dark ? "#e6e9ee" : "#1b1f24";
  for (const l of links) {
    const a = pos(l.a),
      b = pos(l.b);
    if (!a || !b) continue;
    const k = key(l.a, l.b),
      on = hot.includes(k);
    g.strokeStyle = bridges.has(k) ? "#c62828" : on ? "#f2cc0c" : dark ? "#7d8590" : "#8c959f";
    g.lineWidth = on ? 5 : bridges.has(k) ? 3 : 2;
    g.setLineDash(selLink === l ? [6, 4] : []);
    g.beginPath();
    g.moveTo(a.x, a.y);
    g.lineTo(b.x, b.y);
    g.stroke();
  }
  g.setLineDash([]);
  for (const n of nodes) {
    g.fillStyle = ICON[n.type] || "#888";
    g.strokeStyle = n.spof ? "#f2cc0c" : sel === n.id ? fg : "#0006";
    g.lineWidth = n.spof || sel === n.id ? 4 : 1.5;
    g.beginPath();
    g.roundRect(n.x - 26, n.y - 18, 52, 36, 8);
    g.fill();
    g.stroke();
    g.fillStyle = "#fff";
    g.fillText(n.type.slice(0, 3).toUpperCase(), n.x, n.y + 4);
    g.fillStyle = fg;
    g.fillText(n.id, n.x, n.y + 34);
  }
}
const at = (e) => {
  const r = cv.getBoundingClientRect();
  return {
    x: ((e.clientX - r.left) * cv.width) / r.width,
    y: ((e.clientY - r.top) * cv.height) / r.height,
  };
};
const hit = (p) => nodes.find((n) => Math.abs(n.x - p.x) < 28 && Math.abs(n.y - p.y) < 20);
const segDist = (p, a, b) => {
  const dx = b.x - a.x,
    dy = b.y - a.y,
    t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
};
cv.onpointerdown = (e) => {
  const p = at(e),
    n = hit(p);
  cv.setPointerCapture(e.pointerId);
  if (n) {
    if (e.shiftKey && sel && sel !== n.id) {
      if (!links.some((l) => key(l.a, l.b) === key(sel, n.id)))
        links.push({ a: sel, b: n.id, w: 1 });
    } else {
      sel = n.id;
      selLink = null;
      drag = { n, dx: p.x - n.x, dy: p.y - n.y };
    }
  } else {
    sel = null;
    selLink = links.find((l) => pos(l.a) && pos(l.b) && segDist(p, pos(l.a), pos(l.b)) < 8) || null;
  }
  draw();
};
cv.onpointermove = (e) => {
  if (!drag) return;
  const p = at(e);
  drag.n.x = Math.max(30, Math.min(cv.width - 30, p.x - drag.dx));
  drag.n.y = Math.max(24, Math.min(cv.height - 30, p.y - drag.dy));
  draw();
};
cv.onpointerup = () => {
  drag = null;
};
cv.onkeydown = (e) => {
  if (e.key === "Delete" || e.key === "Backspace") del();
};
function del() {
  if (sel) {
    nodes = nodes.filter((n) => n.id !== sel);
    links = links.filter((l) => l.a !== sel && l.b !== sel);
    sel = null;
  } else if (selLink) {
    links = links.filter((l) => l !== selLink);
    selLink = null;
  }
  hot = [];
  bridges = new Set();
  sync();
  draw();
}
$("#add").onclick = () => {
  const t = $("#type").value,
    p = prefix[t];
  seq[p] = (seq[p] || 0) + 1;
  nodes.push({ id: p + seq[p], type: t, x: 80 + Math.random() * 700, y: 60 + Math.random() * 380 });
  sync();
  draw();
};
$("#del").onclick = del;
$("#load").onclick = example;
$("#clr").onclick = () => {
  nodes = [];
  links = [];
  sel = null;
  hot = [];
  bridges = new Set();
  sync();
  $("#res").innerHTML = "";
  draw();
};
$("#go").onclick = async () => {
  $("#st").textContent = "Analysing…";
  try {
    const r = (
      await api("/services/IPL-109/run", {
        method: "POST",
        body: JSON.stringify({
          input: {
            nodes: nodes.map(({ id, type }) => ({ id, type })),
            links,
            from: $("#from").value,
            to: $("#to").value,
          },
        }),
      })
    ).result;
    bridges = new Set((r.criticalLinks || []).map((s) => s.split("-").sort().join("|")));
    const sp = new Set(r.singlePointsOfFailure);
    nodes.forEach((n) => (n.spof = sp.has(n.id)));
    hot = [];
    const route = r.path?.route;
    if (route) for (let i = 1; i < route.length; i++) hot.push(key(route[i - 1], route[i]));
    draw();
    $("#st").innerHTML = `<span class="ok">${esc(r.redundancy)}</span>`;
    $("#res").innerHTML =
      `<div class="stats"><div class="stat"><b>${r.components}</b>components</div><div class="stat"><b>${r.singlePointsOfFailure.length}</b>single points of failure</div><div class="stat"><b>${r.criticalLinks.length}</b>critical links</div><div class="stat"><b>${r.diameterHops}</b>diameter (hops)</div>${r.path ? `<div class="stat"><b>${r.path.reachable ? r.path.hops : "∞"}</b>hops ${esc(r.path.from)}→${esc(r.path.to)}</div>` : ""}</div><p><b>Red links</b> are critical (their failure splits the network); <b>yellow-outlined devices</b> are single points of failure; the <b>thick yellow path</b> is the shortest route. ${r.path?.route ? "Route: " + esc(r.path.route.join(" → ")) : ""}</p>${r.notes.length ? "<ul>" + r.notes.map((x) => `<li style="cursor:default">${esc(x)}</li>`).join("") + "</ul>" : ""}`;
  } catch (e) {
    $("#st").innerHTML = `<span class="err">${esc(e.message)}</span>`;
  }
};
if (needLogin()) example();
