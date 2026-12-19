// NETLAB console. Plain ES modules, no build step. Talks to /api/v1/netlab and follows the open project over /ws/netlab
// (a trainer watching a learner's project sees operations, configuration changes and gradings as they happen).
const API = `${location.origin}/api/v1/netlab`;
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
  );
const state = {
  token: localStorage.getItem("netlab_token") || "",
  me: null,
  tab: "labs",
  project: null,
  owner: null,
  selected: null,
  mode: "select",
  place: null,
  connectFrom: null,
  terms: {},
  termDev: null,
  lastOp: null,
  ws: null,
  live: [],
  catalogue: null,
  tableKind: "routes",
};

// ---------------------------------------------------------------- API helpers
async function api(path, { method = "GET", body = null, raw = false } = {}) {
  const q =
    state.owner && path.includes("/projects") && !path.includes("owner=")
      ? `${path.includes("?") ? "&" : "?"}owner=${encodeURIComponent(state.owner)}`
      : "";
  const res = await fetch(`${API}${path}${q}`, {
    method,
    headers: {
      Authorization: `Bearer ${state.token}`,
      ...(body && !raw ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? (raw ? body : JSON.stringify(body)) : undefined,
  });
  if (raw && res.ok) return res;
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text };
  }
  if (!res.ok) {
    const lines = data?.details?.errors
      ? `\n${data.details.errors.map((e) => `line ${e.line}: ${e.text} -> ${e.error}`).join("\n")}`
      : "";
    const e = new Error(`${data?.error || `HTTP ${res.status}`}${lines}`);
    e.status = res.status;
    e.details = data?.details;
    throw e;
  }
  return data;
}
function toast(msg, ms = 5000) {
  const d = document.createElement("div");
  d.textContent = msg;
  $("#toast").append(d);
  setTimeout(() => d.remove(), ms);
}
const guard =
  (fn) =>
  async (...a) => {
    try {
      return await fn(...a);
    } catch (e) {
      toast(e.message);
      console.error(e);
      return undefined;
    }
  };
const pid = () => state.project?.id;
const P = (p) => `/projects/${pid()}${p}`;

// ---------------------------------------------------------------- realtime
function setConn(on) {
  $("#dot").classList.toggle("on", on);
  $("#connText").textContent = on ? "live" : "offline";
}
function connectSocket() {
  if (!state.token) return;
  const ws = new WebSocket(
    `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws/netlab?token=${encodeURIComponent(state.token)}`,
  );
  state.ws = ws;
  ws.onopen = () => {
    setConn(true);
    followProject();
  };
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.t === "event" && msg.topic === currentTopic()) {
      const mine = msg.data?.by === state.me?.id;
      state.live.unshift(
        `${new Date(msg.ts).toLocaleTimeString()} ${msg.type} by ${msg.data?.by ?? "?"}`,
      );
      state.live.length = Math.min(state.live.length, 30);
      if (!mine && ["topology", "config", "cli"].includes(msg.type)) {
        toast(`${msg.data?.by} changed the lab (${msg.type}): reloading`);
        reloadProject();
      }
      if (state.tab === "live") renderTab();
    }
  };
  ws.onclose = () => {
    setConn(false);
    if (state.token) setTimeout(connectSocket, 1500);
  };
  setInterval(() => {
    if (ws.readyState === 1) ws.send(JSON.stringify({ t: "ping", at: Date.now() }));
  }, 20000);
}
const currentTopic = () =>
  state.project ? `project:${state.project.owner}.${state.project.id}` : null;
function followProject() {
  if (state.ws?.readyState === 1 && currentTopic())
    state.ws.send(JSON.stringify({ t: "sub", topic: currentTopic() }));
}

