// Package management for the browser panel (the shell can of course run npm/pip itself).
// Installs run as sandboxed jobs with live output, per-user serialisation and a global concurrency cap.
// Specs are validated against strict patterns so a name can never become a command-line flag or a URL.
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import zlib from "node:zlib";
import path from "node:path";
import { EventEmitter } from "node:events";
import { bad, conflict, notFound, tooMany } from "../_common/http.mjs";
import { runSandboxed } from "./runner.mjs";
import { resolveInside, toRel } from "./workspace.mjs";

export const NPM_SPEC =
  /^(@[a-z0-9][a-z0-9._~-]*\/)?[a-z0-9][a-z0-9._~-]*(@[A-Za-z0-9._^~<>=*|-]+)?$/;
export const PIP_SPEC =
  /^[A-Za-z0-9][A-Za-z0-9._-]*(\[[A-Za-z0-9,._-]+\])?((==|>=|<=|~=|!=|<|>)[A-Za-z0-9.*+!_-]+(,(==|>=|<=|~=|!=|<|>)[A-Za-z0-9.*+!_-]+)*)?$/;
const PIP_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const NPM_NAME = /^(@[a-z0-9][a-z0-9._~-]*\/)?[a-z0-9][a-z0-9._~-]*$/;

export const PRESETS = [
  {
    id: "data-science",
    title: "Data science",
    manager: "pip",
    packages: ["numpy", "pandas", "scipy", "matplotlib", "seaborn", "statsmodels", "openpyxl"],
    sizeMb: 260,
    summary: "Tables, statistics, charts and Excel files.",
  },
  {
    id: "ml",
    title: "Machine learning (classic)",
    manager: "pip",
    packages: ["numpy", "pandas", "scipy", "scikit-learn", "matplotlib", "joblib"],
    sizeMb: 230,
    summary: "scikit-learn models: regression, trees, clustering, evaluation.",
  },
  {
    id: "deep-learning-cpu",
    title: "Deep learning (CPU)",
    manager: "pip",
    packages: ["numpy", "torch"],
    indexUrl: "https://download.pytorch.org/whl/cpu",
    sizeMb: 800,
    summary: "PyTorch for small neural networks on CPU. Large download.",
  },
  {
    id: "nlp",
    title: "Language models and text",
    manager: "pip",
    packages: ["numpy", "scikit-learn", "nltk", "tokenizers", "huggingface_hub"],
    sizeMb: 180,
    summary: "Tokenising, text features, downloading small models.",
  },
  {
    id: "web-python",
    title: "Web apps in Python",
    manager: "pip",
    packages: ["flask", "requests", "jinja2", "pytest"],
    sizeMb: 25,
    summary: "Flask, HTTP client and tests.",
  },
  {
    id: "web-node",
    title: "Web apps in Node",
    manager: "npm",
    packages: ["express", "cors", "dotenv"],
    sizeMb: 15,
    summary: "Express with CORS and environment files.",
  },
  {
    id: "node-testing",
    title: "Testing in Node",
    manager: "npm",
    packages: ["vitest"],
    dev: true,
    sizeMb: 60,
    summary: "Fast unit tests.",
  },
  {
    id: "security-labs",
    title: "Security basics (Python)",
    manager: "pip",
    packages: ["cryptography", "pyjwt", "passlib", "requests"],
    sizeMb: 40,
    summary: "Hashing, tokens, encryption exercises.",
  },
];

export function validateSpecs(manager, specs) {
  if (!["npm", "pip"].includes(manager)) throw bad("manager must be npm or pip");
  if (!Array.isArray(specs) || !specs.length) throw bad("Give at least one package");
  if (specs.length > 40) throw bad("At most 40 packages per request");
  const re = manager === "npm" ? NPM_SPEC : PIP_SPEC;
  for (const s of specs) {
    if (typeof s !== "string" || s.length > 120 || !re.test(s))
      throw bad(`"${String(s).slice(0, 60)}" is not a valid ${manager} package name`);
  }
  return specs;
}

export class PackageService extends EventEmitter {
  constructor({ manager, audit, log, fetchJson }) {
    super();
    this.m = manager;
    this.audit = audit;
    this.log = log;
    this.jobs = new Map();
    this.cache = new Map();
    this.fetchJson = fetchJson || httpsJson;
  }

  activeFor(userId) {
    return [...this.jobs.values()].find((j) => j.user === userId && j.state === "running");
  }

