import {
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  utimesSync,
  writeFileSync,
  writeSync,
  ftruncateSync,
} from "node:fs";
import { randomBytes } from "node:crypto";
import { hostname } from "node:os";
import { join } from "node:path";
import { crc32 } from "../core/zip";
import { PoeError, conflict } from "../core/service";
import type { Store, Versioned } from "./types";

type Op =
  | { op: "put"; col: string; id: string; v: number; doc: unknown }
  | { op: "del"; col: string; id: string }
  | { op: "seq"; name: string; value: number };
interface Entry {
  v: number;
  d: string;
} // documents are held as JSON text: cheap defensive copies and byte-exact journal replay

const clone = <T>(s: string): T => JSON.parse(s) as T;

/** In-memory store with optimistic concurrency and atomic transactions. Subclasses add durability through `persist`. */
export class MemoryStore implements Store {
  protected cols = new Map<string, Map<string, Entry>>();
  protected seqs = new Map<string, number>();
  protected persist: (ops: Op[]) => void = () => undefined;

  get<T = any>(col: string, id: string): T | null {
    const e = this.cols.get(col)?.get(id);
    return e ? clone<T>(e.d) : null;
  }
  version(col: string, id: string): number {
    return this.cols.get(col)?.get(id)?.v ?? 0;
  }

  put<T = any>(col: string, id: string, doc: T, opts?: { ifVersion?: number }): number {
    const ops = this.stage([{ kind: "put", col, id, doc, ifVersion: opts?.ifVersion }]);
    this.persist(ops);
    this.apply(ops);
    return this.version(col, id);
  }
  delete(col: string, id: string, opts?: { ifVersion?: number }): boolean {
    if (!this.cols.get(col)?.has(id)) return false;
    const ops = this.stage([{ kind: "del", col, id, ifVersion: opts?.ifVersion }]);
    this.persist(ops);
    this.apply(ops);
    return true;
  }
  list<T = any>(col: string, pred?: (doc: T, id: string) => boolean): Array<Versioned<T>> {
    const out: Array<Versioned<T>> = [];
    for (const [id, e] of this.cols.get(col) ?? []) {
      const doc = clone<T>(e.d);
      if (!pred || pred(doc, id)) out.push({ id, version: e.v, doc });
    }
    return out;
  }
  count(col: string): number {
    return this.cols.get(col)?.size ?? 0;
  }
  collections(): string[] {
    return [...this.cols.keys()].filter((c) => (this.cols.get(c)?.size ?? 0) > 0).sort();
  }
  nextSeq(name: string): number {
    const value = (this.seqs.get(name) ?? 0) + 1;
    const ops: Op[] = [{ op: "seq", name, value }];
    this.persist(ops);
    this.apply(ops);
    return value;
  }
  counters(): Record<string, number> {
    return Object.fromEntries(this.seqs);
  }
  raiseSeq(name: string, value: number): void {
    if ((this.seqs.get(name) ?? 0) >= value) return;
    const ops: Op[] = [{ op: "seq", name, value }];
    this.persist(ops);
    this.apply(ops);
  }
  export() {
    const o: Record<string, Record<string, { version: number; doc: any }>> = {};
    for (const [c, m] of this.cols) {
      o[c] = {};
      for (const [id, e] of m) o[c][id] = { version: e.v, doc: JSON.parse(e.d) };
    }
    return o;
  }

