import { $, esc, api, nav, needLogin } from "./common.js";
nav("seating.html");
const hue = (s) => {
  let h = 0;
  for (const c of s) h = (h * 37 + c.charCodeAt(0)) % 360;
  return `hsl(${h} 70% 80%)`;
};
function show(r) {
  const unit = {};
  for (const p of r.register) unit[p.candidate] = p.unit;
  $("#leg").innerHTML =
    Object.entries(r.papers)
      .map(([u, n]) => `<span><i style="background:${hue(u)}"></i>${esc(u)} (${n})</span>`)
      .join("") + '<span><i class="x" style="background:#ccc"></i>broken / unavailable</span>';
  $("#halls").innerHTML = r.halls
    .map(
      (h) =>
        `<div class="hall"><h3>${esc(h.hall)} <span class="mut">${h.occupied}/${h.seatsUsable} seats · ${h.invigilatorsNeeded} invigilator(s)</span></h3><div class="seats" style="grid-template-columns:repeat(${h.map[0].split(" ").length},1fr)">${h.map
          .map((row) =>
            row
              .split(" ")
              .map((c) =>
                c === "XX"
                  ? '<div class="seat x" title="unavailable">×</div>'
                  : c === "--"
                    ? '<div class="seat e" title="empty">·</div>'
                    : `<div class="seat" style="background:${hue(unit[c] || "")}" title="${esc(c + " " + (unit[c] || ""))}">${esc(c)}</div>`,
              )
              .join(""),
          )
          .join("")}</div></div>`,
    )
    .join("");
  $("#sum").textContent =
    `${r.placed}/${r.candidates} candidates seated · ${r.adjacentSameUnitClashes} adjacency clashes · ${r.totalInvigilators} invigilators${r.unplaced.length ? " · UNSEATED: " + r.unplaced.join(", ") : ""}`;
  const csv = [
    "candidate,unit,hall,seat",
    ...r.register.map((p) => `${p.candidate},${p.unit},${p.hall},${p.seat}`),
  ].join("\n");
  $("#csv").href = "data:text/csv;charset=utf-8," + encodeURIComponent(csv);
  $("#csv").download = "seating-register.csv";
}
async function run() {
  let input;
  try {
    input = JSON.parse($("#inp").value);
  } catch (e) {
    $("#st").innerHTML = `<span class="err">Input is not valid JSON: ${esc(e.message)}</span>`;
    return;
  }
  $("#st").textContent = "planning…";
  try {
    const r = await api("/services/AUT-202/run", {
      method: "POST",
      body: JSON.stringify({ input }),
    });
    $("#st").innerHTML = `<span class="ok">done in ${esc(r.ms)} ms</span>`;
    show(r.result);
  } catch (e) {
    $("#st").innerHTML = `<span class="err">${esc(e.message)}</span>`;
  }
}
if (needLogin()) {
  api("/services")
    .then((s) => {
      const m = s.find((x) => x.id === "AUT-202");
      if (!m) {
        $("#st").textContent = "AUT-202 is not available for your role (admin required).";
        return;
      }
      $("#inp").value = JSON.stringify(
        Object.fromEntries(m.fields.map((f) => [f.name, f.default])),
        null,
        1,
      );
    })
    .catch((e) => ($("#st").textContent = e.message));
  $("#gen").onclick = run;
  $("#prt").onclick = () => print();
}