// ---------------------------------------------------------------- navigation
const TABS = [
  ["labs", "Labs"],
  ["workspace", "Workspace"],
  ["terminal", "Terminal"],
  ["ops", "Send packets"],
  ["tables", "Device tables"],
  ["captures", "Captures"],
  ["analysis", "Analysis"],
  ["tools", "Tools"],
  ["practice", "Practice"],
  ["scenario", "Scenario"],
  ["live", "Live"],
  ["trainer", "Trainer"],
];
function renderTabs() {
  $("#tabs").innerHTML = TABS.filter(
    ([k]) =>
      (k !== "trainer" || state.me?.role !== "student") &&
      (k !== "scenario" || state.project?.scenario) &&
      (!["workspace", "terminal", "ops", "tables", "captures", "analysis", "live"].includes(k) ||
        state.project),
  )
    .map(([k, l]) => `<button data-tab="${k}" class="${state.tab === k ? "on" : ""}">${l}</button>`)
    .join("");
  $$("#tabs button").forEach((b) => {
    b.onclick = () => {
      state.tab = b.dataset.tab;
      renderTabs();
      renderTab();
    };
  });
}
function renderTab() {
  const host = $("#app");
  host.innerHTML = "";
  (
    ({
      labs: tabLabs,
      workspace: tabWorkspace,
      terminal: tabTerminal,
      ops: tabOps,
      tables: tabTables,
      captures: tabCaptures,
      analysis: tabAnalysis,
      tools: tabTools,
      practice: tabPractice,
      scenario: tabScenario,
      live: tabLive,
      trainer: tabTrainer,
    })[state.tab] || tabLabs
  )(host);
}
async function reloadProject() {
  if (!pid()) return;
  state.project = await api(`/projects/${pid()}`);
  renderTab();
}
async function openProject(id, owner = null) {
  state.owner = owner;
  state.project = await api(`/projects/${id}`);
  state.selected = null;
  state.terms = {};
  state.termDev = null;
  state.lastOp = null;
  followProject();
  state.tab = state.project.scenario ? "scenario" : "workspace";
  renderTabs();
  renderTab();
}
const table = (cols, rows) =>
  `<table><thead><tr>${cols.map((c) => `<th>${esc(c)}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table>`;

// ---------------------------------------------------------------- labs: scenarios, templates, projects
async function tabLabs(host) {
  const cat = state.catalogue || (state.catalogue = await api("/catalogue"));
  const [mine, prog, ex] = await Promise.all([api("/projects"), api("/progress"), api("/exams")]);
  const done = new Map(prog.scenarios.map((s) => [s.id, s]));
  host.innerHTML = `
  <div class="card"><h3>Guided troubleshooting scenarios <span class="muted">(${prog.completed}/${prog.total} completed)</span></h3>
    ${table(
      ["Scenario", "Level", "Topics", "Points", "Best", ""],
      cat.scenarios.map((s) => {
        const d = done.get(s.id);
        return [
          `<b>${esc(s.title)}</b><br><span class="muted">${esc(s.id)} - about ${s.minutes} min</span>`,
          `<span class="tag ${s.level}">${s.level}</span>`,
          esc(s.topics.join(", ")),
          s.points,
          d?.best
            ? `${d.best.score}/${d.best.max}${d.completed ? ' <span class="ok">done</span>' : ""}`
            : "-",
          `<button data-sc="${s.id}">Start</button>`,
        ];
      }),
    )}
  </div>
  <div class="card"><h3>Timed exams</h3>
    ${
      ex.exams.length
        ? table(
            ["Exam", "Time", "Labs", "Pass mark", "Status", ""],
            ex.exams.map((e) => [
              `<b>${esc(e.title)}</b><br><span class="muted">${esc(e.id)}</span>`,
              `${e.minutes} min`,
              e.scenarios,
              `${e.passMarkPct}%`,
              e.status ?? "",
              state.me.role === "student"
                ? e.status === "not-started"
                  ? `<button data-exstart="${e.id}">Start</button>`
                  : `<button class="ghost" data-exopen="${e.id}">Open</button>`
                : `<button class="ghost" data-exres="${e.id}">Results CSV</button>`,
            ]),
          )
        : '<p class="muted">No exams are assigned to you.</p>'
    }
    ${state.me.role !== "student" ? `<div class="row"><input id="exTitle" placeholder="Exam title" size="28"><input id="exScen" placeholder="scenario ids, comma separated" size="40"><input id="exMin" type="number" value="60" style="width:70px"><button id="exMake" class="ghost">Create exam</button></div>` : ""}
    <div id="exInfo"></div></div>
  <div class="grid g2">
    <div class="card"><h3>Free labs from a template</h3>
      ${table(
        ["Template", "Level", ""],
        cat.templates.map((t) => [
          `<b>${esc(t.title)}</b><br><span class="muted">${esc(t.summary)}</span>`,
          `<span class="tag ${t.level}">${t.level}</span>`,
          `<button class="ghost" data-tpl="${t.id}">Open</button>`,
        ]),
      )}
    </div>
    <div class="card"><h3>My projects</h3>
      ${
        mine.projects.length
          ? table(
              ["Name", "Devices", "Updated", ""],
              mine.projects.map((p) => [
                `<b>${esc(p.name)}</b><br><span class="muted">${esc(p.scenario || p.template || "blank")}${p.grade ? ` - graded ${p.grade.score}/${p.grade.max}` : ""}</span>`,
                p.summary.devices,
                new Date(p.updatedAt).toLocaleString(),
                `<button data-open="${p.id}">Open</button> <button class="ghost" data-clone="${p.id}">Copy</button> <button class="danger" data-del="${p.id}">x</button>`,
              ]),
            )
          : '<p class="muted">No projects yet: start a scenario or open a template.</p>'
      }
      <div class="row"><input id="newName" placeholder="Project name"><button id="newBlank" class="ghost">New blank project</button><input type="file" id="impFile" accept=".json"><button id="impGo" class="ghost">Import</button></div>
    </div>
  </div>`;
  $$("[data-sc]", host).forEach((b) => {
    b.onclick = guard(async () => {
      const p = await api(`/scenarios/${b.dataset.sc}/start`, { method: "POST", body: {} });
      await openProject(p.id);
    });
  });
  $$("[data-tpl]", host).forEach((b) => {
    b.onclick = guard(async () => {
      const t = cat.templates.find((x) => x.id === b.dataset.tpl);
      const p = await api("/projects", { method: "POST", body: { name: t.title, template: t.id } });
      await openProject(p.id);
    });
  });
  $$("[data-open]", host).forEach((b) => {
    b.onclick = guard(() => openProject(b.dataset.open));
  });
  $$("[data-clone]", host).forEach((b) => {
    b.onclick = guard(async () => {
      await api(`/projects/${b.dataset.clone}/clone`, { method: "POST", body: {} });
      renderTab();
    });
  });
  $$("[data-del]", host).forEach((b) => {
    b.onclick = guard(async () => {
      if (!confirm("Delete this project and its snapshots and captures?")) return;
      await api(`/projects/${b.dataset.del}`, { method: "DELETE" });
      if (pid() === b.dataset.del) {
        state.project = null;
        renderTabs();
      }
      renderTab();
    });
  });
  $$("[data-exstart]", host).forEach((b) => {
    b.onclick = guard(async () => {
      if (!confirm("Start the exam now? The clock cannot be paused and there are no hints."))
        return;
      await api(`/exams/${b.dataset.exstart}/start`, { method: "POST", body: {} });
      renderTab();
    });
  });
  $$("[data-exopen]", host).forEach((b) => {
    b.onclick = guard(async () => {
      const at = await api(`/exams/${b.dataset.exopen}/attempt`);
      $("#exInfo", host).innerHTML =
        `<h4>${esc(at.exam.title)} - ${at.status}${at.status === "in-progress" ? `, ${Math.floor(at.secondsLeft / 60)} min left` : ""}</h4>${at.result ? `<p class="${at.result.passed ? "ok" : "err"}">${at.result.percent}% - ${at.result.passed ? "PASS" : "FAIL"} (pass mark ${at.exam.passMarkPct}%)</p>` : ""}${table(
          ["Lab", ""],
          Object.entries(at.projects).map(([s, p]) => [
            esc(s),
            `<button data-exproj="${p}">Open</button>`,
          ]),
        )}${at.status === "in-progress" ? '<button id="exSubmit">Submit exam</button>' : ""}`;
      $$("[data-exproj]", host).forEach((x) => {
        x.onclick = guard(() => openProject(x.dataset.exproj));
      });
      const sb = $("#exSubmit", host);
      if (sb)
        sb.onclick = guard(async () => {
          if (confirm("Submit now? Your labs will be marked and locked.")) {
            await api(`/exams/${b.dataset.exopen}/submit`, { method: "POST", body: {} });
            renderTab();
          }
        });
    });
  });
  $$("[data-exres]", host).forEach((b) => {
    b.onclick = guard(async () => {
      const res = await api(`/exams/${b.dataset.exres}/results?format=csv`, { raw: true });
      const a2 = document.createElement("a");
      a2.href = URL.createObjectURL(await res.blob());
      a2.download = `${b.dataset.exres}-results.csv`;
      a2.click();
    });
  });
  const mk = $("#exMake", host);
  if (mk)
    mk.onclick = guard(async () => {
      await api("/authoring/exams", {
        method: "POST",
        body: {
          title: $("#exTitle", host).value,
          scenarios: $("#exScen", host).value.split(/[ ,]+/).filter(Boolean),
          minutes: Number($("#exMin", host).value),
        },
      });
      renderTab();
    });
  $("#newBlank", host).onclick = guard(async () => {
    const p = await api("/projects", {
      method: "POST",
      body: { name: $("#newName", host).value || "Untitled lab" },
    });
    await openProject(p.id);
  });
  $("#impGo", host).onclick = guard(async () => {
    const f = $("#impFile", host).files[0];
    if (!f) throw new Error("Choose an exported project file");
    const doc = JSON.parse(await f.text());
    const p = await api("/projects", {
      method: "POST",
      body: { name: $("#newName", host).value || doc.name || "Imported", topology: doc.topology },
    });
    await openProject(p.id);
  });
}

// ---------------------------------------------------------------- workspace: canvas + inspector
const KIND_STYLE = {
  router: ["#4c8dff", "R"],
  switch: ["#35b6a5", "S"],
  l3switch: ["#7a6cf0", "L3"],
  pc: ["#8aa0b6", "PC"],
  server: ["#f2b84b", "SV"],
  firewall: ["#ff6b6b", "FW"],
};
function tabWorkspace(host) {
  const t = state.project.topology;
  host.innerHTML = `
  <div class="split"><div>
    <div id="canvasWrap">
      <div class="palette"><b class="muted">Add:</b>${Object.keys(KIND_STYLE)
        .map((k) => `<button class="ghost" data-add="${k}">${k}</button>`)
        .join("")}
        <button class="ghost" id="modeConnect">Cable mode</button><button class="ghost" id="snapBtn">Snapshot</button><button class="ghost" id="exportBtn">Export</button><select id="docSel"><option value="">Documents...</option><option>inventory</option><option>cables</option><option>ip-plan</option><option>vlans</option><option>svg</option><option>mermaid</option><option>dot</option><option>documentation</option></select><button class="ghost" id="resetBtn">Reset tables</button>
        <span class="muted" id="modeHint"></span></div>
      <svg id="canvas" viewBox="0 0 900 520" preserveAspectRatio="xMidYMid meet"></svg>
    </div>
    <div class="card" style="margin-top:12px"><h3>Validation</h3><div id="valid"></div></div>
  </div><div id="inspector"></div></div>`;
  drawCanvas();
  const v = state.project.validation;
  $("#valid", host).innerHTML =
    v.errors.length || v.warnings.length
      ? [
          ...v.errors.map((e) => `<div class="err">error: ${esc(e.message)}</div>`),
          ...v.warnings.map((e) => `<div class="warn">warning: ${esc(e.message)}</div>`),
        ].join("")
      : '<span class="ok">The topology is consistent.</span>';
  $$("[data-add]", host).forEach((b) => {
    b.onclick = () => {
      state.mode = "place";
      state.place = b.dataset.add;
      $("#modeHint", host).textContent = `Click the canvas to place a ${state.place}`;
    };
  });
  $("#modeConnect", host).onclick = () => {
    state.mode = state.mode === "connect" ? "select" : "connect";
    state.connectFrom = null;
    $("#modeHint", host).textContent =
      state.mode === "connect" ? "Click one device, then another, to cable them" : "";
  };
  $("#snapBtn", host).onclick = guard(async () => {
    const s = await api(P("/snapshots"), {
      method: "POST",
      body: { label: prompt("Snapshot label", "checkpoint") || "" },
    });
    toast(`Saved ${s.label}`);
  });
  $("#exportBtn", host).onclick = guard(async () => {
    const d = await api(P("/export"));
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob([JSON.stringify(d, null, 2)], { type: "application/json" }),
    );
    a.download = `${state.project.name}.json`;
    a.click();
  });
  $("#docSel", host).onchange = guard(async (e) => {
    const what = e.target.value;
    if (!what) return;
    const res = await api(P(`/export/${what}`), { raw: true });
    const a2 = document.createElement("a");
    a2.href = URL.createObjectURL(await res.blob());
    a2.download = `${state.project.name}-${what}`;
    a2.click();
    e.target.value = "";
  });
  $("#resetBtn", host).onclick = guard(async () => {
    if (confirm("Clear MAC tables, ARP caches, NAT translations and CLI sessions?")) {
      await api(P("/reset"), { method: "POST", body: {} });
      toast("Runtime state cleared");
    }
  });
  renderInspector();
}
function drawCanvas() {
  const svg = $("#canvas");
  const t = state.project.topology;
  const devs = Object.values(t.devices);
  const pos = (d) => d.pos || { x: 100, y: 100 };
  let h = "";
  for (const l of t.links) {
    const a = pos(t.devices[l.a.dev]);
    const b = pos(t.devices[l.b.dev]);
    h += `<line class="link ${l.up ? "" : "down"}" data-link="${l.id}" x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}"><title>${esc(l.id)}: ${esc(l.a.dev)} ${esc(l.a.ifc)} - ${esc(l.b.dev)} ${esc(l.b.ifc)} (${l.up ? "up" : "down"}, ${l.delayMs} ms, ${l.lossPct}% loss)</title></line>`;
    h += `<text class="sub" x="${a.x + (b.x - a.x) * 0.22}" y="${a.y + (b.y - a.y) * 0.22 - 4}" text-anchor="middle">${esc(shortIf(l.a.ifc))}</text><text class="sub" x="${a.x + (b.x - a.x) * 0.78}" y="${a.y + (b.y - a.y) * 0.78 - 4}" text-anchor="middle">${esc(shortIf(l.b.ifc))}</text>`;
  }
  for (const d of devs) {
    const p = pos(d);
    const [c, lbl] = KIND_STYLE[d.kind];
    h += `<g class="dev ${state.selected === d.id ? "sel" : ""}" data-dev="${d.id}" transform="translate(${p.x},${p.y})"><rect class="body" x="-28" y="-20" width="56" height="40" rx="8" fill="${c}" fill-opacity=".85" stroke="#0007"/><text x="0" y="5" text-anchor="middle" style="fill:#fff;font-weight:700">${lbl}</text><text x="0" y="36" text-anchor="middle">${esc(d.hostname)}</text></g>`;
  }
  svg.innerHTML = h;
  const pt = (e) => {
    const r = svg.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * 900, y: ((e.clientY - r.top) / r.height) * 520 };
  };
  $$(".dev", svg).forEach((g) => {
    g.onmousedown = (e) => {
      const id = g.dataset.dev;
      if (state.mode === "connect") {
        handleConnectClick(id);
        return;
      }
      state.selected = id;
      renderInspector();
      $$(".dev", svg).forEach((x) => x.classList.toggle("sel", x.dataset.dev === id));
      const move = (ev) => {
        const q = pt(ev);
        t.devices[id].pos = { x: Math.round(q.x), y: Math.round(q.y) };
        drawCanvas();
      };
      const up = guard(async () => {
        window.removeEventListener("mousemove", move);
        window.removeEventListener("mouseup", up);
        const q = t.devices[id].pos;
        await api(P(`/devices/${id}`), { method: "PATCH", body: { x: q.x, y: q.y } });
      });
      window.addEventListener("mousemove", move);
      window.addEventListener("mouseup", up);
      e.preventDefault();
    };
    g.ondblclick = () => {
      state.termDev = g.dataset.dev;
      state.tab = "terminal";
      renderTabs();
      renderTab();
    };
  });
  $$(".link", svg).forEach((ln) => {
    ln.onclick = guard(async () => {
      const l = t.links.find((x) => x.id === ln.dataset.link);
      const act = prompt(
        `${l.a.dev} ${l.a.ifc} - ${l.b.dev} ${l.b.ifc}\nType: down, up, loss N, delay N, or remove`,
        l.up ? "down" : "up",
      );
      if (!act) return;
      if (act === "remove") await api(P(`/links/${l.id}`), { method: "DELETE" });
      else if (act === "down" || act === "up")
        await api(P(`/links/${l.id}`), { method: "PATCH", body: { up: act === "up" } });
      else if (/^loss /.test(act))
        await api(P(`/links/${l.id}`), {
          method: "PATCH",
          body: { lossPct: Number(act.slice(5)) },
        });
      else if (/^delay /.test(act))
        await api(P(`/links/${l.id}`), {
          method: "PATCH",
          body: { delayMs: Number(act.slice(6)) },
        });
      await reloadProject();
    });
  });
  svg.onclick = guard(async (e) => {
    if (state.mode !== "place" || e.target !== svg) return;
    const q = pt(e);
    const name = prompt(
      "Device name",
      `${state.place === "pc" ? "PC" : state.place.toUpperCase().slice(0, 2)}${Object.keys(t.devices).length + 1}`,
    );
    if (!name) return;
    await api(P("/devices"), {
      method: "POST",
      body: { kind: state.place, name, x: Math.round(q.x), y: Math.round(q.y) },
    });
    state.mode = "select";
    await reloadProject();
  });
}
const shortIf = (n) =>
  n.replace("GigabitEthernet", "Gi").replace("FastEthernet", "Fa").replace("Ethernet", "Eth");
