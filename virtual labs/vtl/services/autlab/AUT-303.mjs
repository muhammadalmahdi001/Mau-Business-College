import crypto from "node:crypto";
import { svc, f } from "../../core/define.mjs";
import { need, forbid, sha } from "../../core/util.mjs";
import { scoreSession, EVENT_TYPES } from "../../core/lib/proctor.mjs";
const S = (ctx) => ctx.store.scope("proctor"),
  MAX_EVENTS = 20000,
  SKEW = 5000;
const chain = (s, kind, payload) => {
  const prev = s.chain.at(-1)?.hash || "GENESIS",
    rec = { seq: s.chain.length + 1, kind, prev };
  rec.hash = sha(prev + kind + JSON.stringify(payload));
  s.chain.push(rec);
};
const verifyChain = (s) => {
  let prev = "GENESIS";
  for (const r of s.chain) {
    if (r.prev !== prev) return false;
    prev = r.hash;
  }
  return true;
};
const report = (s) => ({
  session: s.id,
  exam: s.exam,
  student: s.student,
  status: s.status,
  startedAt: s.startedAt,
  endedAt: s.endedAt || null,
  consent: s.consent,
  ...scoreSession(s.events, {
    durationMs: s.durationMs,
    endedMs: s.endedMs,
    camRequired: s.camRequired,
  }),
  evidenceChainIntact: verifyChain(s),
  review: s.review || null,
  appeal: s.appeal || null,
  retentionUntil: s.retentionUntil,
});
export function simulate(ctx, name = "demo") {
  const s = {
      id: `proc-${name}`,
      exam: "DEMO-EXAM",
      student: name,
      status: "ACTIVE",
      camRequired: true,
      durationMs: 3600000,
      startedAt: "2026-11-01T08:00:00Z",
      consent: { given: true },
      events: [],
      chain: [],
    },
    E = (ms, t, d) => s.events.push(d ? { t, ms, d } : { t, ms });
  for (let ms = 10000; ms <= 690000; ms += 10000) E(ms, "hb");
  E(120000, "blur");
  E(128000, "focus");
  E(200000, "hidden");
  E(260000, "visible");
  E(300000, "paste", { len: 420 });
  E(330000, "input", { chars: 140, ms: 900 });
  E(400000, "fs-exit");
  E(420000, "cam", { faces: 1, brightness: 0.5 });
  E(425000, "cam", { faces: 0, brightness: 0.5 });
  E(445000, "cam", { faces: 0, brightness: 0.5 });
  E(450000, "cam", { faces: 2, brightness: 0.5 });
  E(500000, "devtools", { open: true });
  s.endedMs = 700000;
  return s;
}
export default svc({
  id: "AUT-303",
  lab: "AUTLAB",
  title: "Live exam proctoring: integrity signals, explainable risk score and human review",
  summary:
    "Server side and browser side of exam-integrity monitoring. The browser module (web/proctor-client.js) reports focus loss, tab switches, leaving full-screen, large pastes, copy/cut, right-clicks, developer tools, typing bursts, heartbeats and webcam metrics (face count, brightness; no video leaves the machine). The service records a consented session, validates and rate-limits events (no future timestamps, allow-listed types, size caps), keeps them in a tamper-evident chain, and scores them with transparent rules into NO CONCERN / REVIEW RECOMMENDED / LIKELY VIOLATION with every flag explained. A trainer reviews and decides, the student can appeal, and sessions are purged after the retention period. The score never changes a mark by itself.",
  stateful: true,
  untested:
    "the browser module was exercised against a simulated DOM, not in real browsers or with a real webcam/FaceDetector (support varies by browser), and no real exam cohort was observed to tune the thresholds: the rules and weights are a documented starting point; a privacy impact assessment and student communication are needed before live use.",
  fields: [
    f(
      "action",
      "text",
      "demo",
      "demo | start | event | end | report | review | appeal | list | purge",
      ["demo", "start", "event", "end", "report", "review", "appeal", "list", "purge"],
    ),
    f("exam", "text", "EXAM-1"),
    f("examFilter", "text", "", "list: only this exam"),
    f("durationMin", "number", 60),
    f("consent", "text", "no", "student agrees to monitoring", ["no", "yes"]),
    f("camRequired", "text", "no", "", ["no", "yes"]),
    f("retentionDays", "number", 30),
    f("session", "text", ""),
    f("token", "text", ""),
    f("events", "json", []),
    f("decision", "text", "inconclusive", "review decision", [
      "cleared",
      "confirmed",
      "inconclusive",
    ]),
    f("note", "text", ""),
  ],
  run(i, ctx) {
    const staff = ["trainer", "admin"].includes(ctx.user.role),
      nowD = ctx.now(),
      now = +nowD,
      load = () => {
        need(i.session, "session id required");
        const s = S(ctx).get(`sess:${i.session}`);
        need(s, `no such session ${i.session}`, undefined);
        return s;
      };
    if (i.action === "demo") {
      const s = simulate(ctx);
      chain(s, "events", s.events.length);
      const r = report(s);
      return {
        ...r,
        privacy:
          "Only counts and timings are stored: no screenshots, video, keystroke content or clipboard text.",
        rulesFired: Object.keys(r.byRule),
      };
    }
    if (i.action === "start") {
      need(
        i.consent === "yes",
        "The student must give informed consent to monitoring before the exam can start (what is collected, who sees it, how long it is kept)",
      );
      need(
        i.durationMin >= 5 &&
          i.durationMin <= 480 &&
          i.retentionDays >= 1 &&
          i.retentionDays <= 365,
        "durationMin 5-480, retentionDays 1-365",
      );
      const id = `proc-${crypto.randomBytes(5).toString("hex")}`,
        token = crypto.randomBytes(24).toString("base64url"),
        s = {
          id,
          exam: i.exam,
          student: ctx.user.id,
          status: "ACTIVE",
          camRequired: i.camRequired === "yes",
          durationMs: i.durationMin * 60000,
          startedAt: nowD.toISOString(),
          startedMs: now,
          tokenHash: sha(token),
          consent: { given: true, at: nowD.toISOString(), retentionDays: i.retentionDays },
          events: [],
          chain: [],
          retentionUntil: new Date(now + i.retentionDays * 86400000).toISOString(),
        };
      chain(s, "start", id);
      S(ctx).put(`sess:${id}`, s);
      ctx.audit("proctor.start", id, { exam: i.exam });
      return {
        session: id,
        token,
        heartbeatEveryMs: 10000,
        clientModule: "/proctor-client.js",
        retentionUntil: s.retentionUntil,
        collected: [
          "window focus and visibility",
          "full-screen exits",
          "paste/copy/right-click events (sizes only)",
          "developer-tools heuristic",
          "typing-speed bursts (counts only)",
          i.camRequired === "yes"
            ? "webcam face-count and brightness metrics (no images)"
            : "no camera",
        ],
      };
    }
    if (i.action === "event" || i.action === "end") {
      const s = load();
      forbid(s.student === ctx.user.id, "This is not your session");
      need(s.status === "ACTIVE", `session is ${s.status}`);
      need(s.tokenHash === sha(i.token), "wrong session token");
      const elapsed = now - s.startedMs;
      need(elapsed <= s.durationMs + 120000, "the exam time is over: end the session");
      if (i.action === "end") {
        s.status = "ENDED";
        s.endedAt = nowD.toISOString();
        s.endedMs = Math.min(elapsed, s.durationMs);
        chain(s, "end", s.endedMs);
        S(ctx).put(`sess:${s.id}`, s);
        return report(s);
      }
      need(
        Array.isArray(i.events) && i.events.length >= 1 && i.events.length <= 500,
        "events: 1-500 per call",
      );
      need(s.events.length + i.events.length <= MAX_EVENTS, "event limit for this session reached");
      const ok = [],
        rej = [];
      for (const e of i.events) {
        if (!e || !EVENT_TYPES.has(e.t)) {
          rej.push(`unknown event type "${e?.t}"`);
          continue;
        }
        if (!Number.isInteger(e.ms) || e.ms < 0 || e.ms > elapsed + SKEW) {
          rej.push(
            `${e.t}: timestamp ${e.ms} is outside the session (server elapsed ${elapsed} ms)`,
          );
          continue;
        }
        ok.push({
          t: e.t,
          ms: e.ms,
          ...(e.d && typeof e.d === "object"
            ? {
                d: Object.fromEntries(
                  Object.entries(e.d)
                    .filter(([, v]) => ["number", "boolean"].includes(typeof v))
                    .slice(0, 6),
                ),
              }
            : {}),
        });
      }
      s.events.push(...ok);
      chain(s, "events", ok);
      S(ctx).put(`sess:${s.id}`, s);
      return {
        accepted: ok.length,
        rejected: rej.slice(0, 5),
        totalEvents: s.events.length,
        elapsedMs: elapsed,
      };
    }
    if (i.action === "list") {
      forbid(staff, "Staff only");
      return {
        sessions: S(ctx)
          .keys("sess:")
          .map((k) => S(ctx).get(k))
          .filter((s) => !i.examFilter || s.exam === i.examFilter)
          .map((s) => {
            const r = report(s);
            return {
              session: s.id,
              student: s.student,
              exam: s.exam,
              status: s.status,
              riskScore: r.riskScore,
              verdict: r.verdict,
              reviewed: s.review?.decision || null,
              appealed: !!s.appeal,
            };
          })
          .sort((a, b) => b.riskScore - a.riskScore),
      };
    }
    if (i.action === "purge") {
      forbid(ctx.user.role === "admin", "Admin only");
      let n = 0;
      for (const k of S(ctx).keys("sess:")) {
        const s = S(ctx).get(k);
        if (new Date(s.retentionUntil) < nowD) {
          S(ctx).del(k);
          n++;
        }
      }
      ctx.audit("proctor.purge", "AUT-303", { purged: n });
      return { purged: n };
    }
    const s = load();
    if (i.action === "report") {
      forbid(staff || s.student === ctx.user.id, "This is not your session");
      return report(s);
    }
    if (i.action === "review") {
      forbid(staff, "Only a trainer can record a review");
      need(s.status === "ENDED", "the session has not ended");
      need(
        i.note.length >= 10,
        "write a review note of at least 10 characters (what you looked at and why)",
      );
      need(
        !s.review || s.appeal,
        "already reviewed (a review can be revisited only after an appeal)",
      );
      s.review = {
        by: ctx.user.id,
        at: nowD.toISOString(),
        decision: i.decision,
        note: i.note.slice(0, 500),
        scoreAtReview: scoreSession(s.events, {
          durationMs: s.durationMs,
          endedMs: s.endedMs,
          camRequired: s.camRequired,
        }).riskScore,
      };
      chain(s, "review", s.review);
      S(ctx).put(`sess:${s.id}`, s);
      ctx.audit("proctor.review", s.id, { decision: i.decision });
      return report(s);
    }
    if (i.action === "appeal") {
      forbid(s.student === ctx.user.id, "Only the student can appeal");
      need(s.review, "nothing to appeal yet");
      need(!s.appeal, "already appealed");
      need(i.note.length >= 10, "explain your appeal (at least 10 characters)");
      s.appeal = { at: nowD.toISOString(), text: i.note.slice(0, 800) };
      chain(s, "appeal", s.appeal);
      S(ctx).put(`sess:${s.id}`, s);
      return report(s);
    }
    need(false, "unknown action");
  },
});
