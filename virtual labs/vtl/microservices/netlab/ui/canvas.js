// The topology canvas: pan and zoom, drag devices, cable devices together, place new devices, and play back packet traces.
import { svg, h, dialog, field, attempt, post, patch, fmt, toast } from "./kit.js";
import {
  shortIf,
  freeInterfaces,
  primaryAddress,
  isHost,
  isSwitch,
  KIND_LABEL,
  nextDeviceId,
} from "./netutil.js";

const NODE_W = 76;
const NODE_H = 50;
const GRID = 20;

// Device glyphs, drawn inside a 76x50 body centred on (0,0).
const GLYPHS = {
  router: () => [
    svg("circle", { cx: 0, cy: -1, r: 15, class: "glyph" }),
    svg("path", {
      class: "glyph",
      d: "M-9 -1h18M5 -5l4 4-4 4M-5 -5l-4 4 4 4M0 -10v18M-4 -6l4-4 4 4M-4 4l4 4 4-4",
    }),
  ],
  switch: () => [
    svg("rect", { x: -22, y: -12, width: 44, height: 22, rx: 3, class: "glyph" }),
    svg("path", { class: "glyph", d: "M-15 -5h26M7 -8l4 3-4 3M15 3H-11M-7 0l-4 3 4 3" }),
  ],
  l3switch: () => [
    svg("rect", { x: -22, y: -12, width: 44, height: 22, rx: 3, class: "glyph" }),
    svg("path", { class: "glyph", d: "M-15 -5h26M7 -8l4 3-4 3M15 3H-11M-7 0l-4 3 4 3" }),
    svg(
      "text",
      { x: 0, y: 20, "text-anchor": "middle", style: "font:700 9px var(--mono);fill:var(--ink-2)" },
      "L3",
    ),
  ],
  pc: () => [
    svg("rect", { x: -15, y: -15, width: 30, height: 20, rx: 2, class: "glyph" }),
    svg("path", { class: "glyph", d: "M-8 12h16M0 5v7" }),
  ],
  server: () => [
    svg("rect", { x: -14, y: -16, width: 28, height: 10, rx: 2, class: "glyph" }),
    svg("rect", { x: -14, y: -4, width: 28, height: 10, rx: 2, class: "glyph" }),
    svg("path", { class: "glyph", d: "M-9 -11h.01M-9 1h.01M4 -11h6M4 1h6M-14 11h28" }),
  ],
  firewall: () => [
    svg("rect", { x: -17, y: -15, width: 34, height: 26, rx: 2, class: "glyph" }),
    svg("path", { class: "glyph", d: "M-17 -6h34M-17 3h34M-5 -15v9M7 -6v9M-5 3v8" }),
  ],
};