const handleConnectClick = guard(async (id) => {
  if (!state.connectFrom) {
    state.connectFrom = id;
    toast(`From ${id}: now click the other device`);
    return;
  }
  if (state.connectFrom === id) {
    state.connectFrom = null;
    return;
  }
  await api(P("/links"), { method: "POST", body: { a: state.connectFrom, b: id } });
  state.connectFrom = null;
  await reloadProject();
});

function renderInspector() {
  const box = $("#inspector");
  if (!box) return;
  const t = state.project.topology;
  const d = t.devices[state.selected];
  if (!d) {
    box.innerHTML =
      '<div class="card"><h3>Inspector</h3><p class="muted">Select a device. Double-click opens its terminal. Drag to move.</p></div>';
    return;
  }
  const host = d.kind === "pc" || d.kind === "server";
  box.innerHTML = `<div class="card"><h3>${esc(d.hostname)} <span class="tag">${d.kind}</span></h3>
    <div class="row"><input id="renameTo" value="${esc(d.id)}" size="10"><button class="ghost" id="renameBtn">Rename</button><button class="ghost" id="termBtn">Terminal</button><button class="danger" id="delDev">Delete</button></div>
    ${host ? hostForm(d) : ifaceTable(d)}
    <p class="muted">Configuration changes go through the same CLI parser as the terminal, so the rules are identical.</p></div>`;
  $("#renameBtn", box).onclick = guard(async () => {
    await api(P(`/devices/${d.id}`), {
      method: "PATCH",
      body: { name: $("#renameTo", box).value },
    });
    state.selected = $("#renameTo", box).value;
    await reloadProject();
  });
  $("#termBtn", box).onclick = () => {
    state.termDev = d.id;
    state.tab = "terminal";
    renderTabs();
    renderTab();
  };
  $("#delDev", box).onclick = guard(async () => {
    if (!confirm(`Delete ${d.id} and its cables?`)) return;
    await api(P(`/devices/${d.id}`), { method: "DELETE" });
    state.selected = null;
    await reloadProject();
  });
  if (host)
    $("#hostSave", box).onclick = guard(async () => {
      const ip = $("#hIp", box).value.trim();
      await api(P(`/devices/${d.id}/host`), {
        method: "PUT",
        body: {
          ip: ip || null,
          len: Number($("#hLen", box).value || 24),
          gateway: $("#hGw", box).value.trim() || null,
          dns: $("#hDns", box).value.split(/[ ,]+/).filter(Boolean),
        },
      });
      toast("Saved");
      await reloadProject();
    });
  else
    $$("[data-edit]", box).forEach((b) => {
      b.onclick = guard(async () => {
        const name = b.dataset.edit;
        const i = d.interfaces[name];
        const ip = prompt(`${name} IP address (blank to remove)`, i.ip === null ? "" : ntoa(i.ip));
        if (ip === null) return;
        const body = ip
          ? { ip, len: Number(prompt("Prefix length", i.len ?? 24)), shutdown: false }
          : { ip: null };
        await api(P(`/devices/${d.id}/interfaces/${encodeURIComponent(name)}`), {
          method: "PUT",
          body,
        });
        await reloadProject();
      });
    });
  $$("[data-shut]", box).forEach((b) => {
    b.onclick = guard(async () => {
      await api(P(`/devices/${d.id}/interfaces/${encodeURIComponent(b.dataset.shut)}`), {
        method: "PUT",
        body: { shutdown: b.dataset.to === "1" },
      });
      await reloadProject();
    });
  });
}
const ntoa = (n) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join(".");
function hostForm(d) {
  const n = d.interfaces.Ethernet0;
  return `<div class="kv"><b>IP address</b><input id="hIp" value="${n.ip === null ? "" : ntoa(n.ip)}"><b>Prefix length</b><input id="hLen" type="number" min="1" max="32" value="${n.len ?? 24}"><b>Gateway</b><input id="hGw" value="${d.host.gateway === null ? "" : ntoa(d.host.gateway)}"><b>DNS servers</b><input id="hDns" value="${d.host.dns.map(ntoa).join(", ")}"></div>
  <div class="row"><button id="hostSave">Save</button><span class="muted">${d.host.dhcpClient ? "configured by DHCP" : ""}</span></div>`;
}
function ifaceTable(d) {
  const linked = new Set(
    state.project.topology.links
      .flatMap((l) => [l.a.dev === d.id ? l.a.ifc : null, l.b.dev === d.id ? l.b.ifc : null])
      .filter(Boolean),
  );
  const rows = Object.values(d.interfaces)
    .filter(
      (i) =>
        linked.has(i.name) ||
        i.ip !== null ||
        /^(Vlan|Loopback)/.test(i.name) ||
        i.name.includes("."),
    )
    .map((i) => [
      esc(shortIf(i.name)),
      i.ip === null ? '<span class="muted">-</span>' : `${ntoa(i.ip)}/${i.len}`,
      i.mode === "access" ? `VLAN ${i.accessVlan}` : i.mode === "trunk" ? "trunk" : "",
      i.shutdown ? '<span class="err">shut</span>' : '<span class="ok">up</span>',
      `<button class="ghost" data-edit="${esc(i.name)}">IP</button> <button class="ghost" data-shut="${esc(i.name)}" data-to="${i.shutdown ? 0 : 1}">${i.shutdown ? "no shut" : "shut"}</button>`,
    ]);
  return table(["Interface", "Address", "Mode", "Admin", ""], rows);
}

