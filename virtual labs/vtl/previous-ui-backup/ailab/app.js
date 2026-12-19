// AILAB console. Plain ES modules, no build step. Talks to /api/v1/ailab and streams live job / run / model events over
// the /ws/ailab socket (with automatic reconnect that resumes from the last sequence number of every followed topic).
const API = `${location.origin}/api/v1/ailab`;
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
  );
const state = {
  token: localStorage.getItem("ailab_token") || "",
  caps: null,
  me: null,
  tab: "overview",
  follow: new Map(),
  listeners: new Map(),
  ws: null,
};

// ---------------------------------------------------------------- API
async function api(path, { method = "GET", body = null } = {}) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${state.token}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text };
  }
  if (!res.ok) {
    const e = new Error(data?.error || `HTTP ${res.status}`);
    e.status = res.status;
    e.details = data?.details;
    throw e;
  }
  return data;
}

function toast(msg, ms = 4000) {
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

// ---------------------------------------------------------------- realtime
function connectSocket() {
  const proto = location.protocol === "https:" ? "wss" : "ws";
  const ws = new WebSocket(
    `${proto}://${location.host}/ws/ailab?token=${encodeURIComponent(state.token)}`,
  );
  state.ws = ws;
  ws.onopen = () => {
    setConn(true);
    for (const [topic, last] of state.follow)
      ws.send(JSON.stringify({ t: "sub", topic, since: last }));
  };
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.t === "event") {
      state.follow.set(msg.topic, msg.seq);
      for (const fn of state.listeners.get(msg.topic) || []) fn(msg);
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

function follow(topic, fn) {
  if (!state.follow.has(topic)) state.follow.set(topic, 0);
  if (!state.listeners.has(topic)) state.listeners.set(topic, new Set());
  state.listeners.get(topic).add(fn);
  if (state.ws?.readyState === 1) state.ws.send(JSON.stringify({ t: "sub", topic, since: 0 }));
  return () => {
    state.listeners.get(topic)?.delete(fn);
  };
}

function setConn(on) {
  $("#dot").classList.toggle("on", on);
  $("#connText").textContent = on ? "live" : "reconnecting…";
}

// ---------------------------------------------------------------- charts
function lineChart(canvas, series, { height = 180, title = "" } = {}) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth || 400;
  canvas.width = w * dpr;
  canvas.height = height * dpr;
  canvas.style.height = `${height}px`;
  const c = canvas.getContext("2d");
  c.scale(dpr, dpr);
  const css = getComputedStyle(document.documentElement);
  const colors = ["#4cc2ff", "#3fb950", "#d29922", "#f85149", "#a371f7", "#ff7b72"];
  c.clearRect(0, 0, w, height);
  const pts = series.flatMap((s) => s.points);
  if (!pts.length) {
    c.fillStyle = css.getPropertyValue("--muted");
    c.fillText("waiting for data…", 12, 24);
    return;
  }
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]).filter(Number.isFinite);
  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs) || 1;
  const y0 = Math.min(...ys);
  const y1 = Math.max(...ys);
  const pad = { l: 44, r: 10, t: 22, b: 20 };
  const sx = (x) => pad.l + ((x - x0) / (x1 - x0 || 1)) * (w - pad.l - pad.r);
  const sy = (y) => height - pad.b - ((y - y0) / (y1 - y0 || 1)) * (height - pad.t - pad.b);
  c.strokeStyle = css.getPropertyValue("--line");
  c.fillStyle = css.getPropertyValue("--muted");
  c.font = "11px system-ui";
  for (let i = 0; i <= 4; i++) {
    const y = y0 + ((y1 - y0) * i) / 4;
    c.beginPath();
    c.moveTo(pad.l, sy(y));
    c.lineTo(w - pad.r, sy(y));
    c.stroke();
    c.fillText(Math.abs(y) >= 100 ? y.toFixed(0) : y.toPrecision(3), 4, sy(y) + 4);
  }
  c.fillText(title, pad.l, 13);
  series.forEach((s, i) => {
    c.strokeStyle = colors[i % colors.length];
    c.lineWidth = 1.8;
    c.beginPath();
    s.points.forEach((p, k) => (k ? c.lineTo(sx(p[0]), sy(p[1])) : c.moveTo(sx(p[0]), sy(p[1]))));
    c.stroke();
    c.fillStyle = colors[i % colors.length];
    c.fillText(s.name, w - pad.r - 8 - s.name.length * 6, 13 + i * 12);
  });
}

