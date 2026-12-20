import { createApp } from "./app";
import { createHttpServer, gracefulClose } from "./server";
import { restoreFromMirror, startMirror } from "./pgmirror";
import { loadServerConfig } from "./config";
import { startLoop } from "./loop";
import { C } from "./collections";
import { hashPassword } from "../core/crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { readBackup, restoreInto } from "../core/backup-restore";
import { seedDemo, seedDemoUsers } from "./demo-seed";
import { seedDemoF3, seedDemoUsersF3 } from "./demo-seed-f3";
import { seedDemoF4All } from "./demo-seed-f4";
import { seedDemoF2, seedDemoUsersF2 } from "./demo-seed-f2";
import { B2Client } from "./b2";
import { purgeDemo } from "./demo-purge";
import { checkStorage } from "./storage-check";

/**
 * Entry point of the standalone subsystem.
 *   POE_SECRET=<32+ chars> POE_DATA_DIR=./data PORT=8080 tsx src/backend/runtime/main.ts serve
 *   POE_SECRET=... POE_DATA_DIR=<new empty dir> tsx src/backend/runtime/main.ts restore <backup file>
 *   POE_SECRET=... POE_DATA_DIR=... tsx src/backend/runtime/main.ts add-user <username> <password> <role,role>
 * It reads no other configuration and refuses to start with a weak secret.
 */