  transaction<R>(fn: (tx: Store) => R): R {
    const pending: Array<{
      kind: "put" | "del";
      col: string;
      id: string;
      doc?: unknown;
      ifVersion?: number;
    }> = [];
    const overlay = new Map<string, { deleted: boolean; d?: string; v: number }>();
    const key = (c: string, i: string) => `${c}\u0000${i}`;
    const base = this;
    const tx: Store = {
      get: (c, i) => {
        const o = overlay.get(key(c, i));
        if (o) return o.deleted ? null : clone(o.d!);
        return base.get(c, i);
      },
      version: (c, i) => {
        const o = overlay.get(key(c, i));
        return o ? (o.deleted ? 0 : o.v) : base.version(c, i);
      },
      put: (c, i, doc, opts) => {
        const cur = tx.version(c, i);
        if (opts?.ifVersion !== undefined && opts.ifVersion !== cur)
          throw conflict(`version conflict on ${c}/${i}: expected ${opts.ifVersion}, found ${cur}`);
        overlay.set(key(c, i), { deleted: false, d: JSON.stringify(doc), v: cur + 1 });
        pending.push({ kind: "put", col: c, id: i, doc });
        return cur + 1;
      },
      delete: (c, i, opts) => {
        const cur = tx.version(c, i);
        if (!cur) return false;
        if (opts?.ifVersion !== undefined && opts.ifVersion !== cur)
          throw conflict(`version conflict on ${c}/${i}`);
        overlay.set(key(c, i), { deleted: true, v: 0 });
        pending.push({ kind: "del", col: c, id: i });
        return true;
      },
      list: (c, pred) => {
        const seen = new Map<string, Versioned<any>>();
        for (const v of base.list(c)) seen.set(v.id, v);
        for (const [k, o] of overlay) {
          const [oc, oi] = k.split("\u0000");
          if (oc !== c) continue;
          if (o.deleted) seen.delete(oi);
          else seen.set(oi, { id: oi, version: o.v, doc: clone(o.d!) });
        }
        return [...seen.values()].filter((v) => !pred || pred(v.doc, v.id));
      },
      count: (c) => tx.list(c).length,
      collections: () => base.collections(),
      transaction: (inner) => inner(tx),
      nextSeq: (n) => base.nextSeq(n),
      counters: () => base.counters(),
      raiseSeq: (n, v) => base.raiseSeq(n, v),
      export: () => base.export(),
    };
    const result = fn(tx);
    // Commit: re-validate versions against the live store, then journal as ONE record and apply.
    const ops = this.stage(
      pending.map((p) => ({ ...p, ifVersion: undefined })),
      true,
    );
    this.persist(ops);
    this.apply(ops);
    return result;
  }

  /** Turns requests into journal ops, checking optimistic-concurrency rules. */
  private stage(
    reqs: Array<{
      kind: "put" | "del";
      col: string;
      id: string;
      doc?: unknown;
      ifVersion?: number;
    }>,
    _fromTx = false,
  ): Op[] {
    const next = new Map<string, number>();
    const ops: Op[] = [];
    for (const r of reqs) {
      const k = `${r.col}\u0000${r.id}`;
      const cur = next.get(k) ?? this.version(r.col, r.id);
      if (r.ifVersion !== undefined && r.ifVersion !== cur)
        throw conflict(
          `version conflict on ${r.col}/${r.id}: expected ${r.ifVersion}, found ${cur}`,
        );
      if (r.kind === "put") {
        if (r.doc === undefined)
          throw new PoeError("VALIDATION", "undefined cannot be stored", 422);
        next.set(k, cur + 1);
        ops.push({ op: "put", col: r.col, id: r.id, v: cur + 1, doc: r.doc });
      } else {
        next.set(k, 0);
        ops.push({ op: "del", col: r.col, id: r.id });
      }
    }
    return ops;
  }
  protected apply(ops: Op[]): void {
    for (const o of ops) {
      if (o.op === "put") {
        let m = this.cols.get(o.col);
        if (!m) this.cols.set(o.col, (m = new Map()));
        m.set(o.id, { v: o.v, d: JSON.stringify(o.doc) });
      } else if (o.op === "del") this.cols.get(o.col)?.delete(o.id);
      else this.seqs.set(o.name, o.value);
    }
  }
}

export interface JournalOptions {
  dir: string;
  fsync?: boolean;
  compactEveryOps?: number;
}
export interface RecoveryReport {
  snapshotLoaded: boolean;
  recordsReplayed: number;
  tornTailBytesDropped: number;
  corruptAt: number | null;
}