// ---------------------------------------------------------------- views
const TABS = [
  "overview",
  "datasets",
  "train",
  "jobs",
  "experiments",
  "models",
  "playground",
  "notebook",
];
const views = {};

function renderTabs() {
  $("#tabs").innerHTML = TABS.map(
    (t) => `<button data-tab="${t}" class="${state.tab === t ? "on" : ""}">${t}</button>`,
  ).join("");
  $("#tabs").onclick = (e) => {
    const t = e.target.dataset?.tab;
    if (t) {
      state.tab = t;
      renderTabs();
      show();
    }
  };
}

async function show() {
  const host = $("#app");
  host.innerHTML = '<p class="muted">Loading…</p>';
  state.cleanup?.();
  state.cleanup = null;
  try {
    await views[state.tab](host);
  } catch (e) {
    host.innerHTML = `<p class="err">${esc(e.message)}</p>`;
  }
}

views.overview = async (host) => {
  const [me, h] = await Promise.all([api("/me"), fetch(`${API}/health`).then((r) => r.json())]);
  state.me = me;
  host.innerHTML = `<div class="grid">
    <div class="card"><h3>You</h3><p>${esc(me.user.id)} <span class="pill">${esc(me.user.role)}</span></p>
      <p class="muted">Storage ${(me.storage.usedBytes / 1048576).toFixed(1)} of ${me.limits.quotaMb} MB</p><div class="bar"><i style="width:${Math.min(100, me.storage.percent)}%"></i></div></div>
    <div class="card"><h3>Your work</h3><p>${me.counts.datasets} datasets · ${me.counts.models} models · ${me.counts.experiments} experiments · ${me.counts.activeJobs} active jobs</p></div>
    <div class="card"><h3>Service</h3><p>v${esc(h.version)} · workers ${h.jobs.busy}/${h.jobs.configured} busy · queue ${h.queue}</p><p class="muted">${h.hub.sockets} sockets, ${h.hub.topics} live topics</p></div>
  </div>
  <div class="card" style="margin-top:12px"><h3>What the lab can do</h3><p class="muted">${state.caps.algorithms.supervised.length} supervised algorithms, ${state.caps.algorithms.unsupervised.length} unsupervised, ${state.caps.jobTypes.length} job types:</p>
    <table><tbody>${state.caps.jobTypes.map((j) => `<tr><td><code>${esc(j.type)}</code></td><td class="muted">${esc(j.description)}</td></tr>`).join("")}</tbody></table></div>`;
};

