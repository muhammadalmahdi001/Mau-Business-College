// Owns every live session: creation limits, provisioning the learner's workspace and Python venv, the watchdog
// (memory, process count, lifetime, idle/detached cleanup, disk quota), and orderly shutdown.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { bad, conflict, forbidden, notFound, tooMany } from "../_common/http.mjs";
import { issueToken } from "../_common/auth.mjs";
import { limitsFor } from "./config.mjs";
import { buildLaunch, detectProfile, makeUidAllocator } from "./sandbox.mjs";
import { buildEnv, shellCommand, writeShellFiles } from "./shellenv.mjs";
import { ensureWorkspace, measureUsage, readMeta, writeMeta, wsPath } from "./workspace.mjs";
import { Session } from "./session.mjs";
import { runSandboxed } from "./runner.mjs";
import { snapshot, summarize, killTree } from "./proctree.mjs";

const VTL_CLI = path.join(path.dirname(fileURLToPath(import.meta.url)), "vtlcli", "vtl.mjs");
const PROFILES = new Set(["bash", "python", "node"]);
const MIB = 1048576;

export class TerminalManager {
  constructor({ cfg, audit, log, proxy }) {
    this.cfg = cfg;
    this.audit = audit;
    this.log = log;
    this.proxy = proxy;
    this.sessions = new Map();
    this.profile = detectProfile(cfg);
    this.uidOf = makeUidAllocator(path.join(cfg.dataDir, "uids.json"));
    this.usage = new Map(); // userId -> { bytes, files, scannedAt, truncated }
    this.provisioning = new Map(); // userId -> Promise
    this.warned = new Map();
    this.timers = [];
    this.seq = 0;
    fs.mkdirSync(cfg.workspacesDir, { recursive: true });
    if (
      this.profile.profile === "none" &&
      process.env.NODE_ENV === "production" &&
      !cfg.allowUnsafe
    ) {
      throw new Error(
        `Refusing to start in production without isolation: ${this.profile.reason}. Fix the sandbox or set TERM_ALLOW_UNSAFE=1 (not recommended).`,
      );
    }
    if (this.profile.profile === "unavailable")
      throw new Error(`TERM_SANDBOX=userns requested but ${this.profile.reason}`);
  }

