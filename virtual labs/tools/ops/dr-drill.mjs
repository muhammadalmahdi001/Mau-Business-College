#!/usr/bin/env node
// INT-211 (PRD-OPS-05): a TIMED disaster-recovery drill, scriptable and repeatable. It (1) builds and verifies a release archive (the "rebuild from
// zip" part), (2) populates a gateway database, snapshots it with the other two stores, (3) destroys the original, (4) restores into an empty
// directory, (5) starts a gateway on the restored database and checks it answers, the audit chain verifies and the event count is unchanged.
// Each step is timed. What it cannot do is rebuild a HOST (OS, Docker, TLS, DNS): that part of a real drill needs real infrastructure.
//   node tools/ops/dr-drill.mjs [--learners 200] [--write]
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { startLite, envelope } from "../../tests/helpers/lite.mjs";
import { backup, verifyBackup, restore } from "./backup.mjs";
import {
  build as buildRelease,
  verify as verifyRelease,
  newKeyPair,
} from "../release/build-release.mjs";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", ".."),
  a = process.argv.slice(2),
  N = a.includes("--learners") ? +a[a.indexOf("--learners") + 1] : 200;
export async function drill(n = N) {
  const steps = [],
    t = (name, f) => {
      const s = Date.now();
      return Promise.resolve(f()).then((r) => {
        steps.push({ step: name, seconds: +((Date.now() - s) / 1000).toFixed(2) });
        return r;
      });
    },
    work = mkdtempSync(join(tmpdir(), "dr-"));
  try {
    const keys = newKeyPair(),
      rel = await t("1. build and sign a release archive", () =>
        buildRelease({
          root: ROOT,
          out: join(work, "release"),
          version: "drill",
          keyPem: keys.privateKeyPem,
        }),
      );
    await t("2. unpack it elsewhere and verify every file, the signature and the originals", () => {
      const v = verifyRelease({
        zip: rel.zip,
        manifest: rel.manifest,
        pubkeyPem: keys.publicKeyPem,
      });
      if (!v.ok) throw new Error(v.problems[0]);
    });
    const L = await startLite(),
      dbPath = L.gw.cfg.store.path;
    for (let i = 0; i < n; i++) {
      const u = `dr_s${i}`;
      L.addIdentity(u, "DR", "student");
      for (let k = 0; k < 10; k++)
        L.gw.bus.publish(
          envelope(
            "notification.created",
            { dedupe_key: `d${i}-${k}`, unified_id: u, title: "x" },
            { inst: "DR" },
          ),
          "drill",
        );
    }
    const before = L.gw.store.get("SELECT COUNT(*) n FROM events").n;
    L.gw.store.checkpoint();
    const vtlDir = join(work, "vtl");
    mkdirSync(join(vtlDir, "ws"), { recursive: true });
    writeFileSync(join(vtlDir, "users.json"), "{}");
    const vblDb = join(work, "vbl.db");
    execFileSync(
      "python3",
      [
        "-c",
        `import sys; sys.path.insert(0, ${JSON.stringify(join(ROOT, "vbl/backend"))}); from vbl.db import Database; Database(${JSON.stringify(vblDb)})`,
      ],
      { env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" } },
    );
    const bk = join(work, "backup");
    await t(`3. back up all three stores (${n} learners, ${before} events)`, () =>
      backup({ out: bk, integrationDb: dbPath, vblDb, vtlData: vtlDir }),
    );
    await L.stop();
    await t("4. verify the backup (hashes, SQLite integrity, audit chain)", () => {
      const v = verifyBackup(bk);
      if (!v.ok) throw new Error(v.problems[0]);
    });
    rmSync(dbPath, { force: true });
    rmSync(dbPath + "-wal", { force: true });
    rmSync(dbPath + "-shm", { force: true }); // the disaster
    const to = join(work, "restored");
    await t("5. restore into an empty directory", () => restore({ from: bk, to }));
    const R = await t("6. start a gateway on the restored database", () =>
      startLite({ env: { MAU_INTEGRATION_DB: join(to, "integration", "integration.db") } }),
    );
    const res = await t(
      "7. check: it answers, the audit chain verifies, no event was lost",
      async () => ({
        live: (await R.call("/health/live")).status,
        chain: R.gw.audit.verify().ok,
        events: R.gw.store.get("SELECT COUNT(*) n FROM events").n,
      }),
    );
    await R.stop();
    const ok = res.live === 200 && res.chain && res.events === before;
    return {
      ok,
      learners: n,
      events_before: before,
      events_after: res.events,
      total_seconds: +steps.reduce((x, s) => x + s.seconds, 0).toFixed(2),
      steps,
    };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop())) {
  const r = await drill(N);
  for (const s of r.steps) console.log(`${String(s.seconds).padStart(7)} s  ${s.step}`);
  console.log(
    `${r.ok ? "DRILL PASSED" : "DRILL FAILED"}: ${r.events_after}/${r.events_before} events, total ${r.total_seconds} s`,
  );
  if (a.includes("--write"))
    writeFileSync(
      join(ROOT, "documentation/operations/DISASTER_RECOVERY.md"),
      [
        "# Disaster-recovery runbook and drill",
        "",
        "## Targets (proposed; the institution decides)",
        "",
        "| | Proposal | Why |",
        "|---|---|---|",
        "| RPO (data you may lose) | 1 hour for the gateway database; the labs' own backup schedule for VBL and VTL | hourly `backup.mjs` is cheap (a few seconds); the event log can be re-published by the sources |",
        "| RTO (time to be back) | 1 hour on prepared infrastructure | restore is minutes; the rest is provisioning the host |",
        "",
        "## Procedure",
        "",
        "1. Provision a host with Node 22+, Python 3.11+ and the same environment file (secrets come from the secrets store, never from the backup).",
        "2. Unpack the last verified release: `node tools/release/build-release.mjs verify ZIP --manifest M --pubkey P`.",
        "3. Restore: `node tools/ops/backup.mjs restore --from BACKUP --to /var/lib/mau` (it refuses a backup that does not verify).",
        "4. Start the three services (`systemctl start mau.target`, or the launcher).",
        "5. Check `/health/services`, sign in, open both labs, run `GET /audit/verify`.",
        "6. Record the time taken and any step that needed a person.",
        "",
        "## The scripted drill (executed on the build machine)",
        "",
        `Command: \`node tools/ops/dr-drill.mjs --learners ${r.learners}\``,
        "",
        "| Step | Seconds |",
        "|---|---|",
        ...r.steps.map((s) => `| ${s.step} | ${s.seconds} |`),
        "",
        `Result: **${r.ok ? "passed" : "FAILED"}**: ${r.events_after} of ${r.events_before} events present after restore, audit chain verified, gateway answered. Total ${r.total_seconds} s.`,
        "",
        "## What this drill does not cover (needs real infrastructure)",
        "",
        "Rebuilding a host from nothing (OS, Docker, TLS certificates, DNS), restoring the VBL sealed database with its data key on another machine, and a drill performed by the people who will do it in an emergency. Until those are done, the register lists disaster recovery as not fully exercised.",
        "",
      ].join("\n"),
    );
  process.exit(r.ok ? 0 : 1);
}