views.datasets = async (host) => {
  const { datasets } = await api("/datasets");
  host.innerHTML = `<div class="grid">
    <div class="card"><h3>Your datasets</h3><table><thead><tr><th>Name</th><th>Rows × cols</th><th>Target</th><th></th></tr></thead><tbody>${datasets.map((d) => `<tr><td>${esc(d.name)} <span class="muted">v${d.version}</span><br><code class="muted">${d.id}</code></td><td>${d.rows} × ${d.cols}</td><td>${esc(d.target || "—")}</td><td><button class="btn small alt" data-view="${d.id}">profile</button> <button class="btn small alt" data-del="${d.id}">delete</button></td></tr>`).join("") || '<tr><td colspan="4" class="muted">None yet.</td></tr>'}</tbody></table></div>
    <div class="card"><h3>Create from a generator</h3><label>Name</label><input id="gName" placeholder="moons-300"><label>Generator</label><select id="gKind">${state.caps.generators.map((g) => `<option value="${g.kind}">${g.kind} — ${esc(g.description)}</option>`).join("")}</select><label>Rows</label><input id="gN" type="number" value="400"><button class="btn" id="gGo">Generate</button></div>
    <div class="card"><h3>Upload CSV</h3><label>Name</label><input id="uName"><label>Target column (optional)</label><input id="uTarget"><label>File</label><input id="uFile" type="file" accept=".csv,text/csv"><button class="btn" id="uGo">Upload</button></div>
  </div><div id="profile"></div>`;
  $("#gGo", host).onclick = guard(async () => {
    await api("/datasets", {
      method: "POST",
      body: {
        name: $("#gName", host).value || `${$("#gKind", host).value}-${Date.now() % 10000}`,
        synth: { kind: $("#gKind", host).value, params: { n: Number($("#gN", host).value) } },
      },
    });
    toast("Dataset created");
    show();
  });
  $("#uGo", host).onclick = guard(async () => {
    const f = $("#uFile", host).files[0];
    if (!f) throw new Error("Choose a CSV file");
    const q = new URLSearchParams({
      name: $("#uName", host).value || f.name.replace(/\.csv$/i, ""),
      target: $("#uTarget", host).value,
    });
    const r = await fetch(`${API}/datasets/upload?${q}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${state.token}`, "Content-Type": "text/csv" },
      body: await f.text(),
    });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error);
    toast("Uploaded");
    show();
  });
  host.onclick = guard(async (e) => {
    if (e.target.dataset.del) {
      await api(`/datasets/${e.target.dataset.del}`, { method: "DELETE" });
      show();
    }
    if (e.target.dataset.view) {
      const p = await api(`/datasets/${e.target.dataset.view}/profile`);
      $("#profile", host).innerHTML =
        `<div class="card"><h3>Profile: ${esc(p.name)}</h3>${p.warnings.map((w) => `<p class="${w.level === "high" ? "err" : "muted"}">• ${esc(w.message)}</p>`).join("") || '<p class="muted">No data-quality warnings.</p>'}
        <table><thead><tr><th>Column</th><th>Type</th><th>Missing</th><th>Unique</th><th>Summary</th></tr></thead><tbody>${p.columns
          .map(
            (c) =>
              `<tr><td>${esc(c.name)}</td><td>${c.type}</td><td>${c.missingPct}%</td><td>${c.unique}</td><td class="muted">${
                c.type === "numeric"
                  ? `mean ${(c.stats.mean ?? 0).toPrecision(4)}, sd ${(c.stats.std ?? 0).toPrecision(3)}, range ${c.stats.min}…${c.stats.max}`
                  : (c.stats.top || [])
                      .slice(0, 3)
                      .map((t) => `${esc(t.value)} (${Math.round(t.share * 100)}%)`)
                      .join(", ")
              }</td></tr>`,
          )
          .join("")}</tbody></table></div>`;
    }
  });
};

