#!/usr/bin/env node
// INT-183 (PRD-OPS-09): capacity measurements, not estimates. Seeds N learners with a realistic term of records through the real event bus
// (22 events each: 4 lab results, 4 evidence versions, 10 attendance records, 3 notifications, 1 official result), then measures what that cost:
// time, events per second, database size per learner, memory, and the latency of the read views (dashboard, timeline, search, worklist) at that size.
//   node tools/load/capacity.mjs [--learners 1000] [--write]     (--write: documentation/operations/CAPACITY_PLAN.md)
// The numbers describe the machine that ran this; the document says so. Re-run it on the target host to size that host.
import { statSync, writeFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { startLite, envelope } from "../../tests/helpers/lite.mjs";
import { dashboard, timeline, search, worklist } from "../../integration/dashboard/dashboard.mjs";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", ".."),
  a = process.argv.slice(2),
  N = a.includes("--learners") ? +a[a.indexOf("--learners") + 1] : 1000;
const ms = (f) => {
  const t = process.hrtime.bigint();
  const r = f();
  return [Number(process.hrtime.bigint() - t) / 1e6, r];
};
export async function measure(n = N) {
  const L = await startLite({ env: { MAU_EVENT_TICK_MS: "60000" } }),
    gw = L.gw,
    t0 = Date.now(),
    now = new Date().toISOString();
  let events = 0;
  const pub = (type, data, source = "vbl", id) => {
    gw.bus.publish({ ...envelope(type, data, { inst: "CAP", source, id }) }, `capacity:${source}`);
    events++;
  };
  try {
    L.addIdentity("cap_assessor", "CAP", "assessor");
    const rss0 = process.memoryUsage().rss,
      tSeed = Date.now();
    for (let i = 0; i < n; i++) {
      const u = `cap_s${i}`;
      L.addIdentity(u, "CAP", "student");
      for (let k = 0; k < 4; k++)
        pub(
          "assessment.result",
          k < 2
            ? {
                unified_id: u,
                source_assessment_id: `A${i}-${k}`,
                result_kind: "competency_decision",
                outcome: k ? "not_yet_competent" : "competent",
                competency_ref: `COMP-${k}`,
                assessor_unified_id: "cap_assessor",
                decided_at: now,
                official: false,
              }
            : {
                unified_id: u,
                source_assessment_id: `A${i}-${k}`,
                result_kind: "practice",
                score: 3 + k,
                max_score: 10,
                official: false,
              },
        );
      for (let e = 0; e < 2; e++)
        for (let v = 1; v <= 2; v++)
          pub("evidence.reference", {
            unified_id: u,
            source_evidence_id: `E${i}-${e}`,
            version: v,
            sha256: `${i}${e}${v}`.padEnd(64, "a").slice(0, 64),
            submitted_at: now,
            competency_ref: `COMP-${e}`,
          });
      for (let s = 0; s < 10; s++)
        pub("attendance.record", {
          unified_id: u,
          session_ref: `S${s}`,
          status: ["present", "present", "late", "absent"][s % 4],
          recorded_at: now,
        });
      for (let k = 0; k < 3; k++)
        pub("notification.created", {
          dedupe_key: `N${i}-${k}`,
          unified_id: u,
          title: `Notice ${k}`,
          severity: "info",
        });
      pub(
        "assessment.result",
        {
          unified_id: u,
          source_assessment_id: `G${i}`,
          result_kind: "summative",
          unit_ref: "U1",
          score: 60,
          max_score: 100,
          outcome: "pass",
          decided_at: now,
          official: true,
        },
        "portal",
      );
    }
    const seedMs = Date.now() - tSeed;
    gw.store.checkpoint();
    await new Promise((r) => setTimeout(r, 200));
    const dbBytes =
        statSync(gw.cfg.store.path).size +
        (existsSync(gw.cfg.store.path + "-wal") ? statSync(gw.cfg.store.path + "-wal").size : 0),
      mem = process.memoryUsage();
    const P = (id, role) => ({
        unified_id: id,
        role,
        institution_code: "CAP",
        limited: false,
        identity: gw.store.get("SELECT * FROM identities WHERE unified_id=?", id),
      }),
      mid = P(`cap_s${Math.floor(n / 2)}`, "student"),
      staff = P("cap_assessor", "assessor");
    const rep = (f, k = 30) => {
      const xs = [];
      for (let i = 0; i < k; i++) xs.push(ms(f)[0]);
      xs.sort((p, q) => p - q);
      return {
        p50_ms: +xs[Math.floor(k / 2)].toFixed(2),
        p95_ms: +xs[Math.floor(k * 0.95)].toFixed(2),
      };
    };
    const reads = {
      dashboard: rep(() => dashboard(gw.store, mid)),
      timeline: rep(() => timeline(gw.store, mid, { limit: 50 })),
      search: rep(() => search(gw.store, mid, "notice")),
      staff_worklist: rep(() => worklist(gw.store, staff), 10),
    };
    return {
      learners: n,
      events,
      seed_seconds: +(seedMs / 1000).toFixed(1),
      events_per_second: Math.round((events * 1000) / seedMs),
      db_mb: +(dbBytes / 1048576).toFixed(1),
      db_bytes_per_learner: Math.round(dbBytes / n),
      db_mb_per_1000_learners: +(((dbBytes / n) * 1000) / 1048576).toFixed(1),
      audit_rows: gw.store.get("SELECT COUNT(*) n FROM audit_log").n,
      events_rows: gw.store.get("SELECT COUNT(*) n FROM events").n,
      records_rows: gw.store.get("SELECT COUNT(*) n FROM records").n,
      rss_mb: +(mem.rss / 1048576).toFixed(0),
      rss_growth_mb: +((mem.rss - rss0) / 1048576).toFixed(0),
      reads,
      audit_chain_ok: gw.audit.verify().ok,
      elapsed_seconds: +((Date.now() - t0) / 1000).toFixed(1),
    };
  } finally {
    await L.stop();
  }
}
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop())) {
  const r = await measure(N);
  console.log(JSON.stringify(r, null, 2));
  if (a.includes("--write"))
    writeFileSync(
      join(ROOT, "documentation/operations/CAPACITY_PLAN.md"),
      [
        "# Capacity plan (measured)",
        "",
        `Measured by \`node tools/load/capacity.mjs --learners ${r.learners}\` on the build machine (Linux, Node ${process.version}, shared CPU). **These numbers are what that machine did. They are not a promise for another host: re-run the tool on the target and replace the table.**`,
        "",
        "## Storage and ingest (gateway database)",
        "",
        "| Measure | Value |",
        "|---|---|",
        `| Learners seeded | ${r.learners} (22 events each: 4 lab results, 4 evidence versions, 10 attendance, 3 notifications, 1 official result) |`,
        `| Events ingested | ${r.events} in ${r.seed_seconds} s = **${r.events_per_second} events/s** through the real bus (validation, rules, audit chain) |`,
        `| Database size | ${r.db_mb} MB total = **${r.db_mb_per_1000_learners} MB per 1,000 learners per term** (${r.db_bytes_per_learner} bytes per learner) |`,
        `| Rows | events ${r.events_rows}, records ${r.records_rows}, audit ${r.audit_rows} |`,
        `| Process memory | ${r.rss_mb} MB resident (grew ${r.rss_growth_mb} MB during the seed) |`,
        `| Audit chain after the run | ${r.audit_chain_ok ? "verifies" : "BROKEN"} |`,
        "",
        "## Read views at that size (in-process, per call)",
        "",
        "| View | p50 | p95 |",
        "|---|---|---|",
        ...Object.entries(r.reads).map(([k, v]) => `| ${k} | ${v.p50_ms} ms | ${v.p95_ms} ms |`),
        "",
        "## Sign-in and traffic (tools/load/run-local.mjs, real VBL and VTL)",
        "",
        "See `tests/results/load-report-300-signins.json` and `documentation/operations/LOAD_AND_SOAK_RESULTS.md`. The limit that matters is **VBL password hashing: about 19 sign-ins per second on the build machine**, so a hall of N people signing in at once waits about N/19 seconds for the last one (the gateway queues them; none fail). Plan lecture-start sign-ins accordingly, or stagger them.",
        "",
        "## Sizing guidance (derived from the measurements above, to be re-derived on the target)",
        "",
        `- Database growth: about ${r.db_mb_per_1000_learners} MB per 1,000 learners per term; ten terms of 5,000 learners is about ${((r.db_mb_per_1000_learners * 5 * 10) / 1024).toFixed(1)} GB. Keep backups on separate storage.`,
        "- Memory: the gateway is small; leave the rest for VBL and VTL (see their own guidance).",
        "- One gateway comfortably handles event ingest far above any realistic campus rate; scale-out is only needed for availability (`MAU_RATE_STORE=sqlite` shares limits between replicas that share the database).",
        "",
      ].join("\n"),
    );
}