// ---------------------------------------------------------------- terminal
function tabTerminal(host) {
  const t = state.project.topology;
  const ids = Object.keys(t.devices);
  if (!state.termDev || !t.devices[state.termDev]) state.termDev = ids[0];
  const dev = state.termDev;
  const term = (state.terms[dev] ||= {
    lines: [],
    prompt:
      t.devices[dev]?.kind === "pc" || t.devices[dev]?.kind === "server"
        ? `${dev}:~$ `
        : `${t.devices[dev]?.hostname}>`,
    hist: [],
    idx: 0,
  });
  host.innerHTML = `<div class="card"><div class="row"><b>Device</b><select id="devSel">${ids.map((i) => `<option ${i === dev ? "selected" : ""}>${i}</option>`).join("")}</select><button class="ghost" id="clr">Clear</button><button class="ghost" id="rst">Reset session</button><span class="muted">Tab completes, Up/Down recall, ? shows help. Network devices speak IOS-style CLI; PCs and servers type "help".</span></div>
    <div class="term" id="out"></div><div class="termIn"><span id="pr"></span><input id="cmd" autocomplete="off" spellcheck="false" autofocus></div></div>
    <div class="card"><h3>Paste a configuration</h3><textarea id="paste" rows="6" style="width:100%" placeholder="hostname R1&#10;interface Gi0/0&#10; ip address 10.0.0.1 255.255.255.0&#10; no shutdown"></textarea><div class="row"><button id="prev" class="ghost">Preview changes</button><button id="push">Apply</button></div><pre class="out" id="prevOut" hidden></pre></div>`;
  const out = $("#out", host);
  const draw = () => {
    out.innerHTML = term.lines
      .map((l) => (l.k === "in" ? `<div class="in">${esc(l.t)}</div>` : `<div>${esc(l.t)}</div>`))
      .join("");
    out.scrollTop = out.scrollHeight;
    $("#pr", host).textContent = term.prompt;
  };
  draw();
  $("#devSel", host).onchange = (e) => {
    state.termDev = e.target.value;
    renderTab();
  };
  $("#clr", host).onclick = () => {
    term.lines = [];
    draw();
  };
  $("#rst", host).onclick = guard(async () => {
    await api(P(`/devices/${dev}/cli/reset`), { method: "POST", body: {} });
    delete state.terms[dev];
    renderTab();
  });
  const input = $("#cmd", host);
  input.onkeydown = guard(async (e) => {
    if (e.key === "Enter") {
      const line = input.value;
      input.value = "";
      term.lines.push({ k: "in", t: `${term.prompt}${line}` });
      if (line.trim()) {
        term.hist.push(line);
        term.idx = term.hist.length;
      }
      const r = await api(P(`/devices/${dev}/cli`), { method: "POST", body: { line } });
      if (r.output) term.lines.push({ k: "out", t: r.output });
      term.prompt = r.prompt.endsWith(" ") || r.prompt.endsWith("$") ? r.prompt : `${r.prompt}`;
      draw();
    } else if (e.key === "ArrowUp") {
      if (term.idx > 0) input.value = term.hist[--term.idx];
      e.preventDefault();
    } else if (e.key === "ArrowDown") {
      input.value = term.idx < term.hist.length - 1 ? term.hist[++term.idx] : "";
      e.preventDefault();
    } else if (e.key === "Tab") {
      e.preventDefault();
      const r = await api(
        P(`/devices/${dev}/cli/complete?line=${encodeURIComponent(input.value)}`),
      );
      if (r.options.length === 1)
        input.value = `${input.value.replace(/\S*$/, "")}${r.options[0]} `;
      else if (r.options.length > 1) {
        term.lines.push({ k: "out", t: r.options.join("  ") });
        draw();
      }
    }
  });
  $("#prev", host).onclick = guard(async () => {
    const r = await api(P(`/devices/${dev}/config`), {
      method: "POST",
      body: { text: $("#paste", host).value, preview: true },
    });
    const o = $("#prevOut", host);
    o.hidden = false;
    o.textContent = `${r.commands.join("\n") || "(no changes)"}\n\n${r.warnings.map((w) => `WARNING: ${w.command} ${w.why}`).join("\n")}`;
  });
  $("#push", host).onclick = guard(async () => {
    const r = await api(P(`/devices/${dev}/config`), {
      method: "POST",
      body: { text: $("#paste", host).value },
    });
    toast(`${r.applied} line(s) applied`);
    await reloadProject();
  });
  input.focus();
}

