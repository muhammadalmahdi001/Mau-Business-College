// The three exercises that deserve their own screen: the network designer, the timetable and the exam seating plan.
// They plug into the same exercise page as everything else: `input` replaces the generic form, `result` replaces the generic result.
import { html, raw, $, $$ } from "./html.js";
import { humanize, fmtNumber } from "./labels.js";
import { renderResult, inlineValue, recordsTable, filterText } from "./results.js";
import { notice, stat } from "./ui.js";

const SVGNS = "http://www.w3.org/2000/svg";
const sv = (name, attrs = {}, text) => {
  const e = document.createElementNS(SVGNS, name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text != null) e.textContent = text;
  return e;
};

/* ------------------------------------------------------------------ network designer */
const TYPES = {
  router: "Router",
  switch: "Switch",
  firewall: "Firewall",
  server: "Server",
  pc: "Computer",
};
const PREFIX = { router: "R", switch: "SW", firewall: "FW", server: "SRV", pc: "PC" };
const KNOWN = {
  FW1: [120, 70],
  CORE1: [330, 70],
  SW1: [230, 200],
  SW2: [450, 200],
  SRV1: [130, 330],
  PC1: [300, 350],
  PC2: [520, 350],
};
const W = 760,
  H = 420,
  key = (a, b) => [a, b].sort().join("|");