async function main() {
  const [cmd = "serve", ...args] = process.argv.slice(2);
  const { config: cfg, errors, warnings } = loadServerConfig(process.env);
  for (const w of warnings) console.warn(`warning: ${w}`);
  if (errors.length) {
    console.error("configuration problems:\n" + errors.map((e) => `  - ${e}`).join("\n"));
    process.exit(2);
  }
  if (cmd === "check-config") {
    console.log(`configuration is valid (${cfg.nodeEnv}, port ${cfg.port}, data ${cfg.dataDir})`);
    return;
  }
  const { secret, dataDir } = cfg;
  const remoteStore = cfg.b2 ? new B2Client(cfg.b2) : undefined;
  if (cmd === "check-notifications") {
    const { smtpVerify, smtpSend, smsVerify, smsSend } = await import("./providers");
    let bad = 0;
    const say = (ok: boolean, msg: string) => {
      console.log(`  ${ok ? "ok  " : "FAIL"}  ${msg}`);
      if (!ok) bad++;
    };
    const arg = (n: string) => {
      const i = args.indexOf(n);
      return i >= 0 ? args[i + 1] : undefined;
    };
    if (!cfg.providers.smtp && !cfg.providers.sms) {
      console.log(
        "  no email or SMS provider is configured here (POE_SMTP_HOST, POE_AT_USERNAME...). If you use the notification integration, test it from Tools instead.",
      );
      process.exit(1);
    }
    if (cfg.providers.smtp) {
      try {
        await smtpVerify(cfg.providers.smtp);
        say(true, `email: signed in to ${cfg.providers.smtp.host}:${cfg.providers.smtp.port}`);
      } catch (e: any) {
        say(false, `email: ${e.message}`);
      }
      const to = arg("--email");
      if (to) {
        try {
          const r = await smtpSend(cfg.providers.smtp, {
            to,
            subject: "PoE notification check",
            body: "This is a test message from the PoE server. If you can read it, email delivery works.",
          });
          say(
            true,
            `email: accepted for ${to} (${r.ref}); now check that it arrived (also the spam folder)`,
          );
        } catch (e: any) {
          say(false, `email: ${e.message}`);
        }
      } else console.log("  note  add --email you@example.com to send a real test message");
    }
    if (cfg.providers.sms) {
      try {
        const r = await smsVerify(cfg.providers.sms);
        say(true, `sms: credentials accepted${r.balance ? `, balance ${r.balance}` : ""}`);
      } catch (e: any) {
        say(false, `sms: ${e.message}`);
      }
      const to = arg("--sms");
      if (to) {
        try {
          const r = await smsSend(cfg.providers.sms, {
            to,
            body: "PoE notification check: SMS delivery works.",
          });
          say(true, `sms: accepted for ${to} (${r.ref}); confirm the phone received it`);
        } catch (e: any) {
          say(false, `sms: ${e.message}`);
        }
      } else console.log("  note  add --sms +2547XXXXXXXX to send a real test message");
    }
    process.exit(bad ? 1 : 0);
  }
  if (cmd === "check-storage") {
    const r = await checkStorage(remoteStore, { dataDir, deep: args.includes("--deep") });
    for (const l of r.lines) console.log(l);
    process.exit(r.ok ? 0 : 1);
  }
  // On hosts with a throw-away disk, bring the data back from PostgreSQL before the store is opened.
  if (cmd === "serve" || cmd === undefined) {
    try {
      console.log(JSON.stringify({ level: "info", msg: "database mirror", result: await restoreFromMirror(dataDir) }));
    } catch (e: any) {
      console.error(`database mirror could not be read: ${e.message}`);
      process.exit(1); // starting empty would let the next sync overwrite the good copy
    }
  }
  const app = createApp({
    secret,
    dataDir,
    allowDevActorHeader: cfg.allowDevActor && cfg.nodeEnv !== "production",
    remoteStore,
    cacheMaxBytes: cfg.cacheMaxBytes,
    providers: cfg.providers,
  });
  process.env.POE_MAX_EVIDENCE_MB = String(Math.round(cfg.maxEvidenceBytes / 1024 / 1024));

  if (cmd === "purge-demo") {
    const confirm = args.includes("--confirm");
    const r = await purgeDemo(app, { confirm });
    console.log(
      `${r.executed ? "removed" : "would remove"}: ${r.users.length} demo account(s) [${r.users.join(", ")}], ${r.records.length} demo record(s)`,
    );
    for (const [c, n] of Object.entries(r.byCollection)) console.log(`  ${c}: ${n}`);
    for (const b of r.blockers) console.error(`blocked: ${b}`);
    if (r.executed)
      console.log(`verified backup taken first: ${r.backup}; files released: ${r.filesReleased}`);
    else if (!r.blockers.length)
      console.log(
        "this was a dry run; run again with --confirm to remove them (a verified backup is taken first)",
      );
    app.close();
    process.exit(r.blockers.length ? 1 : 0);
  }
  if (cmd === "migrate-storage") {
    if (!remoteStore) {
      console.error('POE_STORAGE is not "b2"; nothing to migrate to');
      app.close();
      process.exit(2);
    }
    let total = 0;
    for (;;) {
      const r = await app.rt.blobs.migrateToRemote!(200);
      total += r.uploaded;
      console.log(`uploaded ${r.uploaded}, failed ${r.failed}, remaining ${r.remaining}`);
      if (!r.remaining || (!r.uploaded && r.failed)) {
        app.close();
        process.exit(r.remaining ? 1 : 0);
      }
    }
  }

  if (cmd === "add-user") {
    const [username, password, roles = "student", actorId] = args;
    if (!username || !password || password.length < 12) {
      console.error("usage: add-user <username> <password (min 12 chars)> <role,role> [actorId]");
      app.close();
      process.exit(2);
    }
    app.store.put(C.users, username.toLowerCase(), {
      username: username.toLowerCase(),
      roles: roles.split(","),
      actorId: actorId || undefined,
      passwordHash: hashPassword(password),
      mfa: null,
      createdAt: new Date().toISOString(),
    });
    console.log(`user ${username} saved with roles ${roles}`);
    app.close();
    return;
  }

  if (cmd === "restore") {
    const [file] = args;
    if (!file) {
      console.error(
        "usage: restore <backup file from <data dir>/backups>   (use a new, empty POE_DATA_DIR and the same POE_SECRET; copy the old blobs/ folder across afterwards)",
      );
      app.close();
      process.exit(2);
    }
    try {
      const parsed = readBackup(readFileSync(file), app.rt.keys.derive("backup"));
      const r = restoreInto(app.store, parsed);
      console.log(
        `restored ${r.documents} records in ${r.collections} collections; copy the old data directory's blobs/ folder into ${dataDir}/blobs before starting`,
      );
      app.close();
      return;
    } catch (e: any) {
      console.error(`restore refused: ${e.message}`);
      app.close();
      process.exit(1);
    }
  }

  if (cfg.seedDemo) {
    const pw = process.env.POE_DEMO_PASSWORD ?? "";
    if (pw.length < 12) {
      console.error(
        "POE_SEED_DEMO=1 also needs POE_DEMO_PASSWORD (min 12 chars) for the demo accounts",
      );
      app.close();
      process.exit(2);
    }
    await seedDemo(app);
    seedDemoUsers(app, pw, hashPassword);
    await seedDemoF2(app);
    seedDemoUsersF2(app, pw, hashPassword);
    await seedDemoF3(app);
    seedDemoUsersF3(app, pw, hashPassword);
    await seedDemoF4All(app);
    console.log(
      "demo data loaded; accounts: demo-learner, demo-assessor, demo-coordinator, demo-sysadmin, demo-verifier, demo-trainer, demo-admin",
    );
  }

  app.retention(cfg.retention);
  const server = createHttpServer(app, {
    staticDir:
      cfg.staticDir ??
      (existsSync(join(process.cwd(), "dist-app", "index.html")) ? "dist-app" : undefined),
    maxRequestsPerMinute: cfg.maxRequestsPerMinute,
    loginAttemptsPerMinute: cfg.loginAttemptsPerMinute,
    trustedProxies: cfg.trustedProxies,
    corsOrigins: cfg.corsOrigins,
    hsts: cfg.hsts,
    metricsToken: cfg.metricsToken,
    maxJsonBytes: cfg.maxJsonBytes,
    maxChunkBytes: cfg.maxChunkBytes,
    maxSseStreams: cfg.maxSseStreams,
    maxSseStreamsPerActor: cfg.maxSseStreamsPerActor,
    requestTimeoutMs: cfg.requestTimeoutMs,
    headersTimeoutMs: cfg.headersTimeoutMs,
    keepAliveTimeoutMs: cfg.keepAliveTimeoutMs,
    logLevel: cfg.logLevel,
  });

  // One pass at a time: scheduler, events, jobs. Housekeeping runs about once an hour, inside the same pass so it never overlaps a job.
  let lastRetention = Date.now();
  let lastStorage = 0;
  // Storage upkeep, about once a minute: delete remote copies of released files, upload anything not yet remote, keep the local cache within its limit.
  const storageUpkeep = async () => {
    if (!remoteStore || Date.now() - lastStorage < 60_000) return;
    lastStorage = Date.now();
    const b = app.rt.blobs;
    try {
      const d = await b.drainRemoteDeletes!(100);
      const m = await b.migrateToRemote!(20);
      const t = b.trimCache!(cfg.cacheMaxBytes);
      if (d.deleted || d.failed || m.uploaded || m.failed || t.evicted)
        console.log(
          JSON.stringify({
            level: d.failed || m.failed ? "warn" : "info",
            msg: "storage upkeep",
            remoteDeleted: d.deleted,
            deleteFailed: d.failed,
            uploaded: m.uploaded,
            uploadFailed: m.failed,
            cacheEvicted: t.evicted,
          }),
        );
    } catch (e: any) {
      console.error(
        JSON.stringify({
          level: "error",
          msg: "storage upkeep failed",
          error: String(e?.message ?? e).slice(0, 300),
        }),
      );
    }
  };
  const loop = startLoop(
    async () => {
      await app.settle();
      await storageUpkeep();
      if (Date.now() - lastRetention > 3_600_000) {
        lastRetention = Date.now();
        const r = app.retention();
        if (r.eventsRemoved + r.jobsRemoved + r.callsRemoved + r.deliveriesRemoved)
          console.log(JSON.stringify({ level: "info", msg: "retention", ...r }));
      }
    },
    {
      intervalMs: cfg.loopIntervalMs,
      now: app.rt.clock,
      onError: (e: any) =>
        console.error(
          JSON.stringify({
            level: "error",
            msg: "loop pass failed",
            error: String(e?.message ?? e).slice(0, 300),
          }),
        ),
    },
  );
  (app as any).loopStats = () => loop.stats();

  server.listen(cfg.port, cfg.host, () =>
    console.log(
      JSON.stringify({
        level: "info",
        msg: "listening",
        port: cfg.port,
        host: cfg.host,
        dataDir,
        env: cfg.nodeEnv,
      }),
    ),
  );
  server.on("error", (e: any) => {
    console.error(
      JSON.stringify({
        level: "error",
        msg: "server error",
        code: e?.code,
        error: String(e?.message ?? e),
      }),
    );
    process.exit(1);
  });

  const mirror = startMirror(dataDir);
  let stopping = false;
  const stop = async (sig: string) => {
    if (stopping) return;
    stopping = true;
    console.log(JSON.stringify({ level: "info", msg: "shutting down", signal: sig }));
    const hard = setTimeout(() => {
      console.error("shutdown took too long; exiting");
      process.exit(1);
    }, cfg.shutdownGraceMs + 5000);
    hard.unref();
    await gracefulClose(server, cfg.shutdownGraceMs);
    const clean = await loop.stop(cfg.shutdownGraceMs);
    if (!clean) console.error("a loop pass was still running at shutdown");
    app.close();
    await mirror?.stop();
    process.exit(clean ? 0 : 1);
  };
  process.on("SIGINT", () => void stop("SIGINT"));
  process.on("SIGTERM", () => void stop("SIGTERM"));
  process.on("unhandledRejection", (e: any) =>
    console.error(
      JSON.stringify({
        level: "error",
        msg: "unhandled rejection",
        error: String(e?.message ?? e).slice(0, 300),
      }),
    ),
  );
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
