import fs from "node:fs";
import path from "node:path";
import { sha } from "./util.mjs";
// File-backed namespaced JSON store (atomic writes) + hash-chained audit log.
export class Store {
  constructor(dir) {
    this.dir = dir;
    fs.mkdirSync(dir, { recursive: true });
    this.cache = new Map();
    this.auditFile = path.join(dir, "_audit.jsonl");
    this.last = { seq: 0, hash: "GENESIS" };
    if (fs.existsSync(this.auditFile)) {
      const l = fs.readFileSync(this.auditFile, "utf8").trim().split("\n").filter(Boolean);
      if (l.length) this.last = JSON.parse(l.at(-1));
    }
  }
  #file(ns) {
    return path.join(this.dir, encodeURIComponent(ns) + ".json");
  }
  #load(ns) {
    if (!this.cache.has(ns)) {
      const p = this.#file(ns);
      this.cache.set(ns, fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, "utf8")) : {});
    }
    return this.cache.get(ns);
  }
  #flush(ns) {
    const p = this.#file(ns);
    fs.writeFileSync(p + ".tmp", JSON.stringify(this.cache.get(ns)));
    fs.renameSync(p + ".tmp", p);
  }
  namespaces(prefix = "") {
    const names = new Set([...this.cache.keys()]);
    for (const x of fs.readdirSync(this.dir))
      if (x.endsWith(".json")) names.add(decodeURIComponent(x.slice(0, -5)));
    return [...names].filter((n) => n.startsWith(prefix)).sort();
  }
  scope(ns) {
    const s = this;
    return {
      get: (k) => {
        const v = s.#load(ns)[k];
        return v === undefined ? undefined : structuredClone(v);
      },
      put: (k, v) => {
        s.#load(ns)[k] = structuredClone(v);
        s.#flush(ns);
        return v;
      },
      del: (k) => {
        delete s.#load(ns)[k];
        s.#flush(ns);
      },
      keys: (prefix = "") => Object.keys(s.#load(ns)).filter((k) => k.startsWith(prefix)),
    };
  }
  audit(actor, action, ref, detail = {}) {
    const e = {
      seq: this.last.seq + 1,
      ts: new Date().toISOString(),
      actor,
      action,
      ref,
      detail,
      prev: this.last.hash,
    };
    e.hash = sha(e.prev + JSON.stringify([e.seq, e.ts, e.actor, e.action, e.ref, e.detail]));
    fs.appendFileSync(this.auditFile, JSON.stringify(e) + "\n");
    this.last = e;
    try {
      this.onAudit?.(e);
    } catch {
      /* hooks must never break auditing */
    }
    return e;
  }
  verifyAudit(file = this.auditFile) {
    if (!fs.existsSync(file)) return { ok: true, entries: 0 };
    const lines = fs.readFileSync(file, "utf8").trim().split("\n").filter(Boolean);
    let prev = "GENESIS";
    for (let i = 0; i < lines.length; i++) {
      let e;
      try {
        e = JSON.parse(lines[i]);
      } catch {
        return { ok: false, entries: lines.length, brokenAt: i + 1, reason: "unparseable line" };
      }
      const h = sha(prev + JSON.stringify([e.seq, e.ts, e.actor, e.action, e.ref, e.detail]));
      if (e.prev !== prev || e.hash !== h || e.seq !== i + 1)
        return {
          ok: false,
          entries: lines.length,
          brokenAt: i + 1,
          reason: e.prev !== prev ? "chain link mismatch" : "entry content altered",
        };
      prev = e.hash;
    }
    return { ok: true, entries: lines.length, head: prev };
  }
  auditTail(n = 20) {
    if (!fs.existsSync(this.auditFile)) return [];
    return fs
      .readFileSync(this.auditFile, "utf8")
      .trim()
      .split("\n")
      .filter(Boolean)
      .slice(-n)
      .map((l) => JSON.parse(l));
  }
}
