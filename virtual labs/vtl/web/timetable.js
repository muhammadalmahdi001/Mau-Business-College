import { $, esc, api, nav, needLogin } from "./common.js";
nav("timetable.html");
let last = null;
const hue = (s) => {
  let h = 0;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360;
  return `hsl(${h} 70% 82%)`;
};
function draw() {
  if (!last?.feasible) return;
  const v = $("#view").value,
    t = last[v],
    names = Object.keys(t);
  const sel = $("#who");
  const cur = sel.value;
  sel.innerHTML = names.map((n) => `<option>${esc(n)}</option>`).join("");
  if (names.includes(cur)) sel.value = cur;
  const g = t[sel.value],
    days = Object.keys(g),
    P = g[days[0]].length;
  $("#grid").innerHTML =
    `<table class="tt"><thead><tr><th>Period</th>${days.map((d) => `<th scope="col">${esc(d)}</th>`).join("")}</tr></thead><tbody>${Array.from(
      { length: P },
      (_, p) =>
        `<tr><th scope="row">${p + 1}</th>${days
          .map((d) => {
            const c = g[d][p];
            return `<td>${c ? `<div class="cell" style="background:${hue(c.split(" (")[0])}">${esc(c)}</div>` : ""}</td>`;
          })
          .join("")}</tr>`,
    ).join("")}</tbody></table>`;
  $("#sum").textContent =
    `${last.sessionsPlaced} sessions placed, ${last.clashes} clashes, room utilisation ${last.roomUtilisationPct}%${last.saved ? " · published" : ""}`;
}
async function run(save) {
  let input;
  try {
    input = JSON.parse($("#inp").value);
  } catch (e) {
    $("#st").innerHTML = `<span class="err">Input is not valid JSON: ${esc(e.message)}</span>`;
    return;
  }
  $("#st").textContent = "solving…";
  try {
    const r = await api("/services/AUT-201/run", {
      method: "POST",
      body: JSON.stringify({ input: { ...input, save: save ? "yes" : "no" } }),
    });
    last = r.result;
    if (!last.feasible) {
      $("#grid").innerHTML =
        `<div class="card"><b>No clash-free timetable found.</b><p>${esc(last.reason)}</p><p>Unplaced: ${esc((last.unplacedSessions || []).join(", "))}</p><p class="mut">${esc(last.hint || "")}</p></div>`;
      $("#st").textContent = "";
      return;
    }
    $("#st").innerHTML = `<span class="ok">done in ${esc(r.ms)} ms</span>`;
    draw();
  } catch (e) {
    $("#st").innerHTML = `<span class="err">${esc(e.message)}</span>`;
  }
}
if (needLogin()) {
  api("/services")
    .then((s) => {
      const m = s.find((x) => x.id === "AUT-201");
      if (!m) {
        $("#st").textContent = "AUT-201 is not available for your role (admin required).";
        return;
      }
      $("#inp").value = JSON.stringify(
        Object.fromEntries(
          m.fields.filter((f) => f.name !== "save").map((f) => [f.name, f.default]),
        ),
        null,
        1,
      );
    })
    .catch((e) => ($("#st").textContent = e.message));
  $("#gen").onclick = () => run(false);
  $("#pub").onclick = () => run(true);
  $("#view").onchange = () => {
    $("#who").innerHTML = "";
    draw();
  };
  $("#who").onchange = draw;
  $("#prt").onclick = () => print();
}