// ---------------------------------------------------------------- operations and packet trace playback
function tabOps(host) {
  const ids = Object.keys(state.project.topology.devices);
  const hosts = ids.filter((i) =>
    ["pc", "server"].includes(state.project.topology.devices[i].kind),
  );
  const opts = (list, sel) =>
    list.map((i) => `<option ${i === sel ? "selected" : ""}>${i}</option>`).join("");
  host.innerHTML = `<div class="card"><h3>Send traffic</h3>
    <div class="row"><select id="op"><option>ping</option><option>traceroute</option><option>tcp</option><option>dns</option><option>dhcp</option><option value="arp-announce">arp spoof (training)</option><option value="mac-flood">mac flood (training)</option></select>
      <label>from <select id="from">${opts(ids, hosts[0])}</select></label><label>to <input id="to" size="22" placeholder="IP address or name"></label>
      <label>port <input id="port" type="number" value="80" style="width:70px"></label><label>count <input id="count" type="number" value="4" style="width:60px"></label>
      <label>size <input id="size" type="number" value="56" style="width:70px"></label><label><input type="checkbox" id="df">DF</label><label><input type="checkbox" id="http" checked>HTTP</label><label><input type="checkbox" id="cap">capture</label>
      <button id="go">Run</button></div><p class="muted">The simulator moves real frames: ARP, switching, routing, ACL, NAT and ICMP errors are all visible in the trace below.</p></div>
    <div id="result"></div>`;
  $("#go", host).onclick = guard(async () => {
    const op = $("#op", host).value;
    const from = $("#from", host).value;
    const to = $("#to", host).value.trim();
    const body = {
      from,
      host: from,
      to,
      name: to,
      port: Number($("#port", host).value),
      count: Number($("#count", host).value),
      size: Number($("#size", host).value),
      df: $("#df", host).checked,
      http: $("#http", host).checked,
      capture: $("#cap", host).checked,
      claim: to,
    };
    const r = await api(P(`/ops/${op}`), { method: "POST", body });
    state.lastOp = r;
    showResult(r);
    if (op === "dhcp") await reloadProject();
  });
  if (state.lastOp) showResult(state.lastOp);
}
function showResult(r) {
  const box = $("#result");
  if (!box) return;
  const sm = r.summary;
  box.innerHTML = `<div class="grid g2"><div class="card"><h3>Result</h3>${r.text ? `<pre class="out">${esc(r.text)}</pre>` : ""}${r.result?.diagnosis ? `<p><b>Diagnosis:</b> ${esc(r.result.diagnosis)}</p>` : ""}
    ${r.result && !r.text ? `<pre class="out">${esc(JSON.stringify(r.result, null, 2))}</pre>` : ""}
    <div class="muted">${sm.events} events, ${sm.framesSent} frames, ${sm.floods} floods, ${sm.arpRequests} ARP requests, ${sm.simulatedMs} ms simulated${sm.aborted ? `<br><span class="err">${esc(sm.aborted.message)}</span>` : ""}${r.capture ? `<br>Capture saved: ${r.capture.packets} packets (see Captures)` : ""}</div></div>
    <div class="card"><h3>Packet trace <button class="ghost" id="play">Play on canvas</button></h3><div class="trace" id="trace">${(r.trace || []).map((e, i) => `<div class="${e.kind}" data-i="${i}">${e.t} ms  <b>${esc(e.dev ?? "")}</b>${e.ifc ? ` ${esc(shortIf(e.ifc))}` : ""}  ${esc(e.msg)}</div>`).join("")}</div>${r.traceTruncated ? '<p class="muted">Trace truncated.</p>' : ""}</div></div>`;
  $("#play").onclick = () => playTrace(r.trace || []);
}
function playTrace(trace) {
  const rows = $$("#trace div");
  const t = state.project.topology;
  const tx = trace.map((e, i) => ({ e, i })).filter((x) => x.e.kind === "tx");
  let k = 0;
  const step = () => {
    rows.forEach((r) => r.classList.remove("cur"));
    if (k >= tx.length) {
      return;
    }
    const { e, i } = tx[k++];
    rows[i]?.classList.add("cur");
    rows[i]?.scrollIntoView({ block: "nearest" });
    const l = t.links.find(
      (x) => (x.a.dev === e.dev && x.a.ifc === e.ifc) || (x.b.dev === e.dev && x.b.ifc === e.ifc),
    );
    if (state.tab === "workspace" && l) {
      const el = $(`[data-link="${l.id}"]`);
      el?.classList.add("hot");
      setTimeout(() => el?.classList.remove("hot"), 350);
    }
    setTimeout(step, 280);
  };
  if (state.tab !== "workspace")
    toast("Open the Workspace tab to watch the packets move; the trace rows highlight here");
  step();
}

// ---------------------------------------------------------------- device tables
async function tabTables(host) {
  const t = state.project.topology;
  const ids = Object.keys(t.devices);
  if (!state.selected || !t.devices[state.selected]) state.selected = ids[0];
  const kinds = [
    "routes",
    "arp",
    "mac",
    "stp",
    "ospf",
    "rip",
    "nat",
    "dhcp",
    "acls",
    "sessions",
    "counters",
  ];
  host.innerHTML = `<div class="card"><div class="row"><select id="dsel">${ids.map((i) => `<option ${i === state.selected ? "selected" : ""}>${i}</option>`).join("")}</select>${kinds.map((k) => `<button class="${state.tableKind === k ? "" : "ghost"}" data-k="${k}">${k}</button>`).join("")}<button class="ghost" id="rc">running-config</button></div><div id="tbl"></div></div>`;
  $("#dsel", host).onchange = (e) => {
    state.selected = e.target.value;
    renderTab();
  };
  $$("[data-k]", host).forEach((b) => {
    b.onclick = () => {
      state.tableKind = b.dataset.k;
      renderTab();
    };
  });
  $("#rc", host).onclick = guard(async () => {
    const r = await api(P(`/devices/${state.selected}/running-config`));
    $("#tbl", host).innerHTML = `<pre class="out">${esc(r.text)}</pre>`;
  });
  const r = await api(P(`/devices/${state.selected}/tables/${state.tableKind}`));
  const box = $("#tbl", host);
  const j = (o) => `<pre class="out">${esc(JSON.stringify(o, null, 2))}</pre>`;
  if (state.tableKind === "routes")
    box.innerHTML = table(
      ["Prefix", "Code", "AD/Metric", "Next hops"],
      r.routes.map((x) => [
        x.prefix,
        x.code,
        `${x.ad}/${x.metric}`,
        x.nextHops.map((h) => `${h.ip ?? "connected"} via ${esc(h.interface)}`).join("<br>"),
      ]),
    );
  else if (state.tableKind === "arp")
    box.innerHTML = table(
      ["IP", "MAC", "Interface", "Age (s)"],
      r.arp.map((x) => [x.ip, x.mac, esc(x.interface), x.ageSec]),
    );
  else if (state.tableKind === "mac")
    box.innerHTML = table(
      ["VLAN", "MAC", "Port", "Type"],
      r.mac.map((x) => [x.vlan, x.mac, esc(x.port), x.type]),
    );
  else if (state.tableKind === "nat")
    box.innerHTML = table(
      ["Proto", "Inside global", "Inside local", "Outside", "Idle (s)"],
      r.translations.map((x) => [
        x.protocol,
        x.insideGlobal,
        x.insideLocal,
        x.outsideGlobal,
        x.idleSec,
      ]),
    );
  else if (state.tableKind === "dhcp")
    box.innerHTML = `${table(
      ["Pool", "Network", "Usable", "Leased", "Use %"],
      r.pools.map((p) => [p.pool, p.network, p.usable, p.leased, p.utilisationPct]),
    )}${table(
      ["IP", "MAC", "State", "Expires (s)"],
      r.bindings.map((b) => [b.ip, b.mac, b.state, b.expiresInSec]),
    )}`;
  else if (state.tableKind === "sessions")
    box.innerHTML = table(
      ["Proto", "Source", "Destination", "Idle (s)"],
      r.sessions.map((s) => [
        s.proto,
        `${s.src}:${s.sport ?? ""}`,
        `${s.dst}:${s.dport ?? ""}`,
        s.idleSec,
      ]),
    );
  else if (state.tableKind === "acls")
    box.innerHTML =
      r.acls
        .map(
          (a) =>
            `<h4>${esc(a.name)} (${a.type})</h4>${table(
              ["Rule", "Hits"],
              a.rules.map((x) => [esc(x.text), x.hits]),
            )}${r.analysis[a.name]?.findings?.length ? `<p class="warn">${esc(JSON.stringify(r.analysis[a.name].findings))}</p>` : ""}`,
        )
        .join("") || '<p class="muted">No ACLs.</p>';
  else box.innerHTML = j(r);
}