function watchJob(job, host) {
  const box = document.createElement("div");
  box.className = "card";
  box.style.marginTop = "12px";
  box.innerHTML = `<h3>Job ${esc(job.id)} <span class="pill running" id="st">queued</span></h3><div class="bar"><i id="pg" style="width:0"></i></div><p class="muted" id="msg"></p><div class="grid"><canvas id="c1"></canvas><canvas id="c2"></canvas></div><pre id="log" hidden></pre><button class="btn alt small" id="cancel">cancel</button><pre id="result" hidden></pre>`;
  host.append(box);
  const series = {};
  const draw = () => {
    const groups = [
      [
        "train_loss",
        "val_loss",
        "loss",
        "test_loss",
        "trial_score",
        "best_so_far",
        "inertia",
        "kl_divergence",
      ],
      [
        "val_accuracy",
        "val_rmse",
        "oob_score",
        "perplexity",
        "moving_average",
        "test_accuracy",
        "train_accuracy",
        "silhouette_by_k",
        "candidate_score",
      ],
    ];
    ["c1", "c2"].forEach((id, i) =>
      lineChart(
        $(`#${id}`, box),
        groups[i].filter((k) => series[k]).map((k) => ({ name: k, points: series[k] })),
        { title: i ? "quality" : "loss" },
      ),
    );
  };
  const off = [];
  off.push(
    follow(`job:${job.id}`, ({ type, data }) => {
      if (type === "progress") {
        $("#pg", box).style.width = `${Math.round(data.fraction * 100)}%`;
        $("#msg", box).textContent = data.message;
      }
      if (type === "started") {
        $("#st", box).textContent = "running";
      }
      if (type === "metrics") {
        for (const m of data.entries) {
          (series[m.key] ||= []).push([m.step ?? series[m.key].length, m.value]);
        }
        draw();
      }
      if (type === "log") {
        const l = $("#log", box);
        l.hidden = false;
        l.textContent += `${data.line}\n`;
      }
      if (type === "done") {
        const st = $("#st", box);
        st.textContent = data.status;
        st.className = `pill ${data.status}`;
        $("#pg", box).style.width = "100%";
        if (data.status === "succeeded")
          api(`/jobs/${job.id}/result`)
            .then((r) => {
              const el = $("#result", box);
              el.hidden = false;
              el.textContent = JSON.stringify(
                r,
                (k, v) => (Array.isArray(v) && v.length > 40 ? `[${v.length} items]` : v),
                2,
              );
            })
            .catch(() => {});
        else $("#msg", box).textContent = data.error?.message || "";
      }
      if (!["progress", "metrics", "log", "done", "started", "queued"].includes(type)) {
        const l = $("#log", box);
        l.hidden = false;
        l.textContent += `${type}: ${JSON.stringify(data).slice(0, 160)}\n`;
        l.scrollTop = l.scrollHeight;
      }
    }),
  );
  $("#cancel", box).onclick = guard(() => api(`/jobs/${job.id}`, { method: "DELETE" }));
  const prev = state.cleanup;
  state.cleanup = () => {
    off.forEach((f) => f());
    prev?.();
  };
}

