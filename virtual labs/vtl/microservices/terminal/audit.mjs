// Append-only audit log (JSON lines), each entry carries the SHA-256 of the previous line so tampering is detectable.
// Records WHO did WHAT (session start/stop, installs, file writes, trainer shadowing, quota actions). Keystrokes are never logged.
import fs from "node:fs";
import crypto from "node:crypto";
import path from "node:path";

const GENESIS = "0".repeat(64);

export class Audit {
  constructor(file) {
    this.file = file;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    this.seq = 0;
    this.prev = GENESIS;
    this.recent = [];
    this.#recover();
  }

  #recover() {
    if (!fs.existsSync(this.file)) return;
    const lines = fs.readFileSync(this.file, "utf8").split("\n").filter(Boolean);
    if (!lines.length) return;
    try {
      const last = JSON.parse(lines[lines.length - 1]);
      this.seq = last.seq;
      this.prev = last.hash;
    } catch {
      /* corrupt tail: verify() will report it */
    }
    this.recent = lines
      .slice(-200)
      .map((l) => {
        try {
          return JSON.parse(l);
        } catch {
          return null;
        }
      })
      .filter(Boolean);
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
    if (this.recent.length > 500) this.recent.splice(0, this.recent.length - 500);
    return entry;
  }

  tail(limit = 100, filter = {}) {
    let rows = this.recent;
    if (filter.actor) rows = rows.filter((r) => r.actor === filter.actor);
    if (filter.action) rows = rows.filter((r) => r.action.startsWith(filter.action));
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
        return { ok: false, entries: lines.length, brokenAt: i + 1, reason: "unreadable line" };
      }
      if (e.prev !== prev)
        return { ok: false, entries: lines.length, brokenAt: e.seq, reason: "chain broken" };
      const h = crypto
        .createHash("sha256")
        .update(JSON.stringify({ ...e, hash: undefined }))
        .digest("hex");
      if (h !== e.hash)
        return { ok: false, entries: lines.length, brokenAt: e.seq, reason: "entry modified" };
      prev = e.hash;
    }
    return { ok: true, entries: lines.length };
  }
}
