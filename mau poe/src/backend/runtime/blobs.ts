import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { mkdirSync, existsSync, renameSync, unlinkSync, statSync, utimesSync } from "node:fs";
import { open, rename, unlink } from "node:fs/promises";
import { join } from "node:path";
import {
  openBytes,
  randomKey,
  sealBytes,
  TAG_BYTES,
  IV_BYTES,
  b64url,
  fromB64url,
} from "../core/crypto";
import { PoeError } from "../core/service";
import type { BlobMeta, BlobStore, Store } from "./types";
import type { RemoteObjects } from "./b2";

/**
 * Encrypted, content-addressed, streaming blob store (POE-SEC-012 / SEC-016 / STO-002 / OPS-005 / AUD-002).
 *
 * File layout:  'PBL1' | u32 headerLen | header JSON | frames... | trailer JSON | u32 trailerLen | 'PBLT'
 *  - every blob has its own random data key (DEK); the DEK is wrapped (AES-256-GCM) by a key-encryption key named in the header
 *  - payload is split in 64 KiB frames, each sealed with AES-GCM; the frame IV is the base IV XOR frame index, the AAD binds
 *    the frame index and a final-frame flag, so frames cannot be reordered, dropped or truncated unnoticed
 *  - memory use is bounded by one frame regardless of file size
 *  - the blob key IS the SHA-256 of the plaintext: identical content is stored once (reference-counted) and an existing
 *    blob is never overwritten (write-once), so original evidence cannot be silently replaced
 */
export interface Keyring {
  current: string;
  keys: Record<string, Uint8Array>;
}
const MAGIC = Buffer.from("PBL1");
const TRAILER_MAGIC = Buffer.from("PBLT");
const FRAME = 64 * 1024;
const COL = "blob.meta";

interface Header {
  v: 1;
  keyId: string;
  wrappedDek: string;
  ivBase: string;
  frame: number;
}
interface Trailer {
  sha256: string;
  plainSize: number;
  frames: number;
}

const REMOTE_DEL = "blob.remote-delete";
const remoteKeyOf = (key: string) => `blobs/${key.slice(0, 2)}/${key}.pbl`;

/**
 * Optional second tier (Backblaze B2). The encrypted file that is written here is the very same object that is uploaded, so the remote
 * bucket only ever holds ciphertext. The local directory then acts as a cache that is trimmed to `cacheMaxBytes`; a file is only ever
 * evicted when its remote copy was confirmed (size checked) at upload time. Reads fetch a missing file back on demand.
 */
export class EncryptedBlobStore implements BlobStore {
  private locks = new Map<string, Promise<unknown>>();
  private fetching = new Map<string, Promise<void>>();
  private active = new Map<string, number>();
  readonly counters = {
    uploaded: 0,
    uploadedBytes: 0,
    fetched: 0,
    fetchedBytes: 0,
    evicted: 0,
    remoteDeleted: 0,
    uploadFailures: 0,
  };
  constructor(
    private dir: string,
    private ring: Keyring,
    private store: Store,
    private now: () => Date,
    private remote?: RemoteObjects,
    private cacheMaxBytes = 2 * 1024 ** 3,
  ) {
    mkdirSync(dir, { recursive: true });
  }