// ---------------------------------------------------------------- captures
async function tabCaptures(host) {
  const list = (await api(P("/captures"))).captures;
  host.innerHTML = `<div class="grid g2"><div class="card"><h3>Captures</h3>${
    list.length
      ? table(
          ["Label", "Packets", "When", ""],
          list.map((c) => [
            esc(c.label),
            c.packets,
            new Date(c.createdAt).toLocaleTimeString(),
            `<button data-cap="${c.id}">Open</button> <button class="ghost" data-dl="${c.id}">.pcap</button> <button class="danger" data-rm="${c.id}">x</button>`,
          ]),
        )
      : '<p class="muted">Tick "capture" when sending traffic, or upload a .pcap here.</p>'
  }
    <div class="row"><input type="file" id="up" accept=".pcap"><button id="upGo" class="ghost">Analyse file</button></div></div><div class="card" id="capView"><h3>Packets</h3><p class="muted">Open a capture.</p></div></div>`;
  $$("[data-cap]", host).forEach((b) => {
    b.onclick = guard(() => openCapture(b.dataset.cap));
  });
  $$("[data-dl]", host).forEach((b) => {
    b.onclick = guard(async () => {
      const res = await api(P(`/captures/${b.dataset.dl}/pcap`), { raw: true });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(await res.blob());
      a.download = `${b.dataset.dl}.pcap`;
      a.click();
    });
  });
  $$("[data-rm]", host).forEach((b) => {
    b.onclick = guard(async () => {
      await api(P(`/captures/${b.dataset.rm}`), { method: "DELETE" });
      renderTab();
    });
  });
  $("#upGo", host).onclick = guard(async () => {
    const f = $("#up", host).files[0];
    if (!f) throw new Error("Choose a .pcap file");
    const a = await api("/pcap/analyse", {
      method: "POST",
      body: await f.arrayBuffer(),
      raw: true,
    });
    $("#capView", host).innerHTML = `<h3>${esc(f.name)}</h3>${analysisHtml(a)}`;
  });
}
async function openCapture(cid, filter = "") {
  const box = $("#capView");
  const [pk, an] = await Promise.all([
    api(P(`/captures/${cid}/packets?filter=${encodeURIComponent(filter)}&limit=300`)),
    api(P(`/captures/${cid}/analysis`)),
  ]);
  box.innerHTML = `<h3>Packets</h3><div class="row"><input id="flt" placeholder="filter: icmp, arp, dns, tcp.port==80, ip.addr==10.0.0.1, !arp" value="${esc(filter)}" size="40"><button id="fltGo" class="ghost">Apply</button><span class="muted">${pk.total} shown</span></div>
    <div style="max-height:300px;overflow:auto">${table(
      ["#", "Time", "Where", "Source", "Destination", "Proto", "Len", "Info"],
      pk.packets.map((p) => [
        p.no,
        p.t,
        esc(p.where),
        esc(p.src),
        esc(p.dst),
        p.protocol,
        p.length,
        esc(p.info),
      ]),
    )}</div><h3 style="margin-top:12px">Analysis</h3>${analysisHtml(an)}`;
  $("#fltGo").onclick = guard(() => openCapture(cid, $("#flt").value));
}
const analysisHtml = (
  a,
) => `<div class="muted">${a.packets} packets, ${a.bytes} bytes, ${a.durationMs} ms, ${a.broadcastFrames} broadcasts</div>${table(
  ["Protocol", "Packets", "Bytes", "%"],
  a.hierarchy.map((h) => [h.protocol, h.packets, h.bytes, h.percentBytes]),
)}
  ${
    a.anomalies.length
      ? `<h4>Anomalies</h4>${table(
          ["Severity", "Type", "Note"],
          a.anomalies.map((x) => [x.severity, x.type, esc(x.note)]),
        )}`
      : '<p class="ok">No anomalies found.</p>'
  }
  <h4>Conversations</h4>${table(
    ["Flow", "Packets", "Bytes"],
    a.conversations.slice(0, 15).map((c) => [esc(c.flow), c.packets, c.bytes]),
  )}`;

// ---------------------------------------------------------------- analysis
function tabAnalysis(host) {
  const t = state.project.topology;
  host.innerHTML = `<div class="card"><div class="row"><button data-a="health">Health report</button><button class="ghost" data-a="ipam">IPAM audit</button><button class="ghost" data-a="lint">Config lint</button><button class="ghost" data-a="redundancy">Redundancy</button><button class="ghost" data-a="reach">Reachability matrix</button><button class="ghost" data-a="comp">Compliance</button><button class="ghost" data-a="logs">Syslog</button>
    <select id="failSel">${t.links.map((l) => `<option value="${l.id}">${l.a.dev}-${l.b.dev} (${l.id})</option>`).join("")}</select><button class="ghost" data-a="fail">What if this link fails?</button>
    <input id="flows" size="34" placeholder="flows: PC1 SRV1 80; PC2 SRV1 60"><button class="ghost" data-a="traffic">Traffic / capacity</button>
    <select id="snapSel"></select><button class="ghost" data-a="diff">Diff vs snapshot</button></div><div id="aout"></div></div>`;
  api(P("/snapshots")).then((s) => {
    $("#snapSel", host).innerHTML =
      s.snapshots.map((x) => `<option value="${x.id}">${esc(x.label)}</option>`).join("") ||
      '<option value="">(no snapshots)</option>';
  });
  const out = $("#aout", host);
  $$("[data-a]", host).forEach((b) => {
    b.onclick = guard(async () => {
      out.innerHTML = '<p class="muted">Working...</p>';
      const k = b.dataset.a;
      if (k === "health") {
        const r = await api(P("/analysis/health"));
        out.innerHTML = `<h3>Grade ${r.grade} (${r.score}/100)</h3>${
          table(
            ["Severity", "Source", "Issue"],
            r.issues.map((i) => [i.severity, i.source, esc(i.message)]),
          ) || ""
        }<p class="muted">${JSON.stringify(r.stats)}</p>`;
      } else if (k === "ipam") {
        const r = await api(P("/analysis/ipam"));
        out.innerHTML = `${table(
          ["Subnet", "Used / usable", "%", "Members"],
          r.subnets.map((s) => [
            s.prefix,
            `${s.used} / ${s.usable}`,
            s.utilisationPct,
            esc(s.members.join("; ")),
          ]),
        )}${r.findings.map((f) => `<div class="${f.severity === "error" ? "err" : "warn"}">${esc(f.message)}</div>`).join("")}<p>Aggregated: ${r.aggregatedPrefixes.join(", ")}</p>`;
      } else if (k === "lint") {
        const r = await api(P("/analysis/lint"));
        out.innerHTML = `<p>${r.counts.error} errors, ${r.counts.warn} warnings, ${r.counts.info} notes</p>${table(
          ["Severity", "Device", "Finding", "Fix"],
          r.findings.map((f) => [f.severity, f.device, esc(f.message), esc(f.fix || "")]),
        )}`;
      } else if (k === "redundancy") {
        const r = await api(P("/analysis/redundancy"));
        out.innerHTML = `<p><b>${esc(r.summary)}</b></p>${table(
          ["Device", "Kind", "Splits network into", "Cut off"],
          r.singlePointsOfFailure.map((s) => [
            s.device,
            s.kind,
            s.wouldSplitInto,
            esc(s.isolated.join(", ")),
          ]),
        )}<p>Critical links: ${r.criticalLinks.map((l) => l.between.join("-")).join(", ") || "none"}</p>`;
      } else if (k === "reach") {
        const r = await api(P("/analysis/reachability"), { method: "POST", body: {} });
        out.innerHTML = `<p>${r.reachablePairs}/${r.totalPairs} pairs (${r.percent}%)</p><table><tr><th></th>${r.hosts.map((h) => `<th>${h}</th>`).join("")}</tr>${r.hosts
          .map(
            (a) =>
              `<tr><th>${a}</th>${r.hosts
                .map((b) => {
                  const c = r.cells[a][b];
                  return `<td class="cell-${c === "ok" ? "ok" : c === "self" ? "self" : "bad"}" title="${c}">${c === "ok" ? "yes" : c === "self" ? "-" : "no"}</td>`;
                })
                .join("")}</tr>`,
          )
          .join("")}</table>`;
      } else if (k === "fail") {
        const r = await api(P("/analysis/failure-impact"), {
          method: "POST",
          body: { link: $("#failSel", host).value },
        });
        out.innerHTML = `<h3>${esc(r.verdict)}</h3><p>${r.pairsBefore} -> ${r.pairsAfter} of ${r.pairsTotal} host pairs reachable</p>${r.lost.length ? `<p class="err">Lost: ${esc(r.lost.join(", "))}</p>` : ""}${table(
          ["Device", "Prefix", "Change", "Before", "After"],
          r.routeChanges.map((c) => [c.device, c.prefix, c.change, esc(c.was), esc(c.now || "-")]),
        )}${r.convergenceNotes.map((n) => `<p class="muted">${esc(n)}</p>`).join("")}`;
      } else if (k === "comp") {
        const r = await api(P("/analysis/compliance"), { method: "POST", body: {} });
        out.innerHTML = `<h3>Compliance ${r.score}%</h3><p>${r.bySeverity.error} errors, ${r.bySeverity.warn} warnings, ${r.bySeverity.info} notes <button id="fixAll" class="ghost">Apply automatic fixes</button></p>${table(
          ["Rule", "Severity", "Where", "Detail", "Auto-fix"],
          r.findings.map((f) => [
            f.rule,
            f.severity,
            esc(f.where),
            esc(f.detail),
            f.fixable ? "yes" : "manual",
          ]),
        )}`;
        $("#fixAll", out).onclick = guard(async () => {
          const x = await api(P("/compliance/remediate"), {
            method: "POST",
            body: { dryRun: false },
          });
          toast(`Compliance ${x.scoreBefore}% -> ${x.scoreAfter}%`);
          await reloadProject();
        });
      } else if (k === "logs") {
        const r = await api(P("/logs"));
        out.innerHTML = r.logs.length
          ? `<pre class="out">${esc(r.logs.map((l) => `${String(l.t).padStart(8)} ms  ${l.device.padEnd(8)} ${l.line}`).join("\n"))}</pre>`
          : '<p class="muted">No messages yet: change a link or an interface.</p>';
      } else if (k === "traffic") {
        const flows = $("#flows", host)
          .value.split(";")
          .map((x) => x.trim().split(/\s+/))
          .filter((x) => x.length === 3)
          .map(([from, to, mbps]) => ({ from, to, mbps: Number(mbps) }));
        if (!flows.length) throw new Error("Type flows as: PC1 SRV1 80; PC2 SRV1 60");
        const r = await api(P("/analysis/traffic"), { method: "POST", body: { flows } });
        out.innerHTML = `${table(
          ["Flow", "Demand", "Achieved", "Loss %", "Bottleneck", "Latency ms"],
          r.flows.map((f) => [
            esc(f.flow),
            f.demandMbps,
            f.achievedMbps,
            f.lossPct,
            esc(f.bottleneck ?? ""),
            f.latencyMs ?? "",
          ]),
        )}<h4>Links</h4>${table(
          ["Link", "Direction", "Util %", "Offered", "Carried", "Queue ms"],
          r.links.map((l) => [
            l.link,
            esc(l.direction),
            l.utilisationPct,
            l.offeredMbps,
            l.carriedMbps,
            l.queueDelayMs,
          ]),
        )}${r.advice.map((x) => `<p class="warn">${esc(x)}</p>`).join("")}<p class="muted">Fairness index ${r.fairness}</p>`;
      } else if (k === "diff") {
        const id = $("#snapSel", host).value;
        if (!id) throw new Error("Take a snapshot first");
        const r = await api(P(`/diff?from=${encodeURIComponent(id)}`));
        out.innerHTML =
          r.devices.length || r.linksAdded.length || r.linksRemoved.length
            ? `${r.devices.map((d) => `<h4>${d.device} (${d.status})</h4><pre class="out">${esc(d.patch)}</pre>`).join("")}<p>Links added: ${esc(r.linksAdded.join(", ") || "none")}; removed: ${esc(r.linksRemoved.join(", ") || "none")}</p>`
            : '<p class="ok">No difference from the snapshot.</p>';
      }
    });
  });
}