views.train = async (host) => {
  const { datasets } = await api("/datasets");
  const sup = state.caps.algorithms.supervised;
  host.innerHTML = `<div class="grid"><div class="card"><h3>Train a model</h3>
    <label>Dataset</label><select id="tDs">${datasets.map((d) => `<option value="${d.id}" data-target="${esc(d.target || "")}">${esc(d.name)} v${d.version}</option>`).join("")}</select>
    <div class="row"><div><label>Target column</label><input id="tTarget"></div><div><label>Algorithm</label><select id="tAlgo">${sup.map((a) => `<option value="${a.id}">${esc(a.name)}</option>`).join("")}</select></div></div>
    <label>Hyper-parameters (JSON)</label><textarea id="tParams">{}</textarea>
    <div class="row"><div><label>Register as model (name)</label><input id="tReg" placeholder="optional"></div><div><label>Cross-validation folds</label><input id="tCv" type="number" value="0"></div></div>
    <div class="row"><label><input type="checkbox" id="tCal" style="width:auto"> calibrate</label><label><input type="checkbox" id="tLc" style="width:auto"> learning curve</label></div>
    <button class="btn" id="tGo">Train</button> <button class="btn alt" id="tAuto">AutoML (60 s)</button></div>
    <div class="card"><h3>Algorithm parameters</h3><div id="tHelp" class="muted"></div></div></div><div id="watch"></div>`;
  const syncTarget = () => {
    const o = $("#tDs", host).selectedOptions[0];
    if (o) $("#tTarget", host).value = o.dataset.target || "";
  };
  const syncHelp = () => {
    const a = sup.find((x) => x.id === $("#tAlgo", host).value);
    $("#tHelp", host).innerHTML = `<p>${esc(a.description)}</p><table><tbody>${
      Object.entries(a.params)
        .map(
          ([k, p]) =>
            `<tr><td><code>${k}</code></td><td>${p.type}${p.choices ? ` (${p.choices.join("|")})` : ""}</td><td class="muted">default ${esc(JSON.stringify(p.default))} — ${esc(p.description)}</td></tr>`,
        )
        .join("") || '<tr><td class="muted">No tunable parameters.</td></tr>'
    }</tbody></table>`;
  };
  $("#tDs", host).onchange = syncTarget;
  $("#tAlgo", host).onchange = syncHelp;
  syncTarget();
  syncHelp();
  const submit = (type) =>
    guard(async () => {
      const spec = { datasetId: $("#tDs", host).value, target: $("#tTarget", host).value };
      if (type === "train") {
        spec.algorithm = $("#tAlgo", host).value;
        spec.params = JSON.parse($("#tParams", host).value || "{}");
        if (Number($("#tCv", host).value) > 1) spec.cv = { k: Number($("#tCv", host).value) };
        spec.calibrate = $("#tCal", host).checked;
        spec.learningCurve = $("#tLc", host).checked;
      } else spec.budgetSeconds = 60;
      const reg = $("#tReg", host).value.trim();
      const job = await api("/jobs", {
        method: "POST",
        body: { type, spec, ...(reg ? { register: { name: reg } } : {}) },
      });
      $("#watch", host).innerHTML = "";
      watchJob(job, $("#watch", host));
    })();
  $("#tGo", host).onclick = () => submit("train");
  $("#tAuto", host).onclick = () => submit("automl");
};

views.jobs = async (host) => {
  const { jobs } = await api("/jobs");
  host.innerHTML = `<div class="card"><h3>Jobs</h3><table><thead><tr><th>Job</th><th>Type</th><th>Status</th><th>Started</th><th></th></tr></thead><tbody>${jobs.map((j) => `<tr><td><code>${j.id}</code></td><td>${j.type}</td><td><span class="pill ${j.status}">${j.status}</span></td><td class="muted">${esc(j.createdAt.slice(11, 19))} ${j.durationMs ? `(${(j.durationMs / 1000).toFixed(1)}s)` : ""}</td><td><button class="btn small alt" data-watch="${j.id}">open</button></td></tr>`).join("") || '<tr><td colspan="5" class="muted">No jobs yet.</td></tr>'}</tbody></table></div><div id="watch"></div>`;
  host.onclick = guard(async (e) => {
    const id = e.target.dataset.watch;
    if (!id) return;
    const job = await api(`/jobs/${id}`);
    $("#watch", host).innerHTML = "";
    watchJob(job, $("#watch", host));
    const ev = await api(`/jobs/${id}/events?limit=500`);
    void ev;
  });
};