  get remoteKind(): string | null {
    return this.remote?.kind ?? null;
  }
  /** Serialises work on one blob key (an upload and a remote delete of the same content must never interleave). */
  private async withKey<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.locks.get(key) ?? Promise.resolve();
    let release!: () => void;
    const mine = new Promise<void>((r) => {
      release = r;
    });
    const chain = prev.then(() => mine);
    this.locks.set(key, chain);
    await prev.catch(() => undefined);
    try {
      return await fn();
    } finally {
      release();
      if (this.locks.get(key) === chain) this.locks.delete(key);
    }
  }

  private pathFor(key: string) {
    return join(this.dir, key.slice(0, 2), key.slice(2, 4), `${key}.pbl`);
  }
  private validKey(key: string) {
    if (!/^[a-f0-9]{64}$/.test(key))
      throw new PoeError("VALIDATION", "blob key must be a sha-256 hex digest", 422);
  }
  private frameIv(base: Buffer, i: number): Buffer {
    const iv = Buffer.from(base);
    iv.writeUInt32BE((iv.readUInt32BE(IV_BYTES - 4) ^ i) >>> 0, IV_BYTES - 4);
    return iv;
  }
  private aad(base: Buffer, i: number, final: boolean): Buffer {
    const b = Buffer.alloc(IV_BYTES + 5);
    base.copy(b, 0);
    b.writeUInt32BE(i, IV_BYTES);
    b[IV_BYTES + 4] = final ? 1 : 0;
    return b;
  }

  async put(
    source: Uint8Array | AsyncIterable<Uint8Array>,
    opts: { expectSha256?: string; localOnly?: boolean } = {},
  ): Promise<BlobMeta> {
    const keyId = this.ring.current;
    const kek = this.ring.keys[keyId];
    if (!kek) throw new PoeError("KEY_MISSING", `encryption key ${keyId} is not loaded`, 500);
    const dek = randomKey();
    const ivBase = randomBytes(IV_BYTES);
    const header: Header = {
      v: 1,
      keyId,
      wrappedDek: b64url(sealBytes(kek, dek, Buffer.from("dek"))),
      ivBase: ivBase.toString("hex"),
      frame: FRAME,
    };
    const headerBuf = Buffer.from(JSON.stringify(header));
    const tmp = join(this.dir, `.tmp-${randomBytes(8).toString("hex")}`);
    const fh = await open(tmp, "w");
    const sha = createHash("sha256");
    let plainSize = 0;
    let frames = 0;
    try {
      const pre = Buffer.alloc(8);
      MAGIC.copy(pre, 0);
      pre.writeUInt32BE(headerBuf.length, 4);
      await fh.write(pre);
      await fh.write(headerBuf);
      const sealFrame = async (plain: Buffer, final: boolean) => {
        const c = createCipheriv("aes-256-gcm", dek, this.frameIv(ivBase, frames));
        c.setAAD(this.aad(ivBase, frames, final));
        const ct = Buffer.concat([c.update(plain), c.final()]);
        const len = Buffer.alloc(4);
        len.writeUInt32BE(ct.length, 0);
        await fh.write(len);
        await fh.write(ct);
        await fh.write(c.getAuthTag());
        frames++;
      };
      let pending = Buffer.alloc(0);
      let held: Buffer | null = null;
      const feed = async (chunk: Uint8Array) => {
        sha.update(chunk);
        plainSize += chunk.length;
        pending = pending.length ? Buffer.concat([pending, chunk]) : Buffer.from(chunk);
        while (pending.length > FRAME) {
          if (held) await sealFrame(held, false);
          held = pending.subarray(0, FRAME);
          pending = pending.subarray(FRAME);
          held = Buffer.from(held);
          pending = Buffer.from(pending);
        }
      };
      if (source instanceof Uint8Array) await feed(source);
      else for await (const c of source) await feed(c);
      if (held) await sealFrame(held, false);
      await sealFrame(pending, true); // the last (possibly empty) frame is flagged final
      const digest = sha.digest("hex");
      if (opts.expectSha256 && opts.expectSha256.toLowerCase() !== digest)
        throw new PoeError(
          "HASH_MISMATCH",
          "content hash does not match the hash the client declared",
          422,
          { declared: opts.expectSha256, actual: digest },
        );
      const trailer = Buffer.from(
        JSON.stringify({ sha256: digest, plainSize, frames } satisfies Trailer),
      );
      const tl = Buffer.alloc(4);
      tl.writeUInt32BE(trailer.length, 0);
      await fh.write(trailer);
      await fh.write(tl);
      await fh.write(TRAILER_MAGIC);
      await fh.sync();
      await fh.close();

      const target = this.pathFor(digest);
      mkdirSync(join(this.dir, digest.slice(0, 2), digest.slice(2, 4)), { recursive: true });
      return await this.withKey(digest, async () => {
        const pre = this.store.get<BlobMeta>(COL, digest);
        const haveLocal = !!pre && existsSync(target);
        const wantRemote = !!this.remote && !opts.localOnly;
        let remoteOk = !!pre?.remote;
        if (wantRemote && !remoteOk) {
          // upload first: the record below is only written once Backblaze confirmed the bytes
          try {
            await this.remote!.putFile(remoteKeyOf(digest), haveLocal ? target : tmp);
            remoteOk = true;
            this.counters.uploaded++;
            this.counters.uploadedBytes += plainSize;
          } catch (e) {
            this.counters.uploadFailures++;
            throw new PoeError(
              "REMOTE_STORE_FAILED",
              `the file could not be stored in remote storage, so it was not accepted: ${String((e as Error).message).slice(0, 220)}`,
              503,
            );
          }
        }
        return this.store.transaction((tx) => {
          tx.delete(REMOTE_DEL, digest); // content that comes back cancels a pending remote delete
          const existing = tx.get<BlobMeta>(COL, digest);
          if (existing && existsSync(target)) {
            try {
              unlinkSync(tmp);
            } catch {
              /* ignore */
            }
            const m = {
              ...existing,
              refs: existing.refs + 1,
              remote: existing.remote || remoteOk || undefined,
            };
            tx.put(COL, digest, m);
            return m;
          } // dedupe: never overwrite an existing original
          renameSync(tmp, target);
          const meta: BlobMeta = {
            key: digest,
            sha256: digest,
            sizeBytes: plainSize,
            createdAt: this.now().toISOString(),
            keyId,
            refs: 1,
            ...(remoteOk ? { remote: true } : {}),
          };
          tx.put(COL, digest, meta);
          return meta;
        });
      });
    } catch (e) {
      try {
        await fh.close();
      } catch {
        /* closed */
      }
      try {
        await unlink(tmp);
      } catch {
        /* gone */
      }
      throw e;
    }
  }

  head(key: string): BlobMeta | null {
    this.validKey(key);
    return this.store.get<BlobMeta>(COL, key);
  }
  list(): BlobMeta[] {
    return this.store.list<BlobMeta>(COL).map((v) => v.doc);
  }

  private async openHeader(
    fh: Awaited<ReturnType<typeof open>>,
  ): Promise<{ header: Header; dek: Uint8Array; dataStart: number; size: number }> {
    const st = await fh.stat();
    const pre = Buffer.alloc(8);
    await fh.read(pre, 0, 8, 0);
    if (!pre.subarray(0, 4).equals(MAGIC))
      throw new PoeError("BLOB_CORRUPT", "not a PoE blob (bad magic)", 500);
    const hl = pre.readUInt32BE(4);
    if (hl > 4096) throw new PoeError("BLOB_CORRUPT", "implausible header length", 500);
    const hb = Buffer.alloc(hl);
    await fh.read(hb, 0, hl, 8);
    const header = JSON.parse(hb.toString()) as Header;
    const kek = this.ring.keys[header.keyId];
    if (!kek)
      throw new PoeError("KEY_MISSING", `encryption key ${header.keyId} is not available`, 500);
    return {
      header,
      dek: openBytes(kek, fromB64url(header.wrappedDek), Buffer.from("dek")),
      dataStart: 8 + hl,
      size: st.size,
    };
  }

  async *read(key: string): AsyncIterable<Uint8Array> {
    this.validKey(key);
    if (!this.store.get(COL, key)) throw new PoeError("NOT_FOUND", "blob not found", 404);
    await this.ensureLocal(key);
    this.active.set(key, (this.active.get(key) ?? 0) + 1);
    const fh = await open(this.pathFor(key), "r");
    try {
      const { header, dek, dataStart, size } = await this.openHeader(fh);
      const ivBase = Buffer.from(header.ivBase, "hex");
      // trailer
      const tail = Buffer.alloc(8);
      await fh.read(tail, 0, 8, size - 8);
      if (!tail.subarray(4).equals(TRAILER_MAGIC))
        throw new PoeError("BLOB_CORRUPT", "blob is truncated (no trailer)", 500);
      const tlen = tail.readUInt32BE(0);
      const tb = Buffer.alloc(tlen);
      await fh.read(tb, 0, tlen, size - 8 - tlen);
      const trailer = JSON.parse(tb.toString()) as Trailer;
      const dataEnd = size - 8 - tlen;
      let pos = dataStart;
      let i = 0;
      const sha = createHash("sha256");
      let total = 0;
      while (pos < dataEnd) {
        const lb = Buffer.alloc(4);
        await fh.read(lb, 0, 4, pos);
        const clen = lb.readUInt32BE(0);
        if (clen > FRAME + 16 || pos + 4 + clen + TAG_BYTES > dataEnd)
          throw new PoeError("BLOB_CORRUPT", "frame length out of range", 500);
        const body = Buffer.alloc(clen + TAG_BYTES);
        await fh.read(body, 0, body.length, pos + 4);
        pos += 4 + body.length;
        const final = pos >= dataEnd;
        const d = createDecipheriv("aes-256-gcm", dek, this.frameIv(ivBase, i));
        d.setAAD(this.aad(ivBase, i, final));
        d.setAuthTag(body.subarray(clen));
        let plain: Buffer;
        try {
          plain = Buffer.concat([d.update(body.subarray(0, clen)), d.final()]);
        } catch {
          throw new PoeError(
            "BLOB_CORRUPT",
            `frame ${i} failed authentication (tampered, reordered or truncated)`,
            500,
          );
        }
        sha.update(plain);
        total += plain.length;
        i++;
        yield new Uint8Array(plain);
      }
      if (
        i !== trailer.frames ||
        total !== trailer.plainSize ||
        sha.digest("hex") !== trailer.sha256 ||
        trailer.sha256 !== key
      )
        throw new PoeError("BLOB_CORRUPT", "content does not match its recorded hash", 500);
    } finally {
      await fh.close();
      const n = (this.active.get(key) ?? 1) - 1;
      if (n <= 0) this.active.delete(key);
      else this.active.set(key, n);
    }
  }

  /** Makes sure the encrypted file is on local disk, fetching it from the remote bucket when it was evicted (or lost with the disk). */
  private async ensureLocal(key: string): Promise<void> {
    const f = this.pathFor(key);
    if (existsSync(f)) {
      try {
        const t = new Date();
        utimesSync(f, t, t);
      } catch {
        /* cache recency is best effort */
      }
      return;
    }
    const meta = this.store.get<BlobMeta>(COL, key);
    if (!meta?.remote || !this.remote)
      throw new PoeError(
        "BLOB_MISSING",
        "the stored file is missing from disk and has no remote copy",
        500,
      );
    let p = this.fetching.get(key);
    if (!p) {
      p = (async () => {
        mkdirSync(join(this.dir, key.slice(0, 2), key.slice(2, 4)), { recursive: true });
        try {
          const r = await this.remote!.getToFile(remoteKeyOf(key), f);
          this.counters.fetched++;
          this.counters.fetchedBytes += r.size;
        } catch (e) {
          throw new PoeError(
            "REMOTE_FETCH_FAILED",
            `the file could not be fetched from remote storage: ${String((e as Error).message).slice(0, 200)}`,
            503,
          );
        }
      })().finally(() => this.fetching.delete(key));
      this.fetching.set(key, p);
    }
    await p;
  }

  async readAll(key: string, maxBytes = 32 * 1024 * 1024): Promise<Uint8Array> {
    const meta = this.head(key);
    if (!meta) throw new PoeError("NOT_FOUND", "blob not found", 404);
    if (meta.sizeBytes > maxBytes)
      throw new PoeError(
        "TOO_LARGE",
        `blob is ${meta.sizeBytes} bytes; stream it with read() instead of loading it whole`,
        413,
      );
    const parts: Uint8Array[] = [];
    for await (const c of this.read(key)) parts.push(c);
    return new Uint8Array(Buffer.concat(parts));
  }

  async verify(key: string): Promise<{ ok: boolean; reason?: string }> {
    const meta = this.head(key);
    if (!meta) return { ok: false, reason: "no metadata for this blob" };
    const f = this.pathFor(key);
    if (meta.remote && this.remote) {
      try {
        const h = await this.remote.head(remoteKeyOf(key));
        if (!h) return { ok: false, reason: "the remote copy is missing from the bucket" };
        if (existsSync(f) && h.size !== statSync(f).size)
          return {
            ok: false,
            reason: `the remote copy has ${h.size} bytes but the local copy has ${statSync(f).size}`,
          };
      } catch (e: any) {
        return {
          ok: false,
          reason: `remote storage could not be checked: ${String(e?.message ?? e).slice(0, 160)}`,
        };
      }
      if (!existsSync(f)) {
        try {
          await this.ensureLocal(key);
        } catch (e: any) {
          return { ok: false, reason: String(e?.message ?? e) };
        }
      }
    }
    if (!existsSync(f)) return { ok: false, reason: "blob file is missing" };
    try {
      for await (const _ of this.read(key)) void _;
      return { ok: true };
    } catch (e: any) {
      return { ok: false, reason: String(e?.message ?? e) };
    }
  }

  release(key: string): { removed: boolean; refs: number } {
    return this.store.transaction((tx) => {
      const m = tx.get<BlobMeta & { hold?: boolean }>(COL, key);
      if (!m) return { removed: false, refs: 0 };
      if (m.hold)
        throw new PoeError("LEGAL_HOLD", "blob is under legal hold and cannot be released", 409);
      if (m.refs > 1) {
        tx.put(COL, key, { ...m, refs: m.refs - 1 });
        return { removed: false, refs: m.refs - 1 };
      }
      tx.delete(COL, key);
      if (m.remote && this.remote) tx.put(REMOTE_DEL, key, { key, at: this.now().toISOString() });
      try {
        unlinkSync(this.pathFor(key));
      } catch {
        /* already gone */
      }
      return { removed: true, refs: 0 };
    });
  }

  /** Re-wraps every blob's data key under `newKeyId` without touching the encrypted payload (key rotation). */
  async rewrapKeys(newKeyId: string): Promise<{ rewrapped: number }> {
    const newKek = this.ring.keys[newKeyId];
    if (!newKek) throw new PoeError("KEY_MISSING", `key ${newKeyId} is not loaded`, 500);
    let n = 0;
    for (const meta of this.list()) {
      if (meta.keyId === newKeyId) continue;
      await this.ensureLocal(meta.key);
      const src = await open(this.pathFor(meta.key), "r");
      const tmp = join(this.dir, `.rewrap-${randomBytes(6).toString("hex")}`);
      const dst = await open(tmp, "w");
      try {
        const { header, dek, dataStart, size } = await this.openHeader(src);
        const nh: Header = {
          ...header,
          keyId: newKeyId,
          wrappedDek: b64url(sealBytes(newKek, dek, Buffer.from("dek"))),
        };
        const hb = Buffer.from(JSON.stringify(nh));
        const pre = Buffer.alloc(8);
        MAGIC.copy(pre, 0);
        pre.writeUInt32BE(hb.length, 4);
        await dst.write(pre);
        await dst.write(hb);
        const buf = Buffer.alloc(256 * 1024);
        let pos = dataStart;
        while (pos < size) {
          const { bytesRead } = await src.read(buf, 0, Math.min(buf.length, size - pos), pos);
          await dst.write(buf, 0, bytesRead);
          pos += bytesRead;
        }
        await dst.sync();
        await dst.close();
        await src.close();
        if (meta.remote && this.remote)
          await this.withKey(meta.key, () => this.remote!.putFile(remoteKeyOf(meta.key), tmp)); // remote first: if this fails nothing local has changed
        await rename(tmp, this.pathFor(meta.key));
        this.store.put(COL, meta.key, { ...meta, keyId: newKeyId });
        n++;
      } catch (e) {
        try {
          await dst.close();
        } catch {
          /* */
        }
        try {
          await src.close();
        } catch {
          /* */
        }
        try {
          await unlink(tmp);
        } catch {
          /* */
        }
        throw e;
      }
    }
    return { rewrapped: n };
  }

  /** Deletes remote copies of blobs that were released. Safe to call often; a failure leaves the entry queued for the next pass. */
  async drainRemoteDeletes(
    max = 200,
  ): Promise<{ deleted: number; failed: number; pending: number }> {
    if (!this.remote) return { deleted: 0, failed: 0, pending: 0 };
    const todo = this.store.list<{ key: string }>(REMOTE_DEL).slice(0, max);
    let deleted = 0;
    let failed = 0;
    for (const t of todo) {
      await this.withKey(t.id, async () => {
        if (!this.store.get(REMOTE_DEL, t.id) || this.store.get(COL, t.id)) return; // cancelled, or the content came back
        try {
          await this.remote!.delete(remoteKeyOf(t.id));
          this.store.delete(REMOTE_DEL, t.id);
          deleted++;
          this.counters.remoteDeleted++;
        } catch {
          failed++;
        }
      });
    }
    return { deleted, failed, pending: this.store.list(REMOTE_DEL).length };
  }

  /** Trims the local cache to `cacheMaxBytes`, oldest-read first, never touching a file that has no confirmed remote copy or is being read. */
  trimCache(maxBytes = this.cacheMaxBytes): {
    evicted: number;
    freedBytes: number;
    cacheBytes: number;
  } {
    if (!this.remote) return { evicted: 0, freedBytes: 0, cacheBytes: 0 };
    const rows: Array<{ key: string; size: number; at: number; evictable: boolean }> = [];
    for (const m of this.list()) {
      try {
        const st = statSync(this.pathFor(m.key));
        rows.push({
          key: m.key,
          size: st.size,
          at: st.mtimeMs,
          evictable:
            !!m.remote && !this.active.has(m.key) && !(m as BlobMeta & { hold?: boolean }).hold,
        });
      } catch {
        /* not cached */
      }
    }
    let total = rows.reduce((n, r) => n + r.size, 0);
    let evicted = 0;
    let freed = 0;
    for (const r of rows.filter((x) => x.evictable).sort((a, b) => a.at - b.at)) {
      if (total <= maxBytes) break;
      try {
        unlinkSync(this.pathFor(r.key));
        total -= r.size;
        freed += r.size;
        evicted++;
        this.counters.evicted++;
      } catch {
        /* already gone */
      }
    }
    return { evicted, freedBytes: freed, cacheBytes: total };
  }

  storageInfo() {
    const all = this.list();
    const remote = all.filter((m) => m.remote);
    return {
      tier: this.remote ? this.remote.kind : "local-disk",
      blobs: all.length,
      remoteBlobs: remote.length,
      localOnlyBlobs: all.length - remote.length,
      bytes: all.reduce((n, m) => n + m.sizeBytes, 0),
      pendingRemoteDeletes: this.store.list(REMOTE_DEL).length,
      ...this.counters,
    };
  }

  /** Uploads every blob that should be remote but is not (for example after switching an existing installation to B2). */
  async migrateToRemote(
    limit = 100,
  ): Promise<{ uploaded: number; failed: number; remaining: number }> {
    if (!this.remote) return { uploaded: 0, failed: 0, remaining: 0 };
    const todo = this.list().filter((m) => !m.remote && existsSync(this.pathFor(m.key)));
    let uploaded = 0;
    let failed = 0;
    for (const m of todo.slice(0, limit)) {
      await this.withKey(m.key, async () => {
        const cur = this.store.get<BlobMeta>(COL, m.key);
        if (!cur || cur.remote) return;
        try {
          await this.remote!.putFile(remoteKeyOf(m.key), this.pathFor(m.key));
          this.store.put(COL, m.key, { ...cur, remote: true });
          uploaded++;
          this.counters.uploaded++;
          this.counters.uploadedBytes += m.sizeBytes;
        } catch {
          failed++;
          this.counters.uploadFailures++;
        }
      });
    }
    return { uploaded, failed, remaining: Math.max(0, todo.length - uploaded) };
  }
}
