import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
export default svc({
  id: "RM-103",
  lab: "RMLAB",
  title: "File movement tracking & overdue-return detection",
  summary:
    "Replays a file-movement log (issue, return, transfer) to establish each file's current location and holder, detects files overdue against a loan period, files issued without return, impossible movements and files lost in transit.",
  fields: [
    f("asOf", "text", "2026-10-26"),
    f("loanDays", "number", 14),
    f("log", "json", [
      { file: "F-101", action: "issue", to: "Bursar", date: "2026-09-01" },
      { file: "F-101", action: "return", date: "2026-09-10" },
      { file: "F-102", action: "issue", to: "Principal", date: "2026-10-01" },
      { file: "F-103", action: "issue", to: "Registrar", date: "2026-10-20" },
      { file: "F-103", action: "transfer", to: "Bursar", date: "2026-10-22" },
      { file: "F-104", action: "return", date: "2026-10-05" },
      { file: "F-105", action: "issue", to: "HOD ICT", date: "2026-08-15" },
      { file: "F-105", action: "issue", to: "HOD BUS", date: "2026-08-20" },
    ]),
  ],
  run(i) {
    const asOf = new Date(i.asOf + "T00:00:00Z");
    need(!Number.isNaN(+asOf), "asOf YYYY-MM-DD");
    const st = {},
      anomalies = [];
    for (const e of [...i.log].sort((a, b) => a.date.localeCompare(b.date))) {
      const s = (st[e.file] ||= {
        file: e.file,
        location: "Registry",
        holder: null,
        since: null,
        movements: 0,
      });
      s.movements++;
      if (e.action === "issue") {
        if (s.holder)
          anomalies.push(
            `${e.file}: issued to ${e.to} on ${e.date} while still held by ${s.holder} (since ${s.since}): no return or transfer recorded`,
          );
        s.holder = e.to;
        s.location = e.to;
        s.since = e.date;
      } else if (e.action === "return") {
        if (!s.holder)
          anomalies.push(
            `${e.file}: returned on ${e.date} but was not issued: impossible movement`,
          );
        s.holder = null;
        s.location = "Registry";
        s.since = e.date;
      } else if (e.action === "transfer") {
        if (!s.holder) anomalies.push(`${e.file}: transfer on ${e.date} without being issued`);
        s.holder = e.to;
        s.location = e.to;
        s.since = e.date;
      }
    }
    const files = Object.values(st).map((s) => {
      const out = s.holder ? Math.round((asOf - new Date(s.since + "T00:00:00Z")) / 864e5) : 0;
      return {
        ...s,
        daysOut: out,
        status: s.holder
          ? out > i.loanDays * 3
            ? "POSSIBLY LOST: trace"
            : out > i.loanDays
              ? `OVERDUE by ${out - i.loanDays}d`
              : "on loan"
          : "in registry",
      };
    });
    return {
      files,
      overdue: files
        .filter((x) => x.status.startsWith("OVERDUE") || x.status.startsWith("POSSIBLY"))
        .map((x) => `${x.file} (${x.holder}, ${x.daysOut}d)`),
      anomalies,
      byHolder: Object.fromEntries(
        Object.entries(
          files
            .filter((x) => x.holder)
            .reduce((a, x) => {
              (a[x.holder] ||= []).push(x.file);
              return a;
            }, {}),
        ),
      ),
    };
  },
});