views.experiments = async (host) => {
  const { experiments } = await api("/experiments");
  host.innerHTML = `<div class="grid"><div class="card"><h3>Experiments</h3><table><tbody>${experiments.map((e) => `<tr><td>${esc(e.name)}</td><td>${e.runs} runs</td><td><button class="btn small alt" data-exp="${e.id}">open</button></td></tr>`).join("") || '<tr><td class="muted">Runs are tracked automatically when you submit jobs.</td></tr>'}</tbody></table></div><div class="card" id="runs"><h3>Runs</h3><p class="muted">Choose an experiment.</p></div></div><div id="cmp"></div>`;
  host.onclick = guard(async (e) => {
    if (e.target.dataset.exp) {
      const x = await api(`/experiments/${e.target.dataset.exp}`);
      $("#runs", host).innerHTML =
        `<h3>${esc(x.name)}</h3><table><thead><tr><th></th><th>Run</th><th>Algorithm</th><th>Status</th><th>Last metrics</th></tr></thead><tbody>${x.runs
          .map(
            (r) =>
              `<tr><td><input type="checkbox" class="pick" value="${r.id}" style="width:auto"></td><td>${esc(r.name)}</td><td>${esc(r.algorithm || "")}</td><td><span class="pill ${r.status}">${r.status}</span></td><td class="muted">${Object.entries(
                r.last,
              )
                .slice(0, 4)
                .map(([k, v]) => `${k}=${Number(v).toPrecision(4)}`)
                .join(" ")}</td></tr>`,
          )
          .join("")}</tbody></table><button class="btn small" id="cmpGo">Compare selected</button>`;
      $("#cmpGo", host).onclick = guard(async () => {
        const ids = [...host.querySelectorAll(".pick:checked")].map((c) => c.value);
        const c = await api("/runs/compare", { method: "POST", body: { ids } });
        $("#cmp", host).innerHTML =
          `<div class="card" style="margin-top:12px"><h3>Comparison</h3><p class="muted">Differing parameters: ${c.differingParams.map(esc).join(", ") || "none"}</p><table><thead><tr><th>Metric</th>${c.runs.map((r) => `<th>${esc(r.name)}</th>`).join("")}</tr></thead><tbody>${c.metrics.map((m) => `<tr><td>${esc(m.metric)}</td>${m.last.map((v) => `<td>${v === null ? "—" : Number(v).toPrecision(4)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
      });
    }
  });
};

views.models = async (host) => {
  const { models } = await api("/models");
  host.innerHTML = `<div class="grid"><div class="card"><h3>Registry</h3><table><thead><tr><th>Model</th><th>Task</th><th>Prod</th><th></th></tr></thead><tbody>${models.map((m) => `<tr><td>${esc(m.name)}<br><span class="muted">${esc(m.algorithm)} · ${m.versions} versions</span></td><td>${m.task}</td><td>${m.production ? `v${m.production}` : "—"}</td><td><button class="btn small alt" data-open="${esc(m.name)}">open</button></td></tr>`).join("") || '<tr><td colspan="4" class="muted">Train a model with “Register as model” filled in.</td></tr>'}</tbody></table></div><div class="card" id="mdl"><p class="muted">Choose a model.</p></div></div>`;
  host.onclick = guard(async (e) => {
    const name = e.target.dataset.open;
    if (name) openModel(host, name);
    if (e.target.dataset.stage) {
      await api(`/models/${e.target.dataset.name}/versions/${e.target.dataset.v}/stage`, {
        method: "POST",
        body: { stage: e.target.dataset.stage, reason: "console" },
      });
      openModel(host, e.target.dataset.name);
    }
  });
};

async function openModel(host, name) {
  const m = await api(`/models/${name}`);
  let schema = null;
  try {
    schema = await api(`/models/${name}/schema`);
  } catch {
    /* no production version yet */
  }
  const box = $("#mdl", host);
  box.innerHTML = `<h3>${esc(name)}</h3><table><thead><tr><th>v</th><th>Stage</th><th>Metrics</th><th></th></tr></thead><tbody>${m.versions
    .map(
      (v) =>
        `<tr><td>${v.version}</td><td><span class="pill ${v.stage}">${v.stage}</span></td><td class="muted">${Object.entries(
          v.metrics || {},
        )
          .slice(0, 3)
          .map(([k, x]) => `${k}=${Number(x).toPrecision(3)}`)
          .join(
            " ",
          )}</td><td><button class="btn small alt" data-name="${esc(name)}" data-v="${v.version}" data-stage="staging">staging</button> <button class="btn small alt" data-name="${esc(name)}" data-v="${v.version}" data-stage="production">production</button></td></tr>`,
    )
    .join("")}</tbody></table>
    <label>Try a prediction (JSON record)</label><textarea id="pRec">${esc(JSON.stringify(schema?.example || {}, null, 2))}</textarea><button class="btn" id="pGo">Predict</button> <label style="display:inline"><input type="checkbox" id="pEx" style="width:auto"> explain</label><pre id="pOut" hidden></pre><canvas id="mon" style="margin-top:10px"></canvas><pre id="evts" style="max-height:140px"></pre>`;
  $("#pGo", box).onclick = guard(async () => {
    const out = await api(`/models/${name}/predict`, {
      method: "POST",
      body: { record: JSON.parse($("#pRec", box).value), explain: $("#pEx", box).checked },
    });
    const el = $("#pOut", box);
    el.hidden = false;
    el.textContent = JSON.stringify(out, null, 2);
  });
  const lat = [];
  const off = follow(`model:${state.me.user.id}.${name}`, ({ type, data }) => {
    const e = $("#evts", box);
    if (e) {
      e.textContent =
        `${new Date().toLocaleTimeString()} ${type} ${JSON.stringify(data).slice(0, 140)}\n${e.textContent}`.slice(
          0,
          4000,
        );
    }
  });
  const timer = setInterval(async () => {
    try {
      const mon = await api(`/models/${name}/monitor`);
      const v = mon.versions.at(-1);
      if (v?.latencyMs) {
        lat.push([lat.length, v.latencyMs.p95]);
        lineChart($("#mon", box), [{ name: "p95 latency ms", points: lat.slice(-60) }], {
          height: 120,
          title: `${mon.totals.requests} requests`,
        });
      }
    } catch {
      /* model removed */
    }
  }, 3000);
  const prev = state.cleanup;
  state.cleanup = () => {
    off();
    clearInterval(timer);
    prev?.();
  };
}

views.playground = async (host) => {
  host.innerHTML = `<div class="grid"><div class="card"><h3>Neural network playground</h3><label>Problem</label><select id="pgData">${["moons", "circles", "spirals", "xor", "checkerboard", "blobs"].map((k) => `<option>${k}</option>`).join("")}</select><label>Hidden layers (comma separated)</label><input id="pgHid" value="8,8"><div class="row"><div><label>Activation</label><select id="pgAct">${state.caps.activations.map((a) => `<option>${a}</option>`).join("")}</select></div><div><label>Learning rate</label><input id="pgLr" value="0.03"></div></div><label>Epochs</label><input id="pgEp" type="number" value="150"><button class="btn" id="pgGo">Train live</button></div><div class="card"><canvas id="pgCanvas" width="420" height="420" style="height:420px;max-width:420px"></canvas><p class="muted" id="pgStat"></p></div></div><div id="watch"></div>`;
  $("#pgGo", host).onclick = guard(async () => {
    const hidden = $("#pgHid", host)
      .value.split(",")
      .map((x) => parseInt(x, 10))
      .filter(Boolean);
    const job = await api("/jobs", {
      method: "POST",
      body: {
        type: "playground",
        track: false,
        spec: {
          dataset: $("#pgData", host).value,
          hidden,
          activation: $("#pgAct", host).value,
          lr: Number($("#pgLr", host).value),
          epochs: Number($("#pgEp", host).value),
        },
      },
    });
    const canvas = $("#pgCanvas", host);
    const c = canvas.getContext("2d");
    let pts = null;
    const off = follow(`job:${job.id}`, ({ type, data }) => {
      if (type === "playground.frame") {
        const n = Math.round(Math.sqrt(data.grid.length));
        const cell = canvas.width / n;
        data.grid.forEach((p, i) => {
          c.fillStyle = `rgb(${Math.round(255 * (1 - p))},${Math.round(120 + 60 * Math.abs(p - 0.5))},${Math.round(255 * p)})`;
          c.fillRect((i % n) * cell, Math.floor(i / n) * cell, cell + 1, cell + 1);
        });
        $("#pgStat", host).textContent =
          `epoch ${data.epoch} · train acc ${(data.trainAcc * 100).toFixed(1)}% · test acc ${(data.testAcc * 100).toFixed(1)}% · loss ${data.trainLoss.toFixed(3)}`;
        if (pts)
          pts.forEach((p) => {
            c.beginPath();
            c.arc(
              ((p.x - pts.b.lo[0]) / (pts.b.hi[0] - pts.b.lo[0])) * canvas.width,
              canvas.height - ((p.y - pts.b.lo[1]) / (pts.b.hi[1] - pts.b.lo[1])) * canvas.height,
              3,
              0,
              6.3,
            );
            c.fillStyle = p.c ? "#fff" : "#000";
            c.fill();
          });
      }
      if (type === "done") {
        api(`/jobs/${job.id}/result`)
          .then((r) => {
            pts = r.train;
            pts.b = r.bounds;
          })
          .catch(() => {});
        off();
      }
    });
    state.cleanup = off;
  });
};

views.notebook = async (host) => {
  if (!state.caps.notebook) {
    host.innerHTML =
      '<div class="card"><p class="muted">Notebook cells are disabled on this server.</p></div>';
    return;
  }
  host.innerHTML = `<div class="card"><h3>Notebook cell</h3><p class="muted">JavaScript with <code>ai.tensor</code>, <code>ai.nn</code>, <code>ai.optim</code>, <code>ai.linalg</code>, <code>ai.metrics</code>, <code>ai.models</code>, <code>ai.data.frame(id)</code>, <code>ai.print()</code>.</p><textarea id="nbCode" style="min-height:220px">const T = ai.tensor;
const rng = new ai.Rng(1);
const w = T.randn([3, 1], rng, 1, true);
const x = T.randn([64, 3], rng), y = T.matmul(x, T.tensor([2, -1, 0.5], [3, 1]));
const opt = new ai.optim.Adam([w], { lr: 0.1 });
for (let i = 0; i &lt; 100; i++) { const loss = T.mse(T.matmul(x, w), y); opt.zeroGrad(); loss.backward(); opt.step(); if (i % 25 === 0) ai.print('step', i, 'loss', loss.item().toFixed(5)); }
ai.print('learned', w.data);</textarea><button class="btn" id="nbGo">Run</button><pre id="nbOut"></pre></div>`;
  $("#nbCode", host).value = $("#nbCode", host).value.replace(/&lt;/g, "<");
  $("#nbGo", host).onclick = guard(async () => {
    const job = await api("/jobs", {
      method: "POST",
      body: { type: "notebook", spec: { code: $("#nbCode", host).value } },
    });
    const out = $("#nbOut", host);
    out.textContent = "";
    const off = follow(`job:${job.id}`, async ({ type, data }) => {
      if (type === "notebook.output") out.textContent += `${data.text}\n`;
      if (type === "done") {
        off();
        const r = await api(`/jobs/${job.id}/result`).catch(() => null);
        if (r?.error)
          out.textContent += `\n${r.error.name}: ${r.error.message}${r.error.line ? ` (line ${r.error.line})` : ""}`;
      }
    });
  });
};

// ---------------------------------------------------------------- bootstrap
async function start() {
  if (!state.token) {
    $("#login").hidden = false;
    $("#app").hidden = true;
    return;
  }
  try {
    state.caps = await api("/capabilities");
    state.me = await api("/me");
  } catch (e) {
    if (e.status === 401) {
      localStorage.removeItem("ailab_token");
      state.token = "";
      $("#loginErr").textContent = "That token was not accepted.";
      $("#login").hidden = false;
      $("#app").hidden = true;
      return;
    }
    throw e;
  }
  $("#login").hidden = true;
  $("#app").hidden = false;
  renderTabs();
  connectSocket();
  show();
}

$("#tokenSave").onclick = () => {
  state.token = $("#tokenInput").value.trim();
  localStorage.setItem("ailab_token", state.token);
  start();
};
start();