  start() {
    this.timers.push(setInterval(() => this.#watchdog(), this.cfg.watchdogMs));
    this.timers.push(setInterval(() => this.#quotaScan().catch(() => {}), this.cfg.quotaScanMs));
    for (const t of this.timers) t.unref();
  }

  ids(user) {
    if (process.getuid?.() === 0 && this.profile.profile === "userns") {
      const uid = this.cfg.sandboxUid + this.uidOf(user.id);
      return { uid, gid: uid };
    }
    return { uid: process.getuid?.() ?? 0, gid: process.getgid?.() ?? 0 };
  }

  proxyUrl(user, secret) {
    return this.cfg.egressMode === "proxy" && this.proxy
      ? this.proxy.urlFor("127.0.0.1", this.cfg.proxyPort, user.id, secret)
      : "";
  }

  // Everything needed to start a process as this learner.
  async prepare(user, { profile = "bash" } = {}) {
    const { uid, gid } = this.ids(user);
    const { dir, meta } = await ensureWorkspace(this.cfg, user.id, { uid, gid });
    const home = this.profile.profile === "userns" ? this.profile.homeMount : dir;
    await writeShellFiles(dir, { profile });
    const owned = (p) => {
      if (process.getuid?.() === 0) {
        try {
          fs.chownSync(p, uid, gid);
        } catch {
          /* best effort */
        }
      }
    };
    owned(path.join(dir, ".vtl", "bashrc"));
    owned(path.join(dir, ".vtl", "inputrc"));
    const bin = path.join(dir, ".local", "bin", "vtl");
    fs.mkdirSync(path.dirname(bin), { recursive: true });
    const wrapper = `#!/bin/sh\nexec node "${VTL_CLI}" "$@"\n`;
    let cur = null;
    try {
      cur = fs.readFileSync(bin, "utf8");
    } catch {
      /* new */
    }
    if (cur !== wrapper) fs.writeFileSync(bin, wrapper, { mode: 0o755 });
    owned(bin);
    owned(path.dirname(bin));
    // git works out of the box: a name, an e-mail, `main` as the first branch, and no "dubious ownership" refusals.
    const gitcfg = path.join(dir, ".gitconfig");
    if (!fs.existsSync(gitcfg)) {
      const nm =
        String(user.name || user.id)
          .replace(/[^\p{L}\p{N} ._-]/gu, "")
          .slice(0, 60) || "Learner";
      fs.writeFileSync(
        gitcfg,
        `[user]\n\tname = ${nm}\n\temail = ${String(user.id).replace(/[^A-Za-z0-9._-]/g, "")}@learner.vtl.local\n[init]\n\tdefaultBranch = main\n[safe]\n\tdirectory = *\n[core]\n\teditor = nano\n[pull]\n\trebase = false\n`,
        { mode: 0o644 },
      );
    }
    owned(gitcfg);
    // A copy of the CA bundle inside the workspace: tools in the sandbox can read it even when the original is in a private folder.
    let caPath = "";
    if (this.cfg.caBundle && fs.existsSync(this.cfg.caBundle)) {
      try {
        const dst = path.join(dir, ".vtl", "ca-bundle.crt");
        const src = fs.readFileSync(this.cfg.caBundle);
        let have = null;
        try {
          have = fs.readFileSync(dst);
        } catch {
          /* missing */
        }
        if (!have || !have.equals(src)) fs.writeFileSync(dst, src, { mode: 0o644 });
        owned(dst);
        caPath = `${home}/.vtl/ca-bundle.crt`;
      } catch {
        /* fall back to the original path */
      }
    }
    const secret = crypto.randomBytes(18).toString("hex");
    this.proxy?.register(user.id, secret);
    const env = buildEnv(this.cfg, {
      user,
      home,
      proxyUrl: this.proxyUrl(user, secret),
      caPath,
      terminalApi: `http://127.0.0.1:${this.cfg.port}/api/v1/terminal`,
      extra: { PORT: String(this.portFor(user)) },
    });
    return { wsDir: dir, home, uid, gid, env, secret, meta };
  }

  // A port that is unique to this learner, handed to every shell as $PORT (frameworks and our templates read it).
  portFor(user) {
    return this.cfg.portBase + (this.uidOf(user.id) % this.cfg.portSpan);
  }

  // Create ~/.venv once (inside the sandbox, so its paths are valid there). Concurrent callers share one run.
  async ensureVenv(user) {
    if (this.provisioning.has(user.id)) return this.provisioning.get(user.id);
    const p = (async () => {
      const ctx = await this.prepare(user);
      try {
        const meta = await readMeta(this.cfg, user.id);
        const same =
          meta?.venv &&
          meta.venv.home === ctx.home &&
          fs.existsSync(path.join(ctx.wsDir, ".venv", "bin", "python"));
        if (same) return { created: false, ...meta.venv };
        fs.rmSync(path.join(ctx.wsDir, ".venv"), { recursive: true, force: true });
        const job = runSandboxed(this, ctx, [this.cfg.python, "-m", "venv", `${ctx.home}/.venv`], {
          timeoutMs: 120000,
        });
        const r = await job.done;
        if (r.code !== 0)
          throw new Error(`Could not create the Python environment: ${r.output.slice(-400)}`);
        const venv = { home: ctx.home, createdAt: new Date().toISOString() };
        await writeMeta(this.cfg, user.id, { venv });
        this.audit.write(user.id, "venv.created", user.id, {});
        return { created: true, ...venv };
      } finally {
        this.proxy?.revoke(ctx.secret);
      }
    })();
    this.provisioning.set(user.id, p);
    p.finally(() => this.provisioning.delete(user.id)).catch(() => {});
    return p;
  }

  userSessions(userId) {
    return [...this.sessions.values()].filter((s) => s.owner.id === userId && s.alive);
  }

  async create(user, { name, profile = "bash", cols = 80, rows = 24, cwd } = {}) {
    if (!PROFILES.has(profile)) throw bad(`profile must be one of ${[...PROFILES].join(", ")}`);
    const limits = limitsFor(this.cfg, user.role);
    if (this.userSessions(user.id).length >= limits.sessions)
      throw tooMany(`You already have ${limits.sessions} open terminals. Close one first.`, 5);
    if ([...this.sessions.values()].filter((s) => s.alive).length >= this.cfg.maxSessionsTotal)
      throw tooMany("The lab is at capacity right now. Try again in a minute.", 30);
    const u = this.usage.get(user.id);
    if (u && u.bytes > limits.diskQuotaMb * MIB * this.cfg.diskHardFactor) {
      throw forbidden(
        `Your workspace is over its disk limit (${Math.round(u.bytes / MIB)} MB of ${limits.diskQuotaMb} MB). Delete files, then open a terminal.`,
      );
    }
    const id = `t${Date.now().toString(36)}${crypto.randomBytes(3).toString("hex")}`;
    const label = String(name || `Terminal ${++this.seq}`).slice(0, 40);
    const ctx = await this.prepare(user, { profile });
    const token = issueToken(
      this.cfg.secret,
      user,
      Math.min(4 * 3600, this.cfg.maxLifetimeMin * 60),
      { scope: "cli", sid: id },
    );
    ctx.env.VTL_TOKEN = token;
    ctx.env.VTL_SESSION = id;
    ctx.env.VTL_BANNER = "1"; // only a new interactive terminal shows the welcome banner; background jobs never do
    ctx.env.VTL_PROFILE = profile;
    let startDir = null;
    if (cwd) {
      const rel = String(cwd).replace(/^\/+/, "");
      if (rel.includes("..") || rel.includes("\0")) throw bad("Invalid start folder");
      startDir = rel;
      ctx.env.VTL_START = `${ctx.home}/${rel}`;
    }
    const command = shellCommand(this.cfg, { home: ctx.home, profile });
    const launch = buildLaunch(this.cfg, {
      wsDir: ctx.wsDir,
      command,
      env: ctx.env,
      uid: ctx.uid,
      gid: ctx.gid,
      profile: this.profile,
      cpuSeconds: limits.cpuSeconds,
    });
    const session = new Session({
      id,
      owner: user,
      name: label,
      profile,
      cols,
      rows,
      launch,
      python: this.cfg.python,
      scrollbackBytes: this.cfg.scrollbackBytes,
      inputRate: this.cfg.inputRateBytesPerSec,
      onProxyRevoke: () => this.proxy?.revoke(ctx.secret),
      yourPort: this.portFor(user),
    });
    session.startDir = startDir;
    session.on("exit", (ex) => {
      this.audit.write(user.id, "session.exit", id, {
        code: ex.code,
        signal: ex.signal,
        reason: ex.reason,
        commands: session.commands,
        ms: Date.now() - session.createdAt,
      });
      session.exitedAt = Date.now();
    });
    this.sessions.set(id, session);
    session.start();
    this.audit.write(user.id, "session.start", id, {
      profile,
      sandbox: launch.profile,
      cols: session.cols,
      rows: session.rows,
    });
    return session;
  }

  get(id) {
    const s = this.sessions.get(id);
    if (!s) throw notFound("No such terminal");
    return s;
  }

  // Owners see their own; trainers/admins can look at any (read-only unless the learner allows assistance).
  access(user, id, { write = false } = {}) {
    const s = this.get(id);
    const owner = s.owner.id === user.id;
    if (owner) return s;
    if (!["trainer", "admin"].includes(user.role)) throw notFound("No such terminal");
    if (write) throw forbidden("Only the owner can do that");
    return s;
  }

  list(user, { all = false } = {}) {
    const staff = ["trainer", "admin"].includes(user.role);
    return [...this.sessions.values()]
      .filter((s) => (all && staff) || s.owner.id === user.id)
      .filter((s) => s.state !== "exited" || Date.now() - (s.exitedAt || 0) < 600000)
      .map((s) => s.info());
  }

  async destroy(id, user, reason = "closed by user") {
    const s = this.get(id);
    if (s.owner.id !== user.id && user.role !== "admin") {
      if (!["trainer", "admin"].includes(user.role)) throw notFound("No such terminal");
      throw forbidden("Only the owner or an administrator can close this terminal");
    }
    if (s.alive) {
      s.kill(reason);
      this.audit.write(user.id, "session.close", id, { owner: s.owner.id, reason });
      await new Promise((r) => {
        if (s.state === "exited") r();
        else {
          s.once("exit", r);
          setTimeout(r, 3000).unref();
        }
      });
    }
    s.closePeers(1000, "terminal closed");
    this.sessions.delete(id);
    return { closed: true };
  }

  async resources(userId) {
    const procs = snapshot();
    const mine = this.userSessions(userId).map((s) => ({
      id: s.id,
      name: s.name,
      ...(s.pid ? summarize(s.pid, procs) : { count: 0, rssBytes: 0, cpuSec: 0, top: [] }),
    }));
    return {
      sessions: mine,
      rssBytes: mine.reduce((a, m) => a + m.rssBytes, 0),
      cpuSec: Math.round(mine.reduce((a, m) => a + m.cpuSec, 0) * 10) / 10,
    };
  }

  #notify(session, msg) {
    session.broadcast({ t: "warn", msg });
  }

  #watchdog() {
    const now = Date.now();
    const procs = snapshot();
    for (const [id, s] of this.sessions) {
      if (s.state === "exited") {
        if (now - (s.exitedAt || now) > 600000) this.sessions.delete(id);
        continue;
      }
      if (!s.pid) continue;
      const sum = summarize(s.pid, procs);
      s.res = sum;
      if (sum.cpuSec > (s.lastCpu ?? 0) + 0.05) s.activeAt = now;
      s.lastCpu = sum.cpuSec;
      const memCap = this.cfg.memLimitMb * MIB;
      if (sum.rssBytes > memCap) {
        const top = sum.top[0];
        this.#notify(
          s,
          `Stopped: this terminal used ${Math.round(sum.rssBytes / MIB)} MB of memory (limit ${this.cfg.memLimitMb} MB).${top ? ` Biggest: ${top.comm} (${top.rssMb} MB).` : ""}`,
        );
        this.audit.write(s.owner.id, "session.killed", id, {
          reason: "memory",
          rssMb: Math.round(sum.rssBytes / MIB),
          limitMb: this.cfg.memLimitMb,
        });
        killTree(s.pid, procs);
        s.kill("memory limit");
        continue;
      }
      if (sum.count > this.cfg.maxProcesses) {
        this.#notify(
          s,
          `Stopped: ${sum.count} processes is over the limit of ${this.cfg.maxProcesses}.`,
        );
        this.audit.write(s.owner.id, "session.killed", id, {
          reason: "processes",
          count: sum.count,
        });
        killTree(s.pid, procs);
        s.kill("process limit");
        continue;
      }
      if (now - s.createdAt > this.cfg.maxLifetimeMin * 60000) {
        this.#notify(
          s,
          "This terminal reached the maximum session length and will close. Your files are kept.",
        );
        this.audit.write(s.owner.id, "session.killed", id, { reason: "lifetime" });
        s.kill("lifetime");
        continue;
      }
      const lastActive = Math.max(s.lastInputAt, s.activeAt || 0);
      if (
        s.peers.size === 0 &&
        now - Math.max(lastActive, s.lastOutputAt) > this.cfg.detachedKillMin * 60000
      ) {
        this.audit.write(s.owner.id, "session.killed", id, { reason: "detached" });
        s.kill("detached too long");
        continue;
      }
      if (now - lastActive > this.cfg.idleKillMin * 60000) {
        this.#notify(s, `Closed after ${this.cfg.idleKillMin} minutes with no activity.`);
        this.audit.write(s.owner.id, "session.killed", id, { reason: "idle" });
        s.kill("idle");
      }
    }
  }

  async scanUser(userId) {
    const dir = wsPath(this.cfg, userId);
    if (!fs.existsSync(dir)) return { bytes: 0, files: 0, scannedAt: Date.now() };
    const u = { ...(await measureUsage(dir)), scannedAt: Date.now() };
    this.usage.set(userId, u);
    return u;
  }

  async #quotaScan() {
    const users = new Set([...this.sessions.values()].filter((s) => s.alive).map((s) => s.owner));
    for (const owner of users) {
      const u = await this.scanUser(owner.id);
      const lim = limitsFor(this.cfg, owner.role);
      const soft = lim.diskQuotaMb * MIB;
      const hard = soft * this.cfg.diskHardFactor;
      const last = this.warned.get(owner.id) || 0;
      for (const s of this.userSessions(owner.id)) {
        if (u.bytes > hard) {
          this.#notify(
            s,
            `Disk limit exceeded (${Math.round(u.bytes / MIB)} MB of ${lim.diskQuotaMb} MB). This terminal was stopped. Delete files (try: du -sh * | sort -h) and reopen.`,
          );
          this.audit.write(owner.id, "session.killed", s.id, {
            reason: "disk",
            mb: Math.round(u.bytes / MIB),
          });
          s.kill("disk limit");
        } else if (u.bytes > soft && Date.now() - last > 300000) {
          this.#notify(
            s,
            `Your workspace is using ${Math.round(u.bytes / MIB)} MB of ${lim.diskQuotaMb} MB. Clean up soon (node_modules and caches are usually the biggest).`,
          );
        }
      }
      if (u.bytes > soft) this.warned.set(owner.id, Date.now());
    }
  }

  async quotaOf(user) {
    const lim = limitsFor(this.cfg, user.role);
    let u = this.usage.get(user.id);
    if (!u || Date.now() - u.scannedAt > 15000) u = await this.scanUser(user.id);
    return {
      usedBytes: u.bytes,
      files: u.files,
      truncated: !!u.truncated,
      quotaBytes: lim.diskQuotaMb * MIB,
      limits: lim,
      scannedAt: new Date(u.scannedAt).toISOString(),
    };
  }

  requireNotOverQuota(user, extraBytes = 0) {
    const lim = limitsFor(this.cfg, user.role);
    const u = this.usage.get(user.id);
    if (u && u.bytes + extraBytes > lim.diskQuotaMb * MIB * this.cfg.diskHardFactor)
      throw conflict(
        `Your workspace is full (${Math.round(u.bytes / MIB)} MB of ${lim.diskQuotaMb} MB). Delete something first.`,
      );
  }

  async shutdown() {
    for (const t of this.timers) clearInterval(t);
    const live = [...this.sessions.values()].filter((s) => s.alive);
    for (const s of live) s.kill("service stopping");
    await Promise.all(
      live.map(
        (s) =>
          new Promise((r) => {
            if (s.state === "exited") r();
            else {
              s.once("exit", r);
              setTimeout(r, 2500).unref();
            }
          }),
      ),
    );
    for (const s of this.sessions.values()) s.closePeers(1001, "service stopping");
  }

  health() {
    const live = [...this.sessions.values()].filter((s) => s.alive);
    return {
      sessions: live.length,
      users: new Set(live.map((s) => s.owner.id)).size,
      sandbox: this.profile.profile,
      sandboxReason: this.profile.reason,
    };
  }
}