// ---------------------------------------------------------------- tools (stateless)
function tabTools(host) {
  host.innerHTML = `<div class="grid g2">
  <div class="card"><h3>Subnet calculator</h3><div class="row"><input id="cidr" value="192.168.10.77/26"><button id="subGo">Calculate</button></div><div id="subOut"></div></div>
  <div class="card"><h3>Route summarisation</h3><textarea id="aggIn" rows="3" style="width:100%">10.0.0.0/24
10.0.1.0/24
10.0.2.0/24
10.0.3.0/24</textarea><button id="aggGo">Summarise</button><div id="aggOut"></div></div>
  <div class="card"><h3>VLSM planner</h3><div class="row"><input id="vBase" value="192.168.0.0/24"></div><textarea id="vReq" rows="4" style="width:100%">Sales 100
Engineering 50
Management 10
WAN 2</textarea><button id="vGo">Plan</button><div id="vOut"></div></div>
  <div class="card"><h3>ACL tester</h3><textarea id="aclRules" rows="5" style="width:100%">permit tcp any any eq 80
deny ip 10.0.0.0 0.0.0.255 any
permit tcp 10.0.0.0 0.0.0.255 any eq 443
permit ip any any</textarea><textarea id="aclPk" rows="3" style="width:100%">10.0.0.5 8.8.8.8 tcp 443
10.9.9.9 8.8.8.8 udp 53</textarea><p class="muted">Packets: source destination protocol port</p><button id="aclGo">Test</button><div id="aclOut"></div></div>
  <div class="card"><h3>Frame decoder</h3><textarea id="hex" rows="3" style="width:100%" placeholder="paste hex bytes of an Ethernet frame"></textarea><button id="hexGo">Decode</button><div id="hexOut"></div></div></div>`;
  $("#subGo", host).onclick = guard(async () => {
    const r = await api("/tools/subnet", {
      method: "POST",
      body: { cidr: $("#cidr", host).value },
    });
    $("#subOut", host).innerHTML = `<div class="kv">${Object.entries(r)
      .map(([k, v]) => `<b>${esc(k)}</b><span>${esc(v)}</span>`)
      .join("")}</div>`;
  });
  $("#aggGo", host).onclick = guard(async () => {
    const r = await api("/tools/aggregate", {
      method: "POST",
      body: { prefixes: $("#aggIn", host).value.split(/\s+/).filter(Boolean) },
    });
    $("#aggOut", host).innerHTML =
      `<p>Exact: <b>${esc(r.aggregated.join(", "))}</b></p><p>One summary route: <b>${esc(r.singleSupernet.text)}</b> (${r.singleSupernet.wastedAddresses} extra addresses)</p>`;
  });
  $("#vGo", host).onclick = guard(async () => {
    const reqs = $("#vReq", host)
      .value.split("\n")
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => {
        const m = /^(.*\S)\s+(\d+)$/.exec(l);
        if (!m) throw new Error(`Bad line: ${l}`);
        return { name: m[1], hosts: Number(m[2]) };
      });
    const r = await api("/vlsm", {
      method: "POST",
      body: { base: $("#vBase", host).value, requirements: reqs },
    });
    $("#vOut", host).innerHTML = `${table(
      ["Name", "Prefix", "Range", "Gateway", "Spare"],
      r.allocations.map((a) => [esc(a.name), a.prefix, a.range, a.gateway, a.spare]),
    )}<p>Efficiency ${r.efficiencyPct}%, ${r.addressesFree} addresses free</p>`;
  });
  $("#aclGo", host).onclick = guard(async () => {
    const packets = $("#aclPk", host)
      .value.split("\n")
      .map((l) => l.trim().split(/\s+/))
      .filter((p) => p.length >= 3)
      .map(([src, dst, proto, port]) => ({
        src,
        dst,
        proto,
        dport: port ? Number(port) : undefined,
      }));
    const r = await api("/tools/acl-test", {
      method: "POST",
      body: { rules: $("#aclRules", host).value, packets },
    });
    $("#aclOut", host).innerHTML = `${table(
      ["Packet", "Decision", "Matched"],
      r.results.map((x) => [
        `${x.packet.src} -> ${x.packet.dst} ${x.packet.proto}/${x.packet.dport ?? ""}`,
        `<b class="${x.action === "permit" ? "ok" : "err"}">${x.action}</b>`,
        esc(x.matched),
      ]),
    )}${r.analysis?.findings?.length ? `<h4>Analysis</h4><pre class="out">${esc(JSON.stringify(r.analysis.findings, null, 1))}</pre>` : ""}`;
  });
  $("#hexGo", host).onclick = guard(async () => {
    const r = await api("/tools/frame-decode", {
      method: "POST",
      body: { hex: $("#hex", host).value },
    });
    $("#hexOut", host).innerHTML =
      `<p><b>${esc(r.summary)}</b> (${r.protocol})</p><pre class="out">${esc(JSON.stringify(r.frame, null, 1))}</pre>`;
  });
}

// ---------------------------------------------------------------- subnetting practice
async function tabPractice(host) {
  const st = await api("/practice/stats");
  host.innerHTML = `<div class="grid g2"><div class="card"><h3>Subnetting practice</h3><div class="row"><select id="pType"><option value="mixed">mixed</option><option>subnet</option><option>mask</option><option>which-subnet</option><option>summarise</option><option>host-prefix</option><option>binary</option></select><select id="pLevel"><option>easy</option><option selected>medium</option><option>hard</option></select><input id="pCount" type="number" value="5" min="1" max="20" style="width:60px"><button id="pGo">New exercise</button></div><div id="pQs"></div></div>
  <div class="card"><h3>My progress</h3><p>${st.sessions} sessions, ${st.max ? Math.round((100 * st.score) / st.max) : 0}% overall</p>${table(
    ["Type", "Right", "Asked"],
    Object.entries(st.byType).map(([k, v]) => [k, v.right, v.total]),
  )}</div></div>`;
  $("#pGo", host).onclick = guard(async () => {
    const g = await api("/practice/new", {
      method: "POST",
      body: {
        type: $("#pType", host).value,
        level: $("#pLevel", host).value,
        count: Number($("#pCount", host).value),
      },
    });
    $("#pQs", host).innerHTML =
      `${g.questions.map((q) => `<div class="card"><b>${q.id}</b> <span class="tag">${q.type}</span><pre class="out">${esc(q.prompt)}</pre><div class="kv">${q.fields.map((f) => `<b>${f}</b><input data-q="${q.id}" data-f="${f}">`).join("")}</div><div id="r-${q.id}"></div></div>`).join("")}<button id="pCheck">Check answers</button><p id="pScore"></p>`;
    $("#pCheck", host).onclick = guard(async () => {
      const answers = {};
      $$("[data-q]", host).forEach((i) => {
        (answers[i.dataset.q] ||= {})[i.dataset.f] = i.value;
      });
      const r = await api("/practice/check", {
        method: "POST",
        body: { type: g.type, level: g.level, count: g.count, seed: g.seed, answers },
      });
      $("#pScore", host).innerHTML =
        `<b class="${r.percent >= 70 ? "ok" : "warn"}">${r.score}/${r.max} (${r.percent}%)</b>`;
      for (const x of r.results) {
        $(`#r-${x.id}`, host).innerHTML = x.allCorrect
          ? '<span class="ok">All correct</span>'
          : `<span class="err">Not quite.</span> Expected: ${esc(JSON.stringify(x.expected))}<br><span class="muted">${esc(x.explanation)}</span>`;
      }
    });
  });
}