  async start(
    user,
    {
      manager,
      packages = [],
      preset,
      cwd = "",
      global = false,
      dev = false,
      upgrade = false,
      action = "install",
    },
  ) {
    let pkgs = packages;
    let indexUrl = "";
    let isDev = dev;
    if (preset) {
      const p = PRESETS.find((x) => x.id === preset);
      if (!p) throw notFound("Unknown environment set");
      manager = p.manager;
      pkgs = p.packages;
      indexUrl = p.indexUrl || "";
      isDev = !!p.dev;
    }
    validateSpecs(manager, pkgs);
    if (!["install", "uninstall"].includes(action))
      throw bad("action must be install or uninstall");
    if (this.activeFor(user.id))
      throw conflict("You already have an install running. Wait for it to finish or cancel it.");
    if (
      [...this.jobs.values()].filter((j) => j.state === "running").length >=
      this.m.cfg.maxConcurrentInstalls
    )
      throw tooMany("Many installs are running right now. Try again in a minute.", 20);
    this.m.requireNotOverQuota(user);

    const ctx = await this.m.prepare(user);
    let argv;
    let workdir;
    let projectRel = "";
    if (manager === "pip") {
      await this.m.ensureVenv(user);
      const py = `${ctx.home}/.venv/bin/python`;
      argv =
        action === "uninstall"
          ? [py, "-m", "pip", "uninstall", "-y", ...pkgs]
          : [
              py,
              "-m",
              "pip",
              "install",
              "--progress-bar",
              "off",
              ...(upgrade ? ["--upgrade"] : []),
              ...(indexUrl ? ["--extra-index-url", indexUrl] : []),
              ...pkgs,
            ];
      if (indexUrl && this.m.cfg.egressMode === "proxy")
        argv.splice(
          argv.indexOf("--extra-index-url"),
          2,
          "--index-url",
          indexUrl,
          "--extra-index-url",
          "https://pypi.org/simple",
        );
    } else {
      const rel = global ? "" : cwd || "projects/scratch";
      const full = await resolveInside(ctx.wsDir, rel, { forWrite: true });
      if (!global) {
        fs.mkdirSync(full, { recursive: true });
        if (process.getuid?.() === 0) {
          try {
            fs.chownSync(full, ctx.uid, ctx.gid);
          } catch {
            /* best effort */
          }
        }
        projectRel = toRel(ctx.wsDir, full);
        workdir = `${ctx.home}/${projectRel}`;
        if (!fs.existsSync(path.join(full, "package.json"))) {
          const name = (path.basename(full) || "project")
            .toLowerCase()
            .replace(/[^a-z0-9-_.]/g, "-");
          fs.writeFileSync(
            path.join(full, "package.json"),
            JSON.stringify({ name, version: "1.0.0", private: true, type: "commonjs" }, null, 2),
          );
          if (process.getuid?.() === 0) {
            try {
              fs.chownSync(path.join(full, "package.json"), ctx.uid, ctx.gid);
            } catch {
              /* best effort */
            }
          }
        }
      }
      argv =
        action === "uninstall"
          ? ["npm", "uninstall", ...(global ? ["-g"] : []), ...pkgs]
          : [
              "npm",
              "install",
              ...(global ? ["-g"] : []),
              ...(isDev ? ["--save-dev"] : []),
              "--no-audit",
              ...pkgs,
            ];
    }

    const job = {
      id: `j${crypto.randomBytes(5).toString("hex")}`,
      user: user.id,
      manager,
      action,
      packages: pkgs,
      preset: preset || null,
      cwd: projectRel,
      state: "running",
      startedAt: Date.now(),
      finishedAt: null,
      code: null,
      log: "",
      cmd: argv.join(" "),
      bytes: 0,
    };
    this.jobs.set(job.id, job);
    this.audit.write(user.id, `package.${action}`, job.id, {
      manager,
      packages: pkgs,
      preset: preset || null,
      global,
    });
    const run = runSandboxed(this.m, ctx, argv, {
      timeoutMs: this.m.cfg.installTimeoutMin * 60000,
      cwd: workdir,
      onData: (s) => {
        job.log += s;
        if (job.log.length > 200000) job.log = job.log.slice(-150000);
        job.bytes += s.length;
        this.emit(job.id, { type: "data", data: s });
      },
    });
    job.kill = run.kill;
    run.done.then((r) => {
      job.state = job.cancelled
        ? "cancelled"
        : r.timedOut
          ? "timeout"
          : r.code === 0
            ? "done"
            : "failed";
      job.code = r.code;
      job.finishedAt = Date.now();
      job.log = (job.log || r.output).slice(-150000);
      this.cache.delete(`${user.id}:pip`);
      this.m.proxy?.revoke(ctx.secret);
      this.audit.write(user.id, "package.finish", job.id, {
        state: job.state,
        code: r.code,
        ms: job.finishedAt - job.startedAt,
      });
      this.emit(job.id, { type: "end", state: job.state, code: r.code });
      setTimeout(() => this.jobs.delete(job.id), 3600000).unref();
    });
    return this.view(job);
  }