export function topologyEditor(ex, initial = {}) {
  const def = Object.fromEntries(ex.fields.map((f) => [f.name, f.default]));
  const layout = (list) =>
    list.map((n, i, all) => {
      const k = KNOWN[n.id];
      const a = (2 * Math.PI * i) / all.length - Math.PI / 2;
      return {
        id: n.id,
        type: n.type,
        x: n.x ?? (k ? k[0] : W / 2 + 260 * Math.cos(a)),
        y: n.y ?? (k ? k[1] : H / 2 + 150 * Math.sin(a)),
      };
    });
  const example = () => ({
    nodes: layout(def.nodes),
    links: def.links.map((l) => ({ a: l.a, b: l.b, w: l.w ?? 1 })),
  });
  let { nodes, links } = initial.nodes
    ? {
        nodes: layout(initial.nodes),
        links: initial.links.map((l) => ({ a: l.a, b: l.b, w: l.w ?? 1 })),
      }
    : example();
  let root,
    svg,
    gl,
    gn,
    selNode = null,
    selLink = null,
    drag = null,
    hot = new Set(),
    bridges = new Set(),
    spof = new Set();
  const sel = (n) => $(n, root);
  const options = () =>
    nodes
      .map(
        (n) =>
          `<option value="${n.id.replace(/"/g, "&quot;")}">${n.id.replace(/</g, "&lt;")}</option>`,
      )
      .join("");
  function syncSelects() {
    for (const s of ["[data-from]", "[data-to]", "[data-ca]", "[data-cb]"]) {
      const el = sel(s),
        cur = el.value;
      el.innerHTML = options();
      if (nodes.some((n) => n.id === cur)) el.value = cur;
    }
    if (nodes.length > 1) {
      if (sel("[data-to]").value === sel("[data-from]").value)
        sel("[data-to]").selectedIndex = nodes.length - 1;
      if (sel("[data-cb]").value === sel("[data-ca]").value)
        sel("[data-cb]").selectedIndex = nodes.length - 1;
    }
    sel("[data-remove]").disabled = !(selNode || selLink);
  }
  const at = (e) => {
    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const p = pt.matrixTransform(svg.getScreenCTM().inverse());
    return { x: p.x, y: p.y };
  };
  const pos = (id) => nodes.find((n) => n.id === id);
  function draw() {
    gl.replaceChildren();
    gn.replaceChildren();
    links.forEach((l, i) => {
      const a = pos(l.a),
        b = pos(l.b);
      if (!a || !b) return;
      const k = key(l.a, l.b),
        cls = [
          "topo-link",
          bridges.has(k) ? "critical" : "",
          hot.has(k) ? "route" : "",
          selLink === i ? "selected" : "",
        ]
          .join(" ")
          .trim();
      const g = sv("g", { "data-link": i });
      g.append(
        sv("line", { class: "topo-hit", x1: a.x, y1: a.y, x2: b.x, y2: b.y }),
        sv("line", { class: cls, x1: a.x, y1: a.y, x2: b.x, y2: b.y }),
      );
      gl.append(g);
    });
    for (const n of nodes) {
      const g = sv("g", {
        class: `topo-node type-${n.type}${selNode === n.id ? " selected" : ""}${spof.has(n.id) ? " spof" : ""}`,
        transform: `translate(${n.x} ${n.y})`,
        tabindex: 0,
        role: "button",
        "aria-label": `${TYPES[n.type] || n.type} ${n.id}${spof.has(n.id) ? ", single point of failure" : ""}${selNode === n.id ? ", selected" : ""}`,
        "data-node": n.id,
      });
      const label = sv("text", { class: "topo-label" }),
        t1 = sv("tspan", { class: "topo-type", x: 0, y: -3 }, TYPES[n.type] || n.type),
        t2 = sv("tspan", { class: "topo-id", x: 0, y: 12 }, n.id);
      label.append(t1, document.createTextNode(" "), t2);
      g.append(sv("rect", { x: -30, y: -19, width: 60, height: 38, rx: 8 }), label);
      gn.append(g);
    }
    syncSelects();
  }
  const clearMarks = () => {
    hot = new Set();
    bridges = new Set();
    spof = new Set();
  };
  function remove() {
    if (selNode) {
      nodes = nodes.filter((n) => n.id !== selNode);
      links = links.filter((l) => l.a !== selNode && l.b !== selNode);
      selNode = null;
    } else if (selLink !== null) {
      links.splice(selLink, 1);
      selLink = null;
    }
    clearMarks();
    draw();
  }
  function connect(a, b) {
    if (!a || !b || a === b || links.some((l) => key(l.a, l.b) === key(a, b))) return false;
    links.push({ a, b, w: 1 });
    clearMarks();
    draw();
    return true;
  }
  return {
    markup: html`<div class="topology">
      <div class="topo-toolbar actions" role="group" aria-label="Network tools">
        <label class="inline-label"
          >Device type
          <select data-type>
            ${Object.entries(TYPES).map(([k, v]) => html`<option value="${k}">${v}</option>`)}
          </select></label
        ><button type="button" class="btn" data-add>Add device</button
        ><button type="button" class="btn" data-remove disabled>Remove selected</button
        ><button type="button" class="btn btn-quiet" data-example>Use the example network</button
        ><button type="button" class="btn btn-quiet" data-clear>Clear all</button>
      </div>
      <svg
        class="topo-canvas"
        viewBox="0 0 ${W} ${H}"
        role="group"
        aria-label="Network diagram. Drag a device to move it; arrow keys nudge the selected device."
      >
        <g data-links></g>
        <g data-nodes></g>
      </svg>
      <p class="hint">
        Drag a device to move it. To join two devices, select one and hold Shift while clicking the
        other, or use the boxes below.
      </p>
      <div class="inline-form">
        <div class="field">
          <label for="tp-a">Join</label
          ><select id="tp-a" data-ca></select>
        </div>
        <div class="field">
          <label for="tp-b">to</label
          ><select id="tp-b" data-cb></select>
        </div>
        <button type="button" class="btn" data-connect>Join devices</button>
      </div>
      <div class="inline-form">
        <div class="field">
          <label for="tp-f">Find the route from</label
          ><select id="tp-f" data-from></select>
        </div>
        <div class="field">
          <label for="tp-t">to</label
          ><select id="tp-t" data-to></select>
        </div>
      </div>
      <p class="field-error" data-topo-error role="alert" hidden></p>
    </div>`,
    bind(r) {
      root = r;
      svg = sel("svg");
      gl = sel("[data-links]");
      gn = sel("[data-nodes]");
      const f0 = initial.from ?? def.from,
        t0 = initial.to ?? def.to;
      draw();
      if (nodes.some((n) => n.id === f0)) sel("[data-from]").value = f0;
      if (nodes.some((n) => n.id === t0)) sel("[data-to]").value = t0;
      svg.addEventListener("pointerdown", (e) => {
        const ng = e.target.closest("[data-node]"),
          lg = e.target.closest("[data-link]"),
          p = at(e);
        if (ng) {
          const n = pos(ng.dataset.node);
          if (e.shiftKey && selNode && selNode !== n.id) {
            connect(selNode, n.id);
            return;
          }
          selNode = n.id;
          selLink = null;
          drag = { n, dx: p.x - n.x, dy: p.y - n.y };
          svg.setPointerCapture(e.pointerId);
          draw();
          $(`[data-node="${CSS.escape(n.id)}"]`, svg)?.focus();
        } else if (lg) {
          selLink = Number(lg.dataset.link);
          selNode = null;
          draw();
        } else {
          selNode = null;
          selLink = null;
          draw();
        }
      });
      svg.addEventListener("pointermove", (e) => {
        if (!drag) return;
        const p = at(e);
        drag.n.x = Math.max(34, Math.min(W - 34, p.x - drag.dx));
        drag.n.y = Math.max(26, Math.min(H - 26, p.y - drag.dy));
        const g = $(`[data-node="${CSS.escape(drag.n.id)}"]`, svg);
        g.setAttribute("transform", `translate(${drag.n.x} ${drag.n.y})`);
        $$("[data-link]", svg).forEach((lg) => {
          const l = links[Number(lg.dataset.link)],
            a = pos(l.a),
            b = pos(l.b);
          $$("line", lg).forEach((ln) => {
            ln.setAttribute("x1", a.x);
            ln.setAttribute("y1", a.y);
            ln.setAttribute("x2", b.x);
            ln.setAttribute("y2", b.y);
          });
        });
      });
      const stop = () => {
        drag = null;
      };
      svg.addEventListener("pointerup", stop);
      svg.addEventListener("pointercancel", stop);
      svg.addEventListener("keydown", (e) => {
        const g = e.target.closest("[data-node]");
        if (!g) return;
        const n = pos(g.dataset.node),
          step = e.shiftKey ? 30 : 10;
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          selNode = n.id;
          selLink = null;
          draw();
          $(`[data-node="${CSS.escape(n.id)}"]`, svg)?.focus();
        } else if (e.key === "Delete" || e.key === "Backspace") {
          e.preventDefault();
          selNode = n.id;
          remove();
        } else if (e.key.startsWith("Arrow")) {
          e.preventDefault();
          n.x = Math.max(
            34,
            Math.min(
              W - 34,
              n.x + (e.key === "ArrowRight" ? step : e.key === "ArrowLeft" ? -step : 0),
            ),
          );
          n.y = Math.max(
            26,
            Math.min(
              H - 26,
              n.y + (e.key === "ArrowDown" ? step : e.key === "ArrowUp" ? -step : 0),
            ),
          );
          draw();
          $(`[data-node="${CSS.escape(n.id)}"]`, svg)?.focus();
        }
      });
      sel("[data-add]").addEventListener("click", () => {
        const t = sel("[data-type]").value,
          p = PREFIX[t];
        let i = 1;
        while (nodes.some((n) => n.id === p + i)) i++;
        nodes.push({
          id: p + i,
          type: t,
          x: 90 + ((nodes.length * 97) % (W - 180)),
          y: 60 + ((nodes.length * 61) % (H - 120)),
        });
        selNode = p + i;
        selLink = null;
        clearMarks();
        draw();
      });
      sel("[data-remove]").addEventListener("click", remove);
      sel("[data-example]").addEventListener("click", () => {
        ({ nodes, links } = example());
        selNode = selLink = null;
        clearMarks();
        draw();
        sel("[data-from]").value = def.from;
        sel("[data-to]").value = def.to;
      });
      sel("[data-clear]").addEventListener("click", () => {
        nodes = [];
        links = [];
        selNode = selLink = null;
        clearMarks();
        draw();
      });
      sel("[data-connect]").addEventListener("click", () => {
        const a = sel("[data-ca]").value,
          b = sel("[data-cb]").value,
          err = sel("[data-topo-error]");
        err.hidden = true;
        if (!connect(a, b)) {
          err.textContent =
            a === b ? "Choose two different devices." : "Those devices are already joined.";
          err.hidden = false;
        }
      });
    },
    collect() {
      const e = sel("[data-topo-error]");
      e.hidden = true;
      if (nodes.length < 2) {
        e.textContent = "Add at least two devices before analysing the network.";
        e.hidden = false;
        return { errors: [{ name: "nodes", message: e.textContent }] };
      }
      return {
        values: {
          nodes: nodes.map(({ id, type }) => ({ id, type })),
          links: links.map((l) => ({ a: l.a, b: l.b, w: l.w })),
          from: sel("[data-from]").value,
          to: sel("[data-to]").value,
        },
      };
    },
    /** Marks the diagram with what the analysis found: weak devices, critical links and the chosen route. */
    mark(r) {
      clearMarks();
      (r.criticalLinks || []).forEach((s) => bridges.add(s.split("-").sort().join("|")));
      (r.singlePointsOfFailure || []).forEach((id) => spof.add(id));
      const route = r.path?.route;
      if (Array.isArray(route))
        for (let i = 1; i < route.length; i++) hot.add(key(route[i - 1], route[i]));
      draw();
    },
  };
}
export function topologyResult(r) {
  const p = r.path || {},
    { svg, ...rest } = r;
  return html`<div class="topo-legend" aria-label="Diagram key">
      <span class="legend-item"><i class="swatch swatch-critical"></i>Critical link</span
      ><span class="legend-item"><i class="swatch swatch-route"></i>Chosen route</span
      ><span class="legend-item"><i class="swatch swatch-spof"></i>Single point of failure</span>
    </div>
    ${r.redundancy
      ? notice(
          /weak|poor|none|single/i.test(r.redundancy) ? "warn" : "info",
          html`<p>
            <strong>Redundancy: ${String(r.redundancy).toLowerCase()}.</strong>
            ${/weak|poor|none|single/i.test(r.redundancy)
              ? "Losing one of the highlighted devices or links would cut part of the network off."
              : "The network has backup paths."}
          </p>`,
        )
      : ""}${renderResult(rest, { skip: new Set(["redundancy", "roles", "degrees"]) })}`;
}

