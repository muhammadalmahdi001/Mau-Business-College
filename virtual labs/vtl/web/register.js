import { $, esc, api, nav, needLogin } from "./common.js";
nav("register.html");
let data = null;
const cls = { BUILT: "g", PARTIAL: "y", BLACK: "k", UNBUILT: "u", BROKEN: "b" };
async function load(refresh) {
  try {
    data = await api("/register" + (refresh ? "?refresh=1" : ""));
    draw();
  } catch (e) {
    $("#reg").innerHTML = `<p class="err">${esc(e.message)}</p>`;
  }
}
function draw() {
  const b = $("#batch").value,
    q = $("#q").value.toLowerCase(),
    rows = data.rows.filter(
      (r) =>
        (b === "all" || String(r.batch) === b || (r.status === "UNBUILT" && b !== "1")) &&
        `${r.id} ${r.title} ${r.lab}`.toLowerCase().includes(q),
    ),
    by = {};
  const cnt = (s) => rows.filter((r) => r.status === s).length;
  $("#stats").innerHTML = [
    ["Shown", rows.length],
    ["Built", cnt("BUILT")],
    ["Black (code done, needs test)", cnt("BLACK")],
    ["Partial", cnt("PARTIAL")],
    ["Unbuilt", cnt("UNBUILT")],
    ["Broken", cnt("BROKEN")],
    ["Autonomous", rows.filter((r) => r.autonomous).length],
  ]
    .map(([k, v]) => `<div class="stat"><b>${v}</b>${k}</div>`)
    .join("");
  for (const r of rows) (by[r.lab] ||= []).push(r);
  $("#reg").innerHTML =
    Object.entries(by)
      .map(
        ([lab, rs]) =>
          `<h3 class="labh">${esc(lab)} <span class="mut">(${rs.length})</span></h3><div class="grid">${rs.map((r) => `<a class="box ${cls[r.status]}" style="text-decoration:none;color:inherit" href="index.html#${esc(r.id)}" title="${esc(r.status + " — " + (r.partial || r.summary || ""))}"><b>${esc(r.id)}</b>${esc(r.title.length > 52 ? r.title.slice(0, 50) + "…" : r.title)}${r.autonomous ? " ⟳" : ""}</a>`).join("")}</div>`,
      )
      .join("") || "<p>No rows.</p>";
  const csvText = [
    "id,lab,batch,status,title,autonomous,limitation",
    ...data.rows.map((r) =>
      [r.id, r.lab, r.batch ?? "", r.status, r.title, r.autonomous, r.partial, r.untested]
        .map((x) => `"${String(x ?? "").replace(/"/g, '""')}"`)
        .join(","),
    ),
  ].join("\n");
  $("#csv").href = "data:text/csv;charset=utf-8," + encodeURIComponent(csvText);
  $("#csv").download = "vtl-register.csv";
}
if (needLogin()) {
  $("#batch").onchange = $("#q").oninput = () => data && draw();
  $("#re").onclick = () => load(true);
  load();
}