  view(job, { log = false } = {}) {
    const { kill, ...rest } = job;
    return {
      ...rest,
      log: log ? job.log : undefined,
      ms: (job.finishedAt || Date.now()) - job.startedAt,
    };
  }

  get(user, id) {
    const j = this.jobs.get(id);
    if (!j || (j.user !== user.id && user.role === "student")) throw notFound("No such install");
    return j;
  }

  list(user) {
    return [...this.jobs.values()]
      .filter((j) => j.user === user.id)
      .sort((a, b) => b.startedAt - a.startedAt)
      .slice(0, 20)
      .map((j) => this.view(j));
  }

  cancel(user, id) {
    const j = this.get(user, id);
    if (j.state !== "running") return this.view(j);
    j.cancelled = true;
    j.kill?.();
    return this.view(j);
  }

  // ---- listings ----
  // The list is cached, but the cache is keyed on the venv's site-packages folder (its modified time changes whenever a package is
  // added or removed, from this panel or from a terminal), so it can never show a stale list after an install.
  #pipStamp(userId) {
    const lib = path.join(this.m.cfg.workspacesDir, userId, ".venv", "lib");
    try {
      const sp = fs
        .readdirSync(lib)
        .map((d) => path.join(lib, d, "site-packages"))
        .find((d) => fs.existsSync(d));
      return sp ? `${fs.statSync(sp).mtimeMs}:${fs.readdirSync(sp).length}` : "none";
    } catch {
      return "none";
    }
  }

  async installedPip(user, { fresh = false } = {}) {
    const key = `${user.id}:pip`;
    const stamp = this.#pipStamp(user.id);
    const hit = this.cache.get(key);
    if (!fresh && hit && hit.stamp === stamp && Date.now() - hit.at < 60000) return hit.data;
    const meta = await this.m.ensureVenv(user);
    const ctx = await this.m.prepare(user);
    try {
      const run = runSandboxed(
        this.m,
        ctx,
        [
          `${ctx.home}/.venv/bin/python`,
          "-m",
          "pip",
          "list",
          "--format=json",
          "--disable-pip-version-check",
        ],
        { timeoutMs: 60000 },
      );
      const r = await run.done;
      let list = [];
      try {
        list = JSON.parse(r.output.slice(r.output.indexOf("[")));
      } catch {
        /* empty */
      }
      const data = {
        venv: { ready: true, createdNow: !!meta.created },
        packages: list
          .filter((p) => !["pip", "setuptools", "wheel"].includes(p.name))
          .sort((a, b) => a.name.localeCompare(b.name)),
      };
      this.cache.set(key, { at: Date.now(), stamp: this.#pipStamp(user.id), data });
      return data;
    } finally {
      this.m.proxy?.revoke(ctx.secret);
    }
  }

  async installedNpm(user, cwd = "", global = false) {
    const ctx = await this.m.prepare(user);
    try {
      const rel = global ? "" : cwd || "projects/scratch";
      // A project folder that does not exist yet is the normal first visit (projects/scratch): answer with an empty list, never a 404.
      const full = await resolveInside(ctx.wsDir, rel);
      const wd = global ? undefined : `${ctx.home}/${toRel(ctx.wsDir, full)}`;
      if (!global && !fs.existsSync(path.join(full, "package.json"))) {
        return {
          cwd: toRel(ctx.wsDir, full),
          packages: [],
          exists: fs.existsSync(full),
          note: "No package.json here yet. The first install creates one.",
        };
      }
      const run = runSandboxed(
        this.m,
        ctx,
        ["npm", "ls", "--depth=0", "--json", ...(global ? ["-g"] : [])],
        { timeoutMs: 60000, cwd: wd },
      );
      const r = await run.done;
      let tree = {};
      try {
        tree = JSON.parse(r.output.slice(r.output.indexOf("{")));
      } catch {
        /* empty */
      }
      const packages = Object.entries(tree.dependencies || {})
        .map(([name, v]) => ({ name, version: v.version || null, missing: !!v.missing }))
        .sort((a, b) => a.name.localeCompare(b.name));
      return { cwd: global ? "(global)" : toRel(ctx.wsDir, full), packages };
    } finally {
      this.m.proxy?.revoke(ctx.secret);
    }
  }

  npmProjects(user) {
    const root = path.join(this.m.cfg.workspacesDir, user.id, "projects");
    const out = [];
    if (!fs.existsSync(root)) return out;
    for (const e of fs.readdirSync(root, { withFileTypes: true })) {
      if (e.isDirectory() && fs.existsSync(path.join(root, e.name, "package.json")))
        out.push(`projects/${e.name}`);
    }
    return out.sort();
  }

  // ---- registry lookups (made by the service itself, to fixed hosts only) ----
  async check(manager, name) {
    if (manager === "pip") {
      const base = name.split(/[<>=!~[]/)[0];
      if (!PIP_NAME.test(base)) throw bad("Not a valid Python package name");
      const j = await this.fetchJson(`https://pypi.org/pypi/${encodeURIComponent(base)}/json`);
      if (!j) return { exists: false, name: base };
      return {
        exists: true,
        name: j.info.name,
        version: j.info.version,
        summary: j.info.summary,
        requiresPython: j.info.requires_python,
        home: j.info.home_page || j.info.project_urls?.Homepage || null,
        license: j.info.license ? String(j.info.license).slice(0, 80) : null,
      };
    }
    if (manager === "npm") {
      const base = name.replace(/@[^/@]+$/, "");
      if (!NPM_NAME.test(base)) throw bad("Not a valid npm package name");
      const j = await this.fetchJson(
        `https://registry.npmjs.org/${base.replace("/", "%2F")}/latest`,
      );
      if (!j) return { exists: false, name: base };
      return {
        exists: true,
        name: j.name,
        version: j.version,
        summary: j.description || "",
        license: typeof j.license === "string" ? j.license : null,
        home: j.homepage || null,
      };
    }
    throw bad("manager must be npm or pip");
  }

  async searchNpm(text) {
    if (!/^[\w@/ .-]{2,60}$/.test(text)) throw bad("Search text must be 2-60 simple characters");
    const j = await this.fetchJson(
      `https://registry.npmjs.org/-/v1/search?size=12&text=${encodeURIComponent(text)}`,
    );
    return (j?.objects || []).map((o) => ({
      name: o.package.name,
      version: o.package.version,
      summary: o.package.description || "",
    }));
  }
}

// Registry look-ups made by the service itself. Records for big projects (numpy, scipy, pandas) are several MB, so the body is
// requested gzip-compressed, the limit is generous, and answers are cached for a short while (also shared between learners).
const REGISTRY_HOSTS = ["pypi.org", "registry.npmjs.org"];
const MAX_REGISTRY_BYTES = 32 * 1048576;
const jsonCache = new Map();

export function httpsJson(
  url,
  {
    timeoutMs = 15000,
    maxBytes = MAX_REGISTRY_BYTES,
    ttlMs = 120000,
    allowedHosts = REGISTRY_HOSTS,
    plain = false,
  } = {},
) {
  const hit = jsonCache.get(url);
  if (hit && Date.now() - hit.at < ttlMs) return Promise.resolve(hit.value);
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    if (!allowedHosts.includes(u.hostname)) {
      reject(new Error("host not permitted"));
      return;
    }
    if (u.protocol !== "https:" && !plain) {
      reject(new Error("https is required"));
      return;
    }
    const remember = (value) => {
      jsonCache.set(url, { at: Date.now(), value });
      if (jsonCache.size > 200) jsonCache.delete(jsonCache.keys().next().value);
      return value;
    };
    const req = (plain && u.protocol === "http:" ? http : https).get(
      u,
      {
        headers: {
          Accept: "application/json",
          "Accept-Encoding": "gzip",
          "User-Agent": "vtl-terminal/1",
        },
        timeout: timeoutMs,
      },
      (res) => {
        if (res.statusCode === 404) {
          res.resume();
          resolve(remember(null));
          return;
        }
        if (res.statusCode !== 200) {
          res.resume();
          reject(new Error(`registry answered ${res.statusCode}`));
          return;
        }
        const stream = /gzip/i.test(res.headers["content-encoding"] || "")
          ? res.pipe(zlib.createGunzip())
          : res;
        const chunks = [];
        let n = 0;
        stream.on("data", (c) => {
          n += c.length;
          if (n > maxBytes) {
            req.destroy(new Error("registry record is too large"));
            return;
          }
          chunks.push(c);
        });
        stream.on("end", () => {
          try {
            resolve(remember(JSON.parse(Buffer.concat(chunks).toString("utf8"))));
          } catch (e) {
            reject(e);
          }
        });
        stream.on("error", reject);
      },
    );
    req.on("timeout", () => req.destroy(new Error("registry timed out")));
    req.on("error", reject);
  });
}

export const clearRegistryCache = () => jsonCache.clear();