export function createCanvas(ctx) {
  const root = svg("svg", {
    class: "topo",
    tabindex: 0,
    role: "application",
    "aria-label": "Network topology canvas",
  });
  const defs = svg(
    "defs",
    null,
    svg(
      "pattern",
      { id: "grid", width: GRID, height: GRID, patternUnits: "userSpaceOnUse" },
      svg("path", {
        d: `M ${GRID} 0 L 0 0 0 ${GRID}`,
        fill: "none",
        stroke: "#d8dfe6",
        "stroke-width": 1,
      }),
    ),
  );
  const world = svg("g", { class: "world" });
  const gridRect = svg("rect", {
    x: -5000,
    y: -5000,
    width: 10000,
    height: 10000,
    fill: "url(#grid)",
  });
  const linkLayer = svg("g", { class: "links" });
  const labelLayer = svg("g", { class: "labels" });
  const nodeLayer = svg("g", { class: "nodes" });
  const overlayLayer = svg("g", { class: "overlay" });
  world.append(gridRect, linkLayer, labelLayer, nodeLayer, overlayLayer);
  root.append(defs, world);

  const view = { x: 0, y: 0, k: 1 };
  const local = {
    pos: {},
    labels: true,
    linkNotes: {},
    nodeNotes: {},
    path: null,
    rubber: null,
    player: null,
  };
  let didFit = false;

  const applyView = () =>
    world.setAttribute("transform", `translate(${view.x} ${view.y}) scale(${view.k})`);
  const toWorld = (evt) => {
    const r = root.getBoundingClientRect();
    return {
      x: (evt.clientX - r.left - view.x) / view.k,
      y: (evt.clientY - r.top - view.y) / view.k,
    };
  };
  const posOf = (d) => local.pos[d.id] || d.pos;

  function fit() {
    const t = ctx.topology();
    const devs = Object.values(t.devices);
    const r = root.getBoundingClientRect();
    if (!devs.length || !r.width) {
      view.x = r.width / 2 || 300;
      view.y = r.height / 2 || 200;
      view.k = 1;
      applyView();
      return;
    }
    const xs = devs.map((d) => posOf(d).x);
    const ys = devs.map((d) => posOf(d).y);
    const minX = Math.min(...xs) - 90;
    const maxX = Math.max(...xs) + 90;
    const minY = Math.min(...ys) - 80;
    const maxY = Math.max(...ys) + 100;
    view.k = Math.min(
      1.6,
      Math.max(0.3, Math.min(r.width / (maxX - minX), r.height / (maxY - minY))),
    );
    view.x = (r.width - (maxX - minX) * view.k) / 2 - minX * view.k;
    view.y = (r.height - (maxY - minY) * view.k) / 2 - minY * view.k;
    applyView();
  }

  function zoomBy(factor, cx, cy) {
    const r = root.getBoundingClientRect();
    const px = cx ?? r.width / 2;
    const py = cy ?? r.height / 2;
    const k = Math.min(3, Math.max(0.2, view.k * factor));
    view.x = px - ((px - view.x) / view.k) * k;
    view.y = py - ((py - view.y) / view.k) * k;
    view.k = k;
    applyView();
  }

  // ---------------------------------------------------------------- drawing
  function linkGeometry(t, l, index, total) {
    const a = t.devices[l.a.dev];
    const b = t.devices[l.b.dev];
    const pa = posOf(a);
    const pb = posOf(b);
    const dx = pb.x - pa.x;
    const dy = pb.y - pa.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    const spread = total > 1 ? (index - (total - 1) / 2) * 22 : 0;
    const mx = (pa.x + pb.x) / 2 + nx * spread;
    const my = (pa.y + pb.y) / 2 + ny * spread;
    return {
      pa,
      pb,
      dx,
      dy,
      len,
      mx,
      my,
      path:
        total > 1
          ? `M${pa.x},${pa.y} Q${mx + nx * spread},${my + ny * spread} ${pb.x},${pb.y}`
          : `M${pa.x},${pa.y} L${pb.x},${pb.y}`,
      nx,
      ny,
    };
  }

  function endLabelPos(g, fromA) {
    const t = 0.22;
    const bx = fromA ? g.pa.x : g.pb.x;
    const by = fromA ? g.pa.y : g.pb.y;
    const tx = fromA ? g.mx : g.mx;
    const ty = fromA ? g.my : g.my;
    const d = Math.hypot(tx - bx, ty - by) || 1;
    const off = Math.min(58, d * 0.45);
    return {
      x: bx + ((tx - bx) / d) * off + g.nx * 9,
      y: by + ((ty - by) / d) * off + g.ny * 9 + 3,
      t,
    };
  }

  function linkClass(t, l) {
    const a = t.devices[l.a.dev].interfaces[l.a.ifc];
    const b = t.devices[l.b.dev].interfaces[l.b.ifc];
    const adminDown = a?.shutdown || b?.shutdown;
    const cls = ["link"];
    if (!l.up || adminDown) cls.push("down");
    else if (l.lossPct > 0) cls.push("lossy");
    if (ctx.selection()?.type === "link" && ctx.selection().id === l.id) cls.push("sel");
    return cls.join(" ");
  }

  function draw() {
    const t = ctx.topology();
    if (!t) return;
    linkLayer.replaceChildren();
    labelLayer.replaceChildren();
    nodeLayer.replaceChildren();
    overlayLayer.replaceChildren();
    const sel = ctx.selection();
    const pairCount = {};
    const pairIndex = {};
    for (const l of t.links) {
      const key = [l.a.dev, l.b.dev].sort().join("|");
      pairCount[key] = (pairCount[key] || 0) + 1;
    }
    for (const l of t.links) {
      if (!t.devices[l.a.dev] || !t.devices[l.b.dev]) continue;
      const key = [l.a.dev, l.b.dev].sort().join("|");
      const idx = pairIndex[key] || 0;
      pairIndex[key] = idx + 1;
      const g = linkGeometry(t, l, idx, pairCount[key]);
      const note = local.linkNotes[l.id];
      const onPath = local.path && local.path.links.has(l.id);
      const line = svg("path", {
        class: linkClass(t, l),
        d: g.path,
        style: note?.color
          ? `stroke:${note.color};stroke-width:${note.width || 4}`
          : onPath
            ? "stroke:var(--signal);stroke-width:5"
            : null,
      });
      const hit = svg("path", {
        class: "link hit",
        d: g.path,
        onclick: (e) => {
          e.stopPropagation();
          ctx.select({ type: "link", id: l.id });
        },
      });
      hit.append(
        svg(
          "title",
          null,
          `${l.id}: ${l.a.dev} ${l.a.ifc} to ${l.b.dev} ${l.b.ifc}\n${l.up ? "up" : "down"}, ${fmt.mbps(l.bandwidthMbps)}, ${l.delayMs} ms, ${l.lossPct}% loss`,
        ),
      );
      linkLayer.append(line, hit);
      if (local.labels) {
        for (const [fromA, end] of [
          [true, l.a],
          [false, l.b],
        ]) {
          const p = endLabelPos(g, fromA);
          labelLayer.append(
            svg(
              "text",
              { class: "ifc-label", x: p.x, y: p.y, "text-anchor": "middle" },
              shortIf(end.ifc),
            ),
          );
        }
      }
      if (note?.text) {
        labelLayer.append(
          svg("rect", {
            class: "badge-bg",
            x: g.mx - 4 - note.text.length * 3.1,
            y: g.my - 10,
            width: note.text.length * 6.2 + 8,
            height: 18,
            rx: 9,
          }),
          svg(
            "text",
            {
              x: g.mx,
              y: g.my + 3,
              "text-anchor": "middle",
              style: "font:600 10.5px var(--mono);fill:var(--ink)",
            },
            note.text,
          ),
        );
      } else if (sel?.type === "link" && sel.id === l.id) {
        const txt = `${l.id} ${fmt.mbps(l.bandwidthMbps)}`;
        labelLayer.append(
          svg("rect", {
            class: "badge-bg",
            x: g.mx - txt.length * 3.1 - 4,
            y: g.my - 28,
            width: txt.length * 6.2 + 8,
            height: 18,
            rx: 9,
          }),
          svg(
            "text",
            {
              x: g.mx,
              y: g.my - 15,
              "text-anchor": "middle",
              style: "font:600 10.5px var(--mono)",
            },
            txt,
          ),
        );
      }
    }
    for (const d of Object.values(t.devices)) nodeLayer.append(drawNode(d, sel));
    if (local.rubber)
      overlayLayer.append(
        svg("line", {
          class: "rubber",
          x1: local.rubber.x1,
          y1: local.rubber.y1,
          x2: local.rubber.x2,
          y2: local.rubber.y2,
        }),
      );
    root.classList.toggle("connecting", ctx.mode() === "cable");
  }

  function drawNode(d, sel) {
    const p = posOf(d);
    const classes = ["node"];
    if (sel?.type === "device" && sel.id === d.id) classes.push("sel");
    if (ctx.cableFrom() === d.id) classes.push("from");
    const g = svg("g", {
      class: classes.join(" "),
      transform: `translate(${p.x} ${p.y})`,
      dataset: undefined,
    });
    g.dataset.id = d.id;
    g.append(
      svg("rect", {
        class: "body",
        x: -NODE_W / 2,
        y: -NODE_H / 2,
        width: NODE_W,
        height: NODE_H,
        rx: 8,
      }),
    );
    g.append(...(GLYPHS[d.kind] || GLYPHS.pc)());
    g.append(svg("text", { class: "name", x: 0, y: NODE_H / 2 + 15 }, d.id));
    const addr = primaryAddress(d);
    if (addr) g.append(svg("text", { class: "addr", x: 0, y: NODE_H / 2 + 28 }, addr));
    const note = local.nodeNotes[d.id];
    if (note) {
      g.append(
        svg("rect", {
          class: "badge-bg",
          x: NODE_W / 2 - 14,
          y: -NODE_H / 2 - 9,
          width: 26 + String(note).length * 4,
          height: 17,
          rx: 8,
        }),
        svg(
          "text",
          {
            x: NODE_W / 2 - 8,
            y: -NODE_H / 2 + 3,
            style: "font:600 10px var(--mono);fill:var(--down)",
          },
          note,
        ),
      );
    }
    if (local.path?.devices.has(d.id))
      g.append(
        svg("rect", {
          x: -NODE_W / 2 - 4,
          y: -NODE_H / 2 - 4,
          width: NODE_W + 8,
          height: NODE_H + 8,
          rx: 11,
          fill: "none",
          stroke: "var(--signal)",
          "stroke-width": 2,
          "stroke-dasharray": "5 3",
        }),
      );
    g.append(svg("title", null, `${d.id} (${KIND_LABEL[d.kind] || d.kind})`));
    return g;
  }

  // ---------------------------------------------------------------- pointer handling
  let drag = null;
  root.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    const nodeEl = e.target.closest(".node");
    const w = toWorld(e);
    if (ctx.mode() === "place" && !nodeEl) {
      e.preventDefault();
      placeDevice(w);
      return;
    }
    if (nodeEl) {
      const id = nodeEl.dataset.id;
      if (ctx.mode() === "cable") {
        e.preventDefault();
        handleCableClick(id);
        return;
      }
      const dev = ctx.topology().devices[id];
      drag = {
        kind: "node",
        id,
        startX: e.clientX,
        startY: e.clientY,
        orig: { ...posOf(dev) },
        moved: false,
      };
      root.setPointerCapture?.(e.pointerId);
      ctx.select({ type: "device", id });
      return;
    }
    drag = {
      kind: "pan",
      startX: e.clientX,
      startY: e.clientY,
      vx: view.x,
      vy: view.y,
      moved: false,
    };
    root.classList.add("panning");
    root.setPointerCapture?.(e.pointerId);
  });

  root.addEventListener("pointermove", (e) => {
    if (ctx.mode() === "cable" && ctx.cableFrom()) {
      const t = ctx.topology();
      const from = t.devices[ctx.cableFrom()];
      if (from) {
        const p = posOf(from);
        const w = toWorld(e);
        local.rubber = { x1: p.x, y1: p.y, x2: w.x, y2: w.y };
        draw();
      }
    }
    if (!drag) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) < 3) return;
    drag.moved = true;
    if (drag.kind === "pan") {
      view.x = drag.vx + dx;
      view.y = drag.vy + dy;
      applyView();
      return;
    }
    let nx = drag.orig.x + dx / view.k;
    let ny = drag.orig.y + dy / view.k;
    if (!e.altKey) {
      nx = Math.round(nx / 10) * 10;
      ny = Math.round(ny / 10) * 10;
    }
    local.pos[drag.id] = { x: nx, y: ny };
    draw();
  });

  root.addEventListener("pointerup", async (e) => {
    if (!drag) return;
    const d = drag;
    drag = null;
    root.classList.remove("panning");
    try {
      root.releasePointerCapture?.(e.pointerId);
    } catch {
      /* not captured */
    }
    if (d.kind === "node" && d.moved) {
      const p = local.pos[d.id];
      const ok = await attempt(
        () =>
          patch(`/projects/${ctx.projectId()}/devices/${encodeURIComponent(d.id)}`, {
            x: p.x,
            y: p.y,
          }),
        { quiet: false },
      );
      delete local.pos[d.id];
      await ctx.refresh({ quiet: true });
      if (!ok) draw();
    } else if (d.kind === "pan" && !d.moved) {
      ctx.select(null);
    }
  });

  root.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      const r = root.getBoundingClientRect();
      zoomBy(e.deltaY < 0 ? 1.12 : 1 / 1.12, e.clientX - r.left, e.clientY - r.top);
    },
    { passive: false },
  );

  root.addEventListener("dblclick", (e) => {
    const nodeEl = e.target.closest(".node");
    if (nodeEl) ctx.openTerminal(nodeEl.dataset.id);
  });

  root.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      ctx.setMode("select");
      ctx.cancelCable();
      local.rubber = null;
      draw();
    }
    if (e.key === "+" || e.key === "=") zoomBy(1.15);
    if (e.key === "-") zoomBy(1 / 1.15);
    if (e.key === "0") fit();
    const step = 30;
    if (e.key === "ArrowLeft") {
      view.x += step;
      applyView();
    }
    if (e.key === "ArrowRight") {
      view.x -= step;
      applyView();
    }
    if (e.key === "ArrowUp") {
      view.y += step;
      applyView();
    }
    if (e.key === "ArrowDown") {
      view.y -= step;
      applyView();
    }
  });

  // ---------------------------------------------------------------- placing and cabling
  async function placeDevice(w) {
    const kind = ctx.placeKind();
    const t = ctx.topology();
    const suggested = nextDeviceId(t, kind);
    const x = Math.round(w.x / 10) * 10;
    const y = Math.round(w.y / 10) * 10;
    const res = await attempt(
      () => post(`/projects/${ctx.projectId()}/devices`, { kind, name: suggested, x, y }),
      { ok: `${KIND_LABEL[kind]} ${suggested} added` },
    );
    ctx.setMode("select");
    if (res) {
      await ctx.refresh({ quiet: true });
      ctx.select({ type: "device", id: res.id });
    }
  }

  function handleCableClick(id) {
    const from = ctx.cableFrom();
    if (!from) {
      ctx.setCableFrom(id);
      local.rubber = null;
      draw();
      return;
    }
    if (from === id) {
      ctx.cancelCable();
      draw();
      return;
    }
    ctx.cancelCable();
    local.rubber = null;
    cableDialog(from, id);
    draw();
  }

  function cableDialog(aId, bId) {
    const t = ctx.topology();
    const free = (id) => freeInterfaces(t, id);
    const fa = free(aId);
    const fb = free(bId);
    if (!fa.length || !fb.length) {
      toast(
        `${!fa.length ? aId : bId} has no free ports. Remove a cable or add another device first.`,
        "err",
      );
      return;
    }
    const sa = field(`${aId} port`, {
      type: "select",
      options: fa.map((i) => [i.name, `${i.name}${i.description ? ` (${i.description})` : ""}`]),
    });
    const sb = field(`${bId} port`, {
      type: "select",
      options: fb.map((i) => [i.name, `${i.name}${i.description ? ` (${i.description})` : ""}`]),
    });
    const delay = field("Delay (ms)", { type: "number", value: 0.1, min: 0, step: 0.1 });
    const loss = field("Loss (%)", { type: "number", value: 0, min: 0, max: 100, step: 0.1 });
    const bw = field("Bandwidth (Mbps)", { type: "number", value: 1000, min: 1 });
    dialog({
      title: `Cable ${aId} to ${bId}`,
      content: h(
        "div",
        { class: "form-stack" },
        h("div", { class: "form-grid two" }, sa.node, sb.node),
        h("div", { class: "form-grid" }, delay.node, loss.node, bw.node),
        h(
          "p",
          { class: "hint" },
          "Ports are the ones with no cable yet. Speed and duplex negotiate from the two ends.",
        ),
      ),
      buttons: [
        { label: "Cancel" },
        {
          label: "Connect",
          kind: "primary",
          onClick: async () => {
            const body = {
              a: aId,
              aIfc: sa.get(),
              b: bId,
              bIfc: sb.get(),
              delayMs: delay.get() ?? 0.1,
              lossPct: loss.get() ?? 0,
              bandwidthMbps: bw.get() ?? 1000,
            };
            const res = await attempt(() => post(`/projects/${ctx.projectId()}/links`, body), {
              ok: "Cable connected",
            });
            if (!res) return false;
            ctx.setMode("select");
            await ctx.refresh({ quiet: true });
            return true;
          },
        },
      ],
    });
  }

  // ---------------------------------------------------------------- packet playback
  /** Animate trace events. Each tx event sends a dot from the device across the cable on that interface. */
  function play(trace, { speed = 1, onStep, onDone } = {}) {
    stop();
    const t = ctx.topology();
    const steps = [];
    trace.forEach((ev, index) => {
      if (ev.kind === "tx" && ev.ifc) {
        const link = t.links.find(
          (l) =>
            (l.a.dev === ev.dev && l.a.ifc === ev.ifc) ||
            (l.b.dev === ev.dev && l.b.ifc === ev.ifc),
        );
        if (link)
          steps.push({
            index,
            type: "tx",
            from: ev.dev,
            to: link.a.dev === ev.dev ? link.b.dev : link.a.dev,
            proto: ev.proto,
          });
      } else if (ev.kind === "drop") steps.push({ index, type: "drop", dev: ev.dev });
    });
    const player = { steps, i: 0, timer: null, stopped: false };
    local.player = player;
    const next = () => {
      if (player.stopped) return;
      if (player.i >= steps.length) {
        onDone?.();
        setTimeout(() => {
          if (local.player === player) {
            overlayLayer.replaceChildren();
            local.nodeNotes = {};
            draw();
          }
        }, 700);
        return;
      }
      const s = steps[player.i++];
      onStep?.(s.index);
      const dur = 320 / speed;
      if (s.type === "drop") {
        local.nodeNotes[s.dev] = "drop";
        draw();
        player.timer = setTimeout(next, dur);
        return;
      }
      const a = t.devices[s.from];
      const b = t.devices[s.to];
      if (!a || !b) {
        next();
        return;
      }
      const pa = posOf(a);
      const pb = posOf(b);
      const dot = svg("circle", { class: "pkt", r: 6, cx: pa.x, cy: pa.y });
      overlayLayer.append(dot);
      const start = performance.now();
      const tick = (now) => {
        if (player.stopped) {
          dot.remove();
          return;
        }
        const f = Math.min(1, (now - start) / dur);
        dot.setAttribute("cx", pa.x + (pb.x - pa.x) * f);
        dot.setAttribute("cy", pa.y + (pb.y - pa.y) * f);
        if (f < 1) requestAnimationFrame(tick);
        else {
          dot.remove();
          next();
        }
      };
      requestAnimationFrame(tick);
    };
    next();
    return player;
  }

  function stop() {
    if (local.player) {
      local.player.stopped = true;
      clearTimeout(local.player.timer);
      local.player = null;
    }
    overlayLayer.replaceChildren();
    local.nodeNotes = {};
  }

  // ---------------------------------------------------------------- annotations from analysis screens
  function setLinkNotes(notes) {
    local.linkNotes = notes || {};
    draw();
  }
  function setNodeNotes(notes) {
    local.nodeNotes = notes || {};
    draw();
  }
  function setPath(devices, links) {
    local.path = devices ? { devices: new Set(devices), links: new Set(links || []) } : null;
    draw();
  }
  function setLabels(on) {
    local.labels = on;
    draw();
  }

  function redraw() {
    draw();
    if (!didFit && root.getBoundingClientRect().width) {
      didFit = true;
      fit();
    }
  }

  const ro = new ResizeObserver(() => {
    if (!didFit && root.getBoundingClientRect().width) {
      didFit = true;
      fit();
      draw();
    }
  });
  ro.observe(root);
  applyView();

  return {
    node: root,
    redraw,
    fit,
    zoomBy,
    play,
    stop,
    setLinkNotes,
    setNodeNotes,
    setPath,
    setLabels,
    labelsOn: () => local.labels,
    destroy: () => {
      stop();
      ro.disconnect();
    },
    isHostKind: isHost,
    isSwitchKind: isSwitch,
  };
}
