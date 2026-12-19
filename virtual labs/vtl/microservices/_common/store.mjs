// File-backed persistence. One directory per learner; each record is its own file written atomically
// (temp file + rename) so concurrent workers never see half-written data. Large payloads are gzip-compressed.
// Quotas are enforced against real bytes on disk. The audit log is append-only with a SHA-256 hash chain.
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import crypto from "node:crypto";
import { safeStringify, safeParse } from "./codec.mjs";
import { HttpError } from "./http.mjs";

const GENESIS = "0".repeat(64);
export const validId = (s) =>
  /^[A-Za-z0-9._-]{1,64}$/.test(String(s)) && !String(s).startsWith(".");

function assertId(id, what = "id") {
  if (!validId(id)) throw new HttpError(400, `Invalid ${what}`);
  return String(id);
}

export function writeAtomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString("hex")}.tmp`;
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, file);
}

export class Collection {
  constructor(dir, { gz = false } = {}) {
    this.dir = dir;
    this.gz = gz;
    fs.mkdirSync(dir, { recursive: true });
  }

  file(id) {
    return path.join(this.dir, `${assertId(id)}.${this.gz ? "json.gz" : "json"}`);
  }
  has(id) {
    return fs.existsSync(this.file(id));
  }

  get(id) {
    const f = this.file(id);
    if (!fs.existsSync(f)) return null;
    const raw = fs.readFileSync(f);
    return safeParse((this.gz ? zlib.gunzipSync(raw) : raw).toString("utf8"));
  }

  put(id, obj) {
    const text = Buffer.from(safeStringify(obj));
    const data = this.gz ? zlib.gzipSync(text, { level: 6 }) : text;
    writeAtomic(this.file(id), data);
    return data.length;
  }

  del(id) {
    const f = this.file(id);
    if (!fs.existsSync(f)) return false;
    fs.rmSync(f);
    return true;
  }

  ids() {
    if (!fs.existsSync(this.dir)) return [];
    const ext = this.gz ? ".json.gz" : ".json";
    return fs
      .readdirSync(this.dir)
      .filter((n) => n.endsWith(ext) && !n.includes(".tmp"))
      .map((n) => n.slice(0, -ext.length));
  }

  list() {
    return this.ids().map((id) => ({ id, ...this.get(id) }));
  }

  size(id) {
    const f = this.file(id);
    return fs.existsSync(f) ? fs.statSync(f).size : 0;
  }
}

// Append-only JSONL with chained hashes; safe to write from the main thread only.
export class AuditLog {
  constructor(file) {
    this.file = file;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    this.seq = 0;
    this.prev = GENESIS;
    this.recent = [];
    if (fs.existsSync(file)) {
      const lines = fs.readFileSync(file, "utf8").split("\n").filter(Boolean);
      if (lines.length) {
        try {
          const last = JSON.parse(lines.at(-1));
          this.seq = last.seq;
          this.prev = last.hash;
        } catch {
          /* verify() reports a corrupt tail */
        }
        this.recent = lines
          .slice(-300)
          .map((l) => {
            try {
              return JSON.parse(l);
            } catch {
              return null;
            }
          })
          .filter(Boolean);
      }
    }
  }

  write(actor, action, ref = "", detail = {}) {
    const entry = {
      seq: ++this.seq,
      ts: new Date().toISOString(),
      actor,
      action,
      ref,
      detail,
      prev: this.prev,
    };
    entry.hash = crypto
      .createHash("sha256")
      .update(JSON.stringify({ ...entry, hash: undefined }))
      .digest("hex");
    this.prev = entry.hash;
    fs.appendFileSync(this.file, `${JSON.stringify(entry)}\n`);
    this.recent.push(entry);
    if (this.recent.length > 600) this.recent.splice(0, this.recent.length - 600);
    return entry;
  }

  tail(limit = 100, { actor, action } = {}) {
    let rows = this.recent;
    if (actor) rows = rows.filter((r) => r.actor === actor);
    if (action) rows = rows.filter((r) => r.action.startsWith(action));
    return rows.slice(-limit).reverse();
  }

  verify() {
    if (!fs.existsSync(this.file)) return { ok: true, entries: 0 };
    const lines = fs.readFileSync(this.file, "utf8").split("\n").filter(Boolean);
    let prev = GENESIS;
    for (let i = 0; i < lines.length; i++) {
      let e;
      try {
        e = JSON.parse(lines[i]);
      } catch {
        return { ok: false, entries: lines.length, brokenAt: i + 1, reason: "unparseable line" };
      }
      const expect = crypto
        .createHash("sha256")
        .update(JSON.stringify({ ...e, hash: undefined }))
        .digest("hex");
      if (e.prev !== prev || e.hash !== expect)
        return { ok: false, entries: lines.length, brokenAt: e.seq, reason: "hash chain mismatch" };
      prev = e.hash;
    }
    return { ok: true, entries: lines.length };
  }
}

export class LabStore {
  constructor(root) {
    this.root = root;
    fs.mkdirSync(path.join(root, "users"), { recursive: true });
    this.usageCache = new Map();
  }

  userDir(userId) {
    return path.join(this.root, "users", assertId(userId, "user id"));
  }

  coll(userId, name, opts) {
    return new Collection(path.join(this.userDir(userId), name), opts);
  }

  // Bytes used by one learner (recomputed when stale; cheap enough for quota checks).
  usage(userId, maxAgeMs = 2000) {
    const hit = this.usageCache.get(userId);
    if (hit && Date.now() - hit.at < maxAgeMs) return hit.bytes;
    let total = 0;
    const walk = (dir) => {
      if (!fs.existsSync(dir)) return;
      for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, ent.name);
        if (ent.isDirectory()) walk(p);
        else total += fs.statSync(p).size;
      }
    };
    walk(this.userDir(userId));
    this.usageCache.set(userId, { at: Date.now(), bytes: total });
    return total;
  }

  assertQuota(userId, addBytes, quotaMb) {
    const used = this.usage(userId, 0);
    if (used + addBytes > quotaMb * 1048576)
      throw new HttpError(
        413,
        `Storage quota exceeded: ${(used / 1048576).toFixed(1)} MB used of ${quotaMb} MB. Delete datasets, models or runs you no longer need.`,
        { usedBytes: used, quotaMb },
      );
  }

  invalidate(userId) {
    this.usageCache.delete(userId);
  }

  users() {
    const dir = path.join(this.root, "users");
    return fs.existsSync(dir) ? fs.readdirSync(dir).filter(validId) : [];
  }

  // Append one JSON line to a per-user log file (metric streams, prediction logs) with simple size-based rotation.
  appendLine(userId, rel, obj, { maxBytes = 5 * 1048576 } = {}) {
    const file = path.join(this.userDir(userId), rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (fs.existsSync(file) && fs.statSync(file).size > maxBytes) fs.renameSync(file, `${file}.1`);
    fs.appendFileSync(file, `${safeStringify(obj)}\n`);
  }

  readLines(userId, rel, { limit = Infinity, tail = false } = {}) {
    const file = path.join(this.userDir(userId), rel);
    const parts = [`${file}.1`, file].filter((f) => fs.existsSync(f));
    let lines = parts.flatMap((f) => fs.readFileSync(f, "utf8").split("\n").filter(Boolean));
    if (tail && lines.length > limit) lines = lines.slice(-limit);
    else if (lines.length > limit) lines = lines.slice(0, limit);
    return lines
      .map((l) => {
        try {
          return safeParse(l);
        } catch {
          return null;
        }
      })
      .filter(Boolean);
  }

  removeFile(userId, rel) {
    const f = path.join(this.userDir(userId), rel);
    if (fs.existsSync(f)) fs.rmSync(f);
  }
}
