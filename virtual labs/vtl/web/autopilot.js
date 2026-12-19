import { $, esc, api, nav, needLogin, me } from "./common.js";
nav("autopilot.html");
async function load() {
  try {
    const s = await api("/system/status"),
      admin = me()?.role === "admin";
    $("#stats").innerHTML = [
      ["Version", s.version],
      ["Uptime", Math.round(s.uptimeSec / 60) + " min"],
      ["Autopilot", s.autopilotRunning ? "RUNNING" : "STOPPED"],
      ["Jobs", s.jobs.length],
      ["Features", s.services],
      ["Audit chain", s.audit.ok ? `intact (${s.audit.entries})` : "BROKEN"],
    ]
      .map(([k, v]) => `<div class="stat"><b>${esc(v)}</b>${k}</div>`)
      .join("");
    $("#jobs").innerHTML =
      s.jobs
        .map(
          (j) =>
            `<div class="job"><b>${esc(j.id)}</b> ${esc(j.title)} <span class="pill ${j.lastOk === false ? "bad" : j.runs ? "ok" : "idle"}">${j.lastOk === false ? "failing" : j.runs ? "ok" : "not run yet"}</span> <span class="mut">every ${esc(j.every)} · runs ${j.runs || 0} · failures ${j.failures || 0}${j.lastRunAt ? " · last " + esc(j.lastRunAt.slice(0, 19).replace("T", " ")) : ""}${j.nextDueAt ? " · next " + esc(new Date(j.nextDueAt).toISOString().slice(11, 19)) : ""}</span>${j.lastSummary ? `<div class="mut">${esc(j.lastSummary)}</div>` : ""}${j.lastError ? `<div class="err">${esc(j.lastError)}</div>` : ""}${admin ? ` <button class="sec" data-run="${esc(j.id)}">Run now</button>` : ""}</div>`,
        )
        .join("") || "<p>No jobs registered.</p>";
    $("#jobs")
      .querySelectorAll("[data-run]")
      .forEach(
        (b) =>
          (b.onclick = async () => {
            b.disabled = true;
            try {
              await api(`/system/jobs/${b.dataset.run}/run`, { method: "POST", body: "{}" });
            } catch (e) {
              alert(e.message);
            }
            load();
          }),
      );
    $("#ev").innerHTML = s.events.events.length
      ? `<div class="tw"><table><tr><th>seq</th><th>type</th><th>at</th><th>actor</th></tr>${s.events.events
          .slice()
          .reverse()
          .map(
            (e) =>
              `<tr><td>${e.seq}</td><td>${esc(e.type)}</td><td>${esc(e.at.slice(0, 19))}</td><td>${esc(e.actor)}</td></tr>`,
          )
          .join("")}</table></div>`
      : '<p class="mut">No events yet.</p>';
  } catch (e) {
    $("#jobs").innerHTML = `<p class="err">${esc(e.message)}</p>`;
  }
}
if (needLogin()) {
  load();
  setInterval(load, 10000);
}
