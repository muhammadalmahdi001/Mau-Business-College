import { svc, f } from "../../core/define.mjs";
import { need, round, sum, mean, sha, VErr } from "../../core/util.mjs";
import crypto from "node:crypto";
export default svc({
  id: "CYB-008",
  lab: "CYBLAB",
  title: "Security log analysis (synthetic auth events)",
  summary:
    "Detects brute force, password spraying, success-after-failures, off-hours access and impossible travel in structured authentication logs with evidence event numbers.",
  fields: [
    f("events", "json", [
      ...Array.from({ length: 6 }, (_, k) => ({
        t: "2026-10-24T02:00:0" + k + "Z",
        user: "admin",
        ip: "203.0.113.7",
        ok: false,
        country: "XX",
      })),
      { t: "2026-10-24T02:00:09Z", user: "admin", ip: "203.0.113.7", ok: true, country: "XX" },
      { t: "2026-10-24T09:00:00Z", user: "amina", ip: "10.0.0.5", ok: true, country: "KE" },
      { t: "2026-10-24T09:30:00Z", user: "amina", ip: "198.51.100.9", ok: true, country: "DE" },
      ...["a", "b", "c", "d", "e"].map((u, k) => ({
        t: "2026-10-24T11:00:1" + k + "Z",
        user: u,
        ip: "192.0.2.44",
        ok: false,
        country: "YY",
      })),
    ]),
    f("bruteForceThreshold", "number", 5),
    f("windowSec", "number", 60),
    f("businessHours", "json", [7, 19]),
  ],
  run(i) {
    const E = i.events.map((e, k) => ({ ...e, n: k + 1, ts: Date.parse(e.t) }));
    need(
      E.every((e) => !isNaN(e.ts)),
      "event timestamps must be ISO-8601",
    );
    const F = [],
      byIp = {};
    E.forEach((e) => (byIp[e.ip] ||= []).push(e));
    for (const [ip, ev] of Object.entries(byIp)) {
      const fails = ev.filter((e) => !e.ok);
      for (const e of fails) {
        const w = fails.filter(
          (x) => x.user === e.user && x.ts >= e.ts && x.ts - e.ts <= i.windowSec * 1000,
        );
        if (w.length >= i.bruteForceThreshold) {
          F.push({
            type: "BRUTE_FORCE",
            ip,
            user: e.user,
            failures: w.length,
            events: w.map((x) => x.n),
            severity: "high",
          });
          break;
        }
      }
      const users = new Set(fails.map((e) => e.user));
      if (users.size >= 4 && fails.length >= users.size)
        F.push({
          type: "PASSWORD_SPRAYING",
          ip,
          distinctUsers: users.size,
          events: fails.map((x) => x.n),
          severity: "high",
        });
      for (const s of ev.filter((e) => e.ok)) {
        const pre = fails.filter((x) => x.user === s.user && x.ts < s.ts && s.ts - x.ts <= 300000);
        if (pre.length >= 3)
          F.push({
            type: "SUCCESS_AFTER_FAILURES",
            ip,
            user: s.user,
            priorFailures: pre.length,
            events: [...pre.map((x) => x.n), s.n],
            severity: "critical",
            action: "Assume account compromised: reset credentials, revoke sessions",
          });
      }
    }
    for (const e of E.filter((x) => x.ok)) {
      const h = new Date(e.ts).getUTCHours();
      if (h < i.businessHours[0] || h >= i.businessHours[1])
        F.push({
          type: "OFF_HOURS_LOGIN",
          user: e.user,
          hourUTC: h,
          events: [e.n],
          severity: "low",
        });
      const prev = E.filter((x) => x.ok && x.user === e.user && x.ts < e.ts).at(-1);
      if (prev && prev.country !== e.country && e.ts - prev.ts <= 3600000)
        F.push({
          type: "IMPOSSIBLE_TRAVEL",
          user: e.user,
          from: prev.country,
          to: e.country,
          minutes: round((e.ts - prev.ts) / 60000, 0),
          events: [prev.n, e.n],
          severity: "high",
        });
    }
    const order = { critical: 0, high: 1, medium: 2, low: 3 };
    return {
      eventsAnalysed: E.length,
      findings: F.sort((a, b) => order[a.severity] - order[b.severity]),
      summary: { failures: E.filter((e) => !e.ok).length, successes: E.filter((e) => e.ok).length },
    };
  },
});