/**
 * Durable store: every committed change is appended to journal.log as `crc32hex<TAB>json` BEFORE it is applied in memory.
 * A torn final line (crash mid-write) is detected by its CRC and dropped on recovery; a corrupt line in the middle is a hard error.
 * `compact()` writes snapshot.json atomically (temp + rename) and starts a fresh journal. A lock file prevents two writers.
 */
export class JournalStore extends MemoryStore {
  readonly recovery: RecoveryReport = {
    snapshotLoaded: false,
    recordsReplayed: 0,
    tornTailBytesDropped: 0,
    corruptAt: null,
  };
  private fd = -1;
  private lockPath: string;
  private logPath: string;
  private snapPath: string;
  private opsSinceCompact = 0;

  constructor(private opts: JournalOptions) {
    super();
    mkdirSync(opts.dir, { recursive: true });
    this.lockPath = join(opts.dir, "LOCK");
    this.logPath = join(opts.dir, "journal.log");
    this.snapPath = join(opts.dir, "snapshot.json");
    this.acquireLock();
    this.recover();
    this.fd = openSync(this.logPath, "a");
    this.persist = (ops) => this.append(ops);
  }

  private heartbeat: ReturnType<typeof setInterval> | null = null;
  private lockId = randomBytes(8).toString("hex");
  /** A lock whose heartbeat is older than this is considered abandoned when its owner cannot be checked directly (another host or container). */
  static readonly LOCK_STALE_MS = 30_000;

