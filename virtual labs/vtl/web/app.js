import { $, esc, api, getToken, setToken, me, nav } from "./common.js";
let services = [],
  lab = "ALL",
  current = null,
  last = null;
async function init() {
  nav("index.html");
  try {
    const us = await api("/auth/users");
    $("#user").innerHTML = us
      .map((u) => `<option value="${esc(u.id)}">${esc(u.name)} (${esc(u.role)})</option>`)
      .join("");
  } catch (e) {
    $("#lerr").textContent = e.message;
  }
  $("#go").onclick = signIn;
  $("#pw").onkeydown = (e) => e.key === "Enter" && signIn();
  if (getToken()) boot().catch(() => setToken(null));
}
async function signIn() {
  try {
    const r = await api("/auth/login", {
      method: "POST",
      body: JSON.stringify({ username: $("#user").value, password: $("#pw").value }),
    });
    setToken(r.token);
    location.reload();
  } catch (e) {
    $("#lerr").textContent = e.message;
  }
}
async function boot() {
  services = await api("/services");
  $("#login").hidden = true;
  $("#app").hidden = false;
  const u = me();
  $("#who").insertAdjacentHTML(
    "afterbegin",
    `<span class="mut">${services.length} features visible · </span>`,
  );
  renderLabs();
  renderList();
  $("#q").oninput = renderList;
  const want = location.hash.slice(1);
  if (want && services.some((s) => s.id === want)) open(want);
}
function renderLabs() {
  const labs = ["ALL", ...new Set(services.map((s) => s.lab))];
  $("#labs").innerHTML = labs
    .map(
      (l) => `<button class="sec ${l === lab ? "on" : ""}" data-l="${esc(l)}">${esc(l)}</button>`,
    )
    .join("");
  $("#labs")
    .querySelectorAll("button")
    .forEach(
      (b) =>
        (b.onclick = () => {
          lab = b.dataset.l;
          renderLabs();
          renderList();
        }),
    );
}
const dot = (s) =>
  s.partial
    ? '<i class="dot y" title="partial"></i>'
    : s.untested
      ? '<i class="dot k" title="coded; awaiting browser testing"></i>'
      : '<i class="dot g" title="built"></i>';
