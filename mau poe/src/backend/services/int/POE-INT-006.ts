import { createHash } from "node:crypto";
import { openBytes, sealBytes } from "../../core/crypto";
import { defineService, ensure, needRt, notFound, PoeError } from "../../core/service";
import { callIntegrationRaw } from "../../runtime/integration";
const FRAME = 1024 * 1024;
interface MirrorState {
  key: string;
  remotePath: string;
  sealedSha256: string;
  sealedBytes: number;
  mirroredAt: string;
  verifiedAt?: string;
}
type In =
  | { op: "mirror"; max?: number; maxBytes?: number }
  | { op: "verify"; key: string }
  | { op: "restore"; key: string }
  | { op: "status" };
/**
 * External file-storage integration used as an off-site replica of evidence blobs. Content never leaves in the clear: each blob is streamed out of the local store and re-sealed in 1 MiB frames with a key derived for
 * "external-mirror" (AES-256-GCM, authenticated with the blob hash and frame index), so the external service sees only ciphertext. `verify` downloads and checks the sealed hash; `restore` downloads, opens every frame, rebuilds the
 * blob, and refuses unless the SHA-256 equals the key it was stored under. Complete code; exercised only against a mock object store.
 */
export default defineService<In, any>(
  {
    code: "POE-INT-006",
    name: "Integrate with the existing file-storage service",
    roles: ["system_admin", "institution_admin"],
  },
  async (i, ctx) => {
    const rt = needRt(ctx);
    const col = "integration.mirror";
    const mk = rt.keys.derive("external-mirror");
    const now = ctx.now().toISOString();
    const states = () => rt.store.list<MirrorState>(col).map((x) => x.doc);
    if (i.op === "status") {
      const all = rt.blobs.list();
      const m = new Map(states().map((s) => [s.key, s]));
      const pending = all.filter((b) => !m.has(b.key));
      return {
        blobs: all.length,
        mirrored: all.length - pending.length,
        pending: pending.length,
        pendingBytes: pending.reduce((n, b) => n + b.sizeBytes, 0),
        unverified: states().filter((s) => !s.verifiedAt).length,
        lastMirroredAt:
          states()
            .map((s) => s.mirroredAt)
            .sort()
            .pop() ?? null,
      };
    }
    if (i.op === "mirror") {
      const m = new Set(states().map((s) => s.key));
      let n = 0;
      let bytes = 0;
      const out: string[] = [];
      for (const b of rt.blobs.list().filter((x) => !m.has(x.key))) {
        if (n >= (i.max ?? 20) || bytes + b.sizeBytes > (i.maxBytes ?? 512 * 1024 * 1024)) break;
        const parts: Buffer[] = [];
        let idx = 0;
        let buf = Buffer.alloc(0);
        const push = (chunk: Uint8Array) => {
          buf = Buffer.concat([buf, chunk]);
          while (buf.length >= FRAME) {
            const f = buf.subarray(0, FRAME);
            buf = buf.subarray(FRAME);
            const s = Buffer.from(
              sealBytes(mk, new Uint8Array(f), new TextEncoder().encode(`${b.key}|${idx++}`)),
            );
            const l = Buffer.alloc(4);
            l.writeUInt32BE(s.length);
            parts.push(l, s);
          }
        };
        for await (const c of rt.blobs.read(b.key)) push(c);
        if (buf.length) {
          const s = Buffer.from(
            sealBytes(mk, new Uint8Array(buf), new TextEncoder().encode(`${b.key}|${idx++}`)),
          );
          const l = Buffer.alloc(4);
          l.writeUInt32BE(s.length);
          parts.push(l, s);
        }
        const body = Buffer.concat(parts);
        const sha = createHash("sha256").update(body).digest("hex");
        const path = `objects/${b.key}`;
        const r = await callIntegrationRaw(rt, "storage", {
          method: "PUT",
          path,
          body: new Uint8Array(body),
          headers: { "Content-Type": "application/octet-stream", "X-Content-SHA256": sha },
        });
        if (!r.ok)
          throw new PoeError(
            "MIRROR_FAILED",
            `upload of ${b.key.slice(0, 12)}… failed: ${r.error}`,
            502,
          );
        rt.store.put(col, b.key, {
          key: b.key,
          remotePath: path,
          sealedSha256: sha,
          sealedBytes: body.length,
          mirroredAt: now,
        } satisfies MirrorState);
        n++;
        bytes += b.sizeBytes;
        out.push(b.key);
      }
      if (n) rt.bus.publish("storage.mirrored", { count: n, bytes });
      return { mirrored: out.length, keys: out, bytes };
    }
    const s = rt.store.get<MirrorState>(col, i.key);
    if (!s) throw notFound("that blob has not been mirrored");
    const r = await callIntegrationRaw(rt, "storage", { method: "GET", path: s.remotePath });
    if (!r.ok || !r.bytes)
      throw new PoeError("MIRROR_READ_FAILED", `download failed: ${r.error}`, 502);
    const got = createHash("sha256").update(r.bytes).digest("hex");
    if (i.op === "verify") {
      const ok = got === s.sealedSha256;
      rt.store.put(col, s.key, { ...s, verifiedAt: ok ? now : undefined });
      if (!ok) rt.bus.publish("storage.mirror_corrupt", { key: s.key });
      return { ok, expected: s.sealedSha256.slice(0, 12), got: got.slice(0, 12) };
    }
    ensure(
      got === s.sealedSha256,
      "the stored copy does not match what was uploaded; it may be damaged",
    );
    const b = Buffer.from(r.bytes);
    const frames: Buffer[] = [];
    let off = 0;
    let idx = 0;
    while (off < b.length) {
      const len = b.readUInt32BE(off);
      off += 4;
      frames.push(
        Buffer.from(
          openBytes(
            mk,
            new Uint8Array(b.subarray(off, off + len)),
            new TextEncoder().encode(`${s.key}|${idx++}`),
          ),
        ),
      );
      off += len;
    }
    const blob = await rt.blobs.put(Buffer.concat(frames), { expectSha256: s.key });
    return { restored: true, sha256: blob.sha256, sizeBytes: blob.sizeBytes };
  },
);