/* ------------------------------------------------------------------ timetable */
const lesson = (t) => {
  const m = /^(.*?) \((.*?)\) (\S+)$/.exec(t || "");
  return m
    ? html`<strong>${m[1]}</strong><span class="muted">${m[2]} · ${m[3]}</span>`
    : t
      ? html`${t}`
      : html`<span class="muted">Free</span>`;
};
function grid(name, days) {
  const dayNames = Object.keys(days),
    periods = Math.max(0, ...dayNames.map((d) => (days[d] || []).length));
  return html`<div class="table-wrap timetable">
    <table>
      <caption>
        ${name}
      </caption>
      <thead>
        <tr>
          <th scope="col">Period</th>
          ${dayNames.map((d) => html`<th scope="col">${d}</th>`)}
        </tr>
      </thead>
      <tbody>
        ${Array.from(
          { length: periods },
          (_, p) =>
            html`<tr>
              <th scope="row">${p + 1}</th>
              ${dayNames.map((d) => html`<td class="lesson">${lesson((days[d] || [])[p])}</td>`)}
            </tr>`,
        )}
      </tbody>
    </table>
  </div>`;
}
export function timetableResult(r, { canPublish }) {
  const g = r.groupTimetables || {},
    l = r.lecturerTimetables || {};
  return html`<dl class="stats">
      ${stat("Timetable works", inlineValue(!!r.feasible))}${stat(
        "Lessons placed",
        fmtNumber(r.sessionsPlaced ?? 0),
      )}${stat("Clashes", inlineValue(r.clashes ?? 0))}${stat(
        "Room use",
        `${fmtNumber(r.roomUtilisationPct ?? 0)}%`,
      )}
    </dl>
    ${r.saved ? notice("success", html`<p>This is now the official timetable.</p>`) : ""}${r.note &&
    !r.saved
      ? notice("info", html`<p>${filterText(r.note)}</p>`)
      : ""}
    <div class="actions result-actions">
      <fieldset class="segmented">
        <legend class="sr-only">Show the timetable</legend>
        <label class="choice"
          ><input type="radio" name="tt-view" value="g" checked /> By student group</label
        ><label class="choice"><input type="radio" name="tt-view" value="l" /> By lecturer</label>
      </fieldset>
      <button type="button" class="btn" data-print>Print</button>${canPublish &&
      r.feasible &&
      !r.saved
        ? html`<button type="button" class="btn btn-primary" data-publish>
            Publish as the official timetable
          </button>`
        : ""}
    </div>
    <div data-tt="g">${Object.entries(g).map(([n, d]) => grid(n, d))}</div>
    <div data-tt="l" hidden>${Object.entries(l).map(([n, d]) => grid(n, d))}</div>`;
}
export function timetableAfter(root) {
  $$('input[name="tt-view"]', root).forEach((i) =>
    i.addEventListener("change", () => {
      $$("[data-tt]", root).forEach((p) => {
        p.hidden = p.dataset.tt !== i.value;
      });
    }),
  );
  $("[data-print]", root)?.addEventListener("click", () => window.print());
}