function renderList() {
  const q = $("#q").value.toLowerCase();
  $("#list").innerHTML = services
    .filter(
      (s) =>
        (lab === "ALL" || s.lab === lab) &&
        `${s.id} ${s.title} ${s.summary}`.toLowerCase().includes(q),
    )
    .map(
      (s) =>
        `<li data-id="${esc(s.id)}" class="${current?.id === s.id ? "sel" : ""}"><b>${esc(s.id)}</b>${dot(s)}${esc(s.title)}${s.auto ? ' <span class="badge">auto ' + esc(s.auto.every) + "</span>" : ""}</li>`,
    )
    .join("");
  $("#list")
    .querySelectorAll("li")
    .forEach((li) => (li.onclick = () => open(li.dataset.id)));
}
function fieldHtml(f) {
  const v = f.type === "json" ? JSON.stringify(f.default, null, 1) : (f.default ?? "");
  const lbl = `<label for="f_${esc(f.name)}">${esc(f.name)} <span>${f.label !== f.name ? esc(f.label) : ""}</span></label>`;
  if (Array.isArray(f.options))
    return (
      lbl +
      `<select id="f_${esc(f.name)}" name="${esc(f.name)}">${f.options.map((o) => `<option ${String(o) === String(v) ? "selected" : ""}>${esc(o)}</option>`).join("")}</select>`
    );
  if (f.type === "json" || f.type === "area")
    return (
      lbl +
      `<textarea id="f_${esc(f.name)}" name="${esc(f.name)}" rows="${Math.min(12, Math.max(3, String(v).split("\n").length))}">${esc(v)}</textarea>`
    );
  return (
    lbl +
    `<input id="f_${esc(f.name)}" name="${esc(f.name)}" type="${f.type === "number" ? "number" : "text"}" step="any" value="${esc(v)}" style="width:100%">`
  );
}
function open(id) {
  current = services.find((s) => s.id === id);
  last = null;
  history.replaceState(null, "", "#" + id);
  renderList();
  const s = current;
  const pages = {
      "IPL-109": ["topology.html", "drag-and-drop topology canvas"],
      "AUT-201": ["timetable.html", "timetable grid viewer"],
      "AUT-202": ["seating.html", "exam hall seating map"],
    },
    page = pages[s.id]
      ? `<p class="note">Interactive version: <a href="${pages[s.id][0]}">${pages[s.id][1]}</a>.</p>`
      : "";
  $("#panel").innerHTML =
    `<h2>${esc(s.id)} — ${esc(s.title)}<span class="badge">${esc(s.lab)}</span><span class="badge">${esc(s.actor)}</span>${s.auto ? `<span class="badge auto">runs automatically every ${esc(s.auto.every)}</span>` : ""}</h2><p>${esc(s.summary)}</p>${s.partial ? `<p class="warn"><b>Declared limitation:</b> ${esc(s.partial)}</p>` : ""}${page}<form id="f">${s.fields.map(fieldHtml).join("")}<p><button type="submit">Run</button> <button type="button" class="sec" id="reset">Reset inputs</button> <button type="button" class="sec" id="sub" hidden>Submit result as evidence (EVL-004)</button> <span id="st" role="status"></span></p></form><div id="out"></div>`;
  $("#f").onsubmit = run;
  $("#reset").onclick = () => open(id);
  $("#sub").onclick = submitEvidence;
}
async function run(e) {
  e.preventDefault();
  const input = Object.fromEntries(new FormData($("#f")).entries());
  $("#st").textContent = "Running…";
  $("#out").innerHTML = "";
  try {
    const r = await api(`/services/${current.id}/run`, {
      method: "POST",
      body: JSON.stringify({ input }),
    });
    last = r;
    $("#st").innerHTML =
      `<span class="ok">done in ${esc(r.ms)} ms · attempt ${esc(r.attempt)}</span>`;
    $("#out").innerHTML = render(r.result);
    $("#sub").hidden = current.stateful;
  } catch (er) {
    $("#st").innerHTML = `<span class="err">${esc(er.message)}</span>`;
  }
}
function render(v, depth = 0) {
  if (v && typeof v === "object" && !Array.isArray(v) && typeof v.svg === "string" && depth === 0) {
    const { svg, ...rest } = v;
    return `<div class="svgbox">${svg}</div>` + render(rest, 1);
  }
  if (
    Array.isArray(v) &&
    v.length &&
    v.every((x) => x && typeof x === "object" && !Array.isArray(x)) &&
    v.length <= 200
  ) {
    const cols = [...new Set(v.flatMap(Object.keys))].slice(0, 8);
    return `<div class="tw"><table><tr>${cols.map((c) => `<th>${esc(c)}</th>`).join("")}</tr>${v.map((r) => `<tr>${cols.map((c) => `<td>${cell(r[c])}</td>`).join("")}</tr>`).join("")}</table></div>`;
  }
  if (v && typeof v === "object" && !Array.isArray(v) && depth < 2)
    return Object.entries(v)
      .map(
        ([k, x]) =>
          `<h4>${esc(k)}</h4>` +
          (typeof x === "object" && x !== null ? render(x, depth + 1) : `<div>${cell(x)}</div>`),
      )
      .join("");
  return `<pre>${esc(JSON.stringify(v, null, 1))}</pre>`;
}
const cell = (x) =>
  x === null || x === undefined
    ? ""
    : typeof x === "object"
      ? `<code>${esc(JSON.stringify(x))}</code>`
      : typeof x === "string" && x.includes("\n")
        ? `<pre style="margin:0">${esc(x)}</pre>`
        : esc(x);
async function submitEvidence() {
  try {
    const r = await api("/services/EVL-004/run", {
      method: "POST",
      body: JSON.stringify({
        input: {
          action: "submit",
          taskId: current.id,
          content: JSON.stringify(last.result, null, 1).slice(0, 190000),
          note: "Submitted from " + current.id,
        },
      }),
    });
    $("#st").innerHTML =
      `<span class="ok">evidence v${esc(r.result.version)} stored · receipt ${esc(r.result.receipt)}</span>`;
  } catch (e) {
    $("#st").innerHTML = `<span class="err">${esc(e.message)}</span>`;
  }
}
init();