  /**
   * Single-writer lock. The file holds {pid, host, id}; a heartbeat touches it every few seconds. Another process is refused when
   *  - it runs on this host and its pid is alive, or
   *  - it runs elsewhere (a second container on the same volume looks like pid 1 on a different host name) and the heartbeat is fresh.
   * A pid check alone is not enough: two containers sharing a volume can both be pid 1, and a pid can be reused after a crash.
   */
  private acquireLock(): void {
    const mine = JSON.stringify({
      pid: process.pid,
      host: hostname(),
      id: this.lockId,
      since: new Date().toISOString(),
    });
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const fd = openSync(this.lockPath, "wx");
        writeSync(fd, mine);
        closeSync(fd);
        this.startHeartbeat();
        return;
      } catch (e: any) {
        if (e.code !== "EEXIST") throw e;
        let info: { pid?: number; host?: string; id?: string } = {};
        let ageMs = Infinity;
        try {
          const raw = readFileSync(this.lockPath, "utf8").trim();
          info = raw.startsWith("{") ? JSON.parse(raw) : { pid: Number(raw) };
          ageMs = Date.now() - statSync(this.lockPath).mtimeMs;
        } catch {
          /* unreadable: treat as stale below */
        }
        const sameHost = !info.host || info.host === hostname();
        let alive = false;
        if (info.pid && sameHost) {
          try {
            process.kill(info.pid, 0);
            alive = true;
          } catch {
            alive = false;
          }
        }
        const fresh = ageMs < JournalStore.LOCK_STALE_MS;
        if (info.pid === process.pid && sameHost) {
          if (info.id === undefined || info.id === this.lockId || !fresh) {
            try {
              unlinkSync(this.lockPath);
            } catch {
              /* raced */
            }
            continue;
          }
        }
        if ((sameHost && alive && info.pid !== process.pid) || (!sameHost && fresh))
          throw new PoeError(
            "STORE_LOCKED",
            `this data directory is already in use by another server (${info.host ?? "this host"}, process ${info.pid ?? "?"}); run only one server per data volume`,
            503,
          );
        try {
          unlinkSync(this.lockPath);
        } catch {
          /* raced with another starter; the next attempt decides */
        } // stale: the owner is gone
      }
    }
    throw new PoeError("STORE_LOCKED", "could not acquire data directory lock", 503);
  }

  private startHeartbeat(): void {
    this.heartbeat = setInterval(() => {
      try {
        const t = new Date();
        utimesSync(this.lockPath, t, t);
      } catch {
        /* lock removed underneath us: the next write will notice */
      }
    }, 5000);
    this.heartbeat.unref();
  }

  private recover(): void {
    if (existsSync(this.snapPath)) {
      const snap = JSON.parse(readFileSync(this.snapPath, "utf8")) as {
        cols: Record<string, Record<string, { v: number; doc: unknown }>>;
        seqs: Record<string, number>;
      };
      for (const [c, m] of Object.entries(snap.cols))
        for (const [id, e] of Object.entries(m))
          this.apply([{ op: "put", col: c, id, v: e.v, doc: e.doc }]);
      for (const [n, v] of Object.entries(snap.seqs)) this.seqs.set(n, v);
      this.recovery.snapshotLoaded = true;
    }
    if (!existsSync(this.logPath)) return;
    const raw = readFileSync(this.logPath, "utf8");
    let offset = 0;
    let good = 0;
    while (offset < raw.length) {
      const nl = raw.indexOf("\n", offset);
      const lineEnd = nl === -1 ? raw.length : nl;
      const line = raw.slice(offset, lineEnd);
      const tab = line.indexOf("\t");
      const valid = nl !== -1 && tab === 8 && crcHex(line.slice(9)) === line.slice(0, 8);
      if (!valid) {
        const isTail = nl === -1 || raw.indexOf("\n", nl + 1) === -1;
        if (!isTail) {
          this.recovery.corruptAt = offset;
          throw new PoeError(
            "JOURNAL_CORRUPT",
            `journal corrupt at byte ${offset}; refusing to start (restore from backup)`,
            500,
          );
        }
        this.recovery.tornTailBytesDropped = Buffer.byteLength(raw.slice(offset));
        break;
      }
      this.apply(JSON.parse(line.slice(9)) as Op[]);
      this.recovery.recordsReplayed++;
      good = nl + 1;
      offset = nl + 1;
    }
    if (this.recovery.tornTailBytesDropped) {
      const fd = openSync(this.logPath, "r+");
      ftruncateSync(fd, Buffer.byteLength(raw.slice(0, good)));
      closeSync(fd);
    }
  }

  private append(ops: Op[]): void {
    const body = JSON.stringify(ops);
    writeSync(this.fd, `${crcHex(body)}\t${body}\n`);
    if (this.opts.fsync !== false) fsyncSync(this.fd);
    if (this.opts.compactEveryOps && ++this.opsSinceCompact >= this.opts.compactEveryOps)
      queueMicrotask(() => {
        try {
          this.compact();
        } catch {
          /* next append retries */
        }
      });
  }

  compact(): { snapshotBytes: number } {
    const cols: Record<string, Record<string, { v: number; doc: unknown }>> = {};
    for (const [c, m] of this.cols) {
      cols[c] = {};
      for (const [id, e] of m) cols[c][id] = { v: e.v, doc: JSON.parse(e.d) };
    }
    const body = JSON.stringify({ cols, seqs: Object.fromEntries(this.seqs) });
    const tmp = this.snapPath + ".tmp";
    const fd = openSync(tmp, "w");
    writeSync(fd, body);
    fsyncSync(fd);
    closeSync(fd);
    renameSync(tmp, this.snapPath);
    closeSync(this.fd);
    writeFileSync(this.logPath, "");
    this.fd = openSync(this.logPath, "a");
    this.opsSinceCompact = 0;
    return { snapshotBytes: Buffer.byteLength(body) };
  }

  close(): void {
    if (this.heartbeat) {
      clearInterval(this.heartbeat);
      this.heartbeat = null;
    }
    if (this.fd >= 0) {
      closeSync(this.fd);
      this.fd = -1;
    }
    try {
      unlinkSync(this.lockPath);
    } catch {
      /* already gone */
    }
  }
}

function crcHex(s: string): string {
  return crc32(new Uint8Array(Buffer.from(s, "utf8")))
    .toString(16)
    .padStart(8, "0");
}