/* ------------------------------------------------------------------ exam seating */
export function seatingResult(r) {
  const unit = new Map((r.register || []).map((x) => [x.candidate, x.unit])),
    papers = Object.keys(r.papers || {}),
    pi = (u) => Math.max(0, papers.indexOf(u)) % 8;
  const hall = (h) => {
    const rows = (h.map || []).map((line) => line.trim().split(/\s+/)),
      cols = Math.max(0, ...rows.map((x) => x.length));
    return html`<section class="panel">
      <h2>${h.hall}</h2>
      <p class="muted">
        ${fmtNumber(h.occupied)} of ${fmtNumber(h.seatsUsable)} usable seats used ·
        ${h.invigilatorsNeeded} ${h.invigilatorsNeeded === 1 ? "invigilator" : "invigilators"}
        needed
      </p>
      <div class="table-wrap">
        <table class="hall">
          <caption class="sr-only">
            Seating map for ${h.hall}
          </caption>
          <thead>
            <tr>
              <th scope="col"><span class="sr-only">Row</span></th>
              ${Array.from({ length: cols }, (_, c) => html`<th scope="col">${c + 1}</th>`)}
            </tr>
          </thead>
          <tbody>
            ${rows.map(
              (row, i) =>
                html`<tr>
                  <th scope="row">${String.fromCharCode(65 + i)}</th>
                  ${row.map((t) =>
                    t === "XX"
                      ? html`<td class="seat seat-broken" title="Out of use">
                          <span class="sr-only">Out of use</span>✕
                        </td>`
                      : t === "--"
                        ? html`<td class="seat seat-empty"><span class="sr-only">Empty</span></td>`
                        : html`<td
                            class="seat paper-${pi(unit.get(t))}"
                            title="${unit.get(t) || ""}"
                          >
                            ${t}
                          </td>`,
                  )}
                </tr>`,
            )}
          </tbody>
        </table>
      </div>
    </section>`;
  };
  return html`<dl class="stats">
      ${stat("Candidates", fmtNumber(r.candidates))}${stat("Seated", fmtNumber(r.placed))}${stat(
        "Neighbours on the same paper",
        inlineValue(r.adjacentSameUnitClashes ?? 0),
      )}${stat("Invigilators needed", fmtNumber(r.totalInvigilators ?? 0))}${stat(
        "Hall use",
        `${fmtNumber(r.seatingDensityPct ?? 0)}%`,
      )}
    </dl>
    ${r.allSeated
      ? notice(
          "success",
          html`<p>
            Every candidate has a
            seat${r.adjacentSameUnitClashes === 0
              ? ", and nobody sits next to someone taking the same paper"
              : ""}.
          </p>`,
        )
      : notice(
          "warn",
          html`<p>
            ${fmtNumber((r.unplaced || []).length)} candidates could not be seated. Add seats or
            open another hall.
          </p>`,
        )}
    ${papers.length
      ? html`<ul class="legend">
          ${papers.map(
            (p) =>
              html`<li>
                <i class="swatch paper-${pi(p)}"></i>${p}
                <span class="muted">(${fmtNumber(r.papers[p])})</span>
              </li>`,
          )}
        </ul>`
      : ""}
    <div class="actions result-actions">
      <button type="button" class="btn" data-print>Print the hall maps</button>
    </div>
    ${(r.halls || []).map(hall)}
    <section class="panel">
      <h2>Seating register</h2>
      ${recordsTable(r.register || [])}
    </section>`;
}
export function seatingAfter(root) {
  $("[data-print]", root)?.addEventListener("click", () => window.print());
}

export const TOOLS = {
  topology: { input: topologyEditor, result: topologyResult },
  timetable: { result: timetableResult, after: timetableAfter },
  seating: { result: seatingResult, after: seatingAfter },
};