// ---------------------------------------------------------------- scenario panel
function tabScenario(host) {
  const s = state.project.scenario;
  if (!s) {
    host.innerHTML = '<div class="card">This project is not a scenario.</div>';
    return;
  }
  const g = s.lastGrade;
  const result = new Map((g?.results || []).map((r) => [r.id, r.passed]));
  host.innerHTML = `<div class="grid g2"><div class="card"><h3>${esc(s.title)} <span class="tag ${s.level}">${s.level}</span></h3><p>${esc(s.briefing)}</p>
    <h4>Reported symptoms</h4><ul>${s.faults.map((f) => `<li>${esc(f.symptom)}</li>`).join("") || '<li class="muted">None reported: build it yourself.</li>'}</ul>
    <div class="row"><button id="grade">Check my work</button><button class="ghost" id="hint">Get a hint (-5%)</button><button class="ghost" id="toWs">Open workspace</button></div>
    <div id="hints">${(s.hintsRevealed || []).map((h, i) => `<p><b>Hint ${i + 1}:</b> ${esc(h)}</p>`).join("")}</div></div>
    <div class="card"><h3>Objectives ${g ? `<span class="${g.passedAll ? "ok" : "warn"}">${g.score}/${g.max} (${g.percent}%)</span>` : ""}</h3>
    ${s.objectives.map((o) => `<div class="obj"><span class="st">${result.has(o.id) ? (result.get(o.id) ? '<span class="ok">&#10003;</span>' : '<span class="err">&#10007;</span>') : "&#9675;"}</span><span style="flex:1">${esc(o.title)}</span><span class="muted">${o.points} pt</span></div>`).join("")}
    <p class="muted">Hints used: ${s.hintsUsed}. ${g?.passedAll ? "All objectives met: well done!" : ""}</p><div id="gradeOut"></div>
    ${state.me.role !== "student" ? '<div class="row"><button class="ghost" id="reveal">Show causes and solution</button><button class="ghost" id="solve">Apply solution</button></div><pre class="out" id="revOut" hidden></pre>' : ""}</div></div>`;
  $("#toWs", host).onclick = () => {
    state.tab = "workspace";
    renderTabs();
    renderTab();
  };
  $("#grade", host).onclick = guard(async () => {
    const r = await api(P("/grade"), { method: "POST", body: {} });
    await reloadProject();
    $("#gradeOut", $("#app")).innerHTML = table(
      ["Check", "Result"],
      r.results.map((x) => [
        esc(x.title),
        `<span class="${x.passed ? "ok" : "err"}">${x.passed ? "pass" : "fail"}</span> ${esc(x.detail)}`,
      ]),
    );
  });
  $("#hint", host).onclick = guard(async () => {
    const r = await api(P("/hint"), { method: "POST", body: {} });
    if (!r.hint) {
      toast(r.note);
      return;
    }
    await reloadProject();
  });
  if (state.me.role !== "student") {
    $("#reveal", host).onclick = guard(async () => {
      const r = await api(P("/solution"));
      const o = $("#revOut", host);
      o.hidden = false;
      o.textContent = `Causes:\n- ${r.causes.join("\n- ")}\n\nSolution:\n${r.solution.map((x) => `${x.device}:\n${x.config || x.shell.join("\n")}`).join("\n")}`;
    });
    $("#solve", host).onclick = guard(async () => {
      const r = await api(P("/solve"), { method: "POST", body: {} });
      toast(`Solution applied (${r.grade.score}/${r.grade.max})`);
      await reloadProject();
    });
  }
}

// ---------------------------------------------------------------- live feed and trainer
function tabLive(host) {
  host.innerHTML = `<div class="card"><h3>Live activity on this project</h3>${state.live.length ? state.live.map((l) => `<div>${esc(l)}</div>`).join("") : '<p class="muted">Waiting for activity. Trainers and learners working on the same project appear here.</p>'}</div>`;
}
async function tabTrainer(host) {
  const [ov, lr] = await Promise.all([api("/admin/overview"), api("/admin/learners")]);
  host.innerHTML = `<div class="grid g3"><div class="card"><h3>${ov.users}</h3><span class="muted">learners</span></div><div class="card"><h3>${ov.projects}</h3><span class="muted">projects</span></div><div class="card"><h3>${ov.scenarioAttempts}</h3><span class="muted">scenario attempts</span></div></div>
  <div class="card"><h3>Learners</h3>${table(
    ["Learner", "Projects", "Completed", "Storage (MB)", ""],
    lr.learners.map((l) => [
      esc(l.id),
      l.projects,
      `${l.completed}/${l.total}`,
      l.storageMb,
      `<button class="ghost" data-view="${esc(l.id)}">Browse</button>`,
    ]),
  )}<div id="learnerProjects"></div></div>
  <div class="card"><h3>Scenario statistics</h3><div class="row"><select id="stSel">${(state.catalogue?.scenarios || []).map((s) => `<option value="${s.id}">${esc(s.title)}</option>`).join("")}</select><button id="stGo" class="ghost">Show</button></div><div id="stOut"></div></div>`;
  $$("[data-view]", host).forEach((b) => {
    b.onclick = guard(async () => {
      const r = await api(`/projects?owner=${encodeURIComponent(b.dataset.view)}`);
      $("#learnerProjects", host).innerHTML = `<h4>${esc(b.dataset.view)}</h4>${table(
        ["Project", "Scenario", "Grade", ""],
        r.projects.map((p) => [
          esc(p.name),
          esc(p.scenario || p.template || ""),
          p.grade ? `${p.grade.score}/${p.grade.max}` : "-",
          `<button data-watch="${p.id}">Open</button>`,
        ]),
      )}`;
      $$("[data-watch]", host).forEach((w) => {
        w.onclick = guard(() => openProject(w.dataset.watch, b.dataset.view));
      });
    });
  });
  $("#stGo", host).onclick = guard(async () => {
    const r = await api(`/admin/scenarios/${$("#stSel", host).value}/stats`);
    $("#stOut", host).innerHTML =
      `<p>${r.learners} learners, ${r.solved} solved (${r.solveRatePct}%), median ${r.medianSolveSeconds ?? "-"} s, average hints ${r.avgHintsOnSolve ?? "-"}</p>${table(
        ["Learner", "Best"],
        r.leaderboard.map((x) => [esc(x.learner), `${x.score}/${x.max}`]),
      )}`;
  });
}

// ---------------------------------------------------------------- start
async function start() {
  if (!state.token) {
    $("#login").hidden = false;
    $("#app").hidden = true;
    return;
  }
  try {
    const h = await api("/catalogue");
    state.catalogue = h;
    const payload = JSON.parse(
      atob(state.token.split(".")[0].replace(/-/g, "+").replace(/_/g, "/")),
    );
    state.me = { id: payload.id, role: payload.role, name: payload.name };
    $("#login").hidden = true;
    $("#app").hidden = false;
    renderTabs();
    renderTab();
    connectSocket();
  } catch (e) {
    if (e.status === 401) {
      localStorage.removeItem("netlab_token");
      state.token = "";
      $("#loginErr").textContent = "That token was not accepted.";
    } else $("#loginErr").textContent = e.message;
    $("#login").hidden = false;
    $("#app").hidden = true;
  }
}
$("#tokenSave").onclick = () => {
  state.token = $("#tokenInput").value.trim();
  localStorage.setItem("netlab_token", state.token);
  start();
};
start();
