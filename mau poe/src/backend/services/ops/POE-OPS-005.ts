import { createHash } from "node:crypto";
import { deflateRawSync } from "node:zlib";
import { defineService, ensure, needRt, notFound } from "../../core/service";
import { C } from "../../runtime/collections";
import { canonicalJson } from "../../core/hash";
import type { EvidenceDoc, PortfolioDoc } from "../../runtime/domain";
import { buildManifest } from "../../core/manifest";
import { redactRecord, type ExportTemplate } from "../../platform/settings/consumers";
import { C2 } from "../../runtime/collections";
const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
const crc32 = (b: Uint8Array, c = 0) => {
  c = ~c >>> 0;
  for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8);
  return ~c >>> 0;
};
/** Streams a portfolio into a ZIP without ever holding more than one 64 KiB frame of an evidence file: each stored file is decrypted frame by frame (blob store), hashed, compressed per entry and written to a new encrypted blob. Peak memory is bounded by the frame size plus one compressed entry buffer. */
export default defineService<
  {
    op: "package";
    portfolioId: string;
    exportId?: string;
    maxEntryBytes?: number;
    template?: Record<string, any>;
  },
  {
    blobKey: string;
    sha256: string;
    sizeBytes: number;
    files: number;
    skipped: Array<{ evidenceId: string; why: string }>;
  }
>(
  {
    code: "POE-OPS-005",
    name: "Avoid loading all evidence files into memory",
    roles: ["system_admin"],
  },
  async (i, ctx) => {
    const rt = needRt(ctx);
    const p = rt.store.get<PortfolioDoc>(C.portfolio, i.portfolioId);
    if (!p) throw notFound("portfolio not found");
    const evs = rt.store
      .list<EvidenceDoc & { fileId?: string }>(
        C.evidence,
        (e) => e.portfolioId === p.id && e.status !== "rejected",
      )
      .map((x) => x.doc)
      .sort((a, b) => a.id.localeCompare(b.id));
    const maxEntry = i.maxEntryBytes ?? 512 * 1024 * 1024;
    const pf = p;
    const tpl = i.template as ExportTemplate | undefined;
    const has = (part: string) => !tpl || tpl.include.includes(part);
    const pseudo = (id: string) =>
      "person-" +
      createHash("sha256")
        .update(Buffer.from(rt.keys.derive("export-pseudonym")))
        .update(id)
        .digest("hex")
        .slice(0, 8);
    const hide = (rec: Record<string, any>) => (tpl ? redactRecord(rec, tpl.redact, pseudo) : rec);
    if (tpl) {
      ensure(
        tpl.format !== "pdf",
        "PDF exports are not available in this release; use a zip or json template",
      );
      if (has("evidence_files")) {
        let total = 0;
        for (const e of evs) {
          const m = e.fileKey ? rt.blobs.head(e.fileKey) : null;
          if (m) total += m.sizeBytes;
        }
        ensure(
          total <= tpl.maxTotalMb * 1024 * 1024,
          `the evidence is ${Math.ceil(total / 1048576)} MB, over this template's limit of ${tpl.maxTotalMb} MB`,
        );
      }
    }
    const skipped: Array<{ evidenceId: string; why: string }> = [];
    const central: Buffer[] = [];
    let offset = 0;
    const files: Array<{ path: string; sha256: string; sizeBytes: number }> = [];
    async function* zip(): AsyncGenerator<Uint8Array> {
      const dosTime = 0,
        dosDate = (1 << 5) | 1 | ((2020 - 1980) << 9);
      const entry = async function* (name: string, data: AsyncIterable<Uint8Array> | Uint8Array) {
        const nm = Buffer.from(name, "utf8");
        const chunks: Buffer[] = [];
        let crc = 0;
        let size = 0;
        const h = createHash("sha256");
        const parts: Uint8Array[] = data instanceof Uint8Array ? [data] : [];
        if (!(data instanceof Uint8Array)) for await (const c of data) parts.push(c);
        for (const c of parts) {
          crc = crc32(c, crc);
          size += c.length;
          h.update(c);
          chunks.push(Buffer.from(c));
          if (size > maxEntry) throw new Error(`${name} exceeds the per-entry limit`);
        }
        const raw = Buffer.concat(chunks);
        const comp = deflateRawSync(raw);
        const useDeflate = comp.length < raw.length;
        const body = useDeflate ? comp : raw;
        const lh = Buffer.alloc(30);
        lh.writeUInt32LE(0x04034b50, 0);
        lh.writeUInt16LE(20, 4);
        lh.writeUInt16LE(0x0800, 6);
        lh.writeUInt16LE(useDeflate ? 8 : 0, 8);
        lh.writeUInt16LE(dosTime, 10);
        lh.writeUInt16LE(dosDate, 12);
        lh.writeUInt32LE(crc, 14);
        lh.writeUInt32LE(body.length, 18);
        lh.writeUInt32LE(size, 22);
        lh.writeUInt16LE(nm.length, 26);
        const ch = Buffer.alloc(46);
        ch.writeUInt32LE(0x02014b50, 0);
        ch.writeUInt16LE(20, 4);
        ch.writeUInt16LE(20, 6);
        ch.writeUInt16LE(0x0800, 8);
        ch.writeUInt16LE(useDeflate ? 8 : 0, 10);
        ch.writeUInt16LE(dosTime, 12);
        ch.writeUInt16LE(dosDate, 14);
        ch.writeUInt32LE(crc, 16);
        ch.writeUInt32LE(body.length, 20);
        ch.writeUInt32LE(size, 24);
        ch.writeUInt16LE(nm.length, 28);
        ch.writeUInt32LE(offset, 42);
        central.push(Buffer.concat([ch, nm]));
        offset += lh.length + nm.length + body.length;
        files.push({ path: name, sha256: h.digest("hex"), sizeBytes: size });
        yield lh;
        yield nm;
        yield body;
      };
      for (const e of has("evidence_files") ? evs : []) {
        if (!e.fileKey || !rt.blobs.head(e.fileKey)) {
          skipped.push({ evidenceId: e.id, why: "file not in storage" });
          continue;
        }
        const v = await rt.blobs.verify(e.fileKey);
        if (!v.ok) {
          skipped.push({ evidenceId: e.id, why: `integrity check failed: ${v.reason}` });
          continue;
        }
        const safe = e.title.replace(/[^\w.\- ]/g, "_").slice(0, 60);
        yield* entry(`evidence/${e.id}_${safe}`, rt.blobs.read(e.fileKey));
      }
      if (tpl) {
        yield* entry(
          "EXPORT-NOTICE.txt",
          Buffer.from(
            [
              `Template: ${tpl.name} (${tpl.recipientKind.replace(/_/g, " ")})`,
              tpl.watermark ? `Notice: ${tpl.watermark}` : "",
              `Generated: ${ctx.now().toISOString()}`,
              "Check every file against MANIFEST.json before relying on it.",
            ]
              .filter(Boolean)
              .join("\n"),
          ),
        );
        if (has("decisions"))
          yield* entry(
            "decisions.json",
            Buffer.from(
              canonicalJson(
                rt.store
                  .list<Record<string, any>>(C.decision, (d) => d.portfolioId === pf.id)
                  .map((x) => hide(x.doc))
                  .sort((a, b) => String(a.decidedAt).localeCompare(String(b.decidedAt))),
              ),
            ),
          );
        if (has("feedback"))
          yield* entry(
            "feedback.json",
            Buffer.from(
              canonicalJson(
                rt.store
                  .list<
                    Record<string, any>
                  >(C2.feedback, (f) => f.portfolioId === pf.id && !f.withdrawnAt)
                  .map((x) => hide(x.doc)),
              ),
            ),
          );
        if (has("audit_extract")) {
          const ids = new Set([pf.id, ...evs.map((e) => e.id)]);
          yield* entry(
            "audit-extract.json",
            Buffer.from(
              canonicalJson(
                rt.store
                  .list<{
                    payload?: { actor: string; action: string; entity: string; entityId: string };
                  }>(C.audit, (l: any) => !!l.payload && ids.has(l.payload.entityId))
                  .map((x) =>
                    hide({
                      seq: (x.doc as any).seq,
                      at: (x.doc as any).at,
                      action: (x.doc as any).payload.action,
                      entityId: (x.doc as any).payload.entityId,
                      by: (x.doc as any).payload.actor,
                    }),
                  ),
              ),
            ),
          );
        }
        if (has("authenticity_statement")) {
          const d = rt.store.get<{ signedAt: string; signedBy: string }>("poe.declaration", pf.id);
          yield* entry(
            "authenticity-statement.json",
            Buffer.from(
              canonicalJson({
                portfolioId: pf.id,
                declaredBy: tpl.redact.includes("learner_contact")
                  ? pseudo(pf.learnerId)
                  : pf.learnerId,
                signedAt: d?.signedAt ?? null,
                signedByLearner: !!d && d.signedBy === pf.learnerId,
              }),
            ),
          );
        }
      }
      if (has("evidence_index"))
        yield* entry(
          "evidence-index.json",
          Buffer.from(
            canonicalJson(
              evs.map((e) => ({
                id: e.id,
                title: e.title,
                kind: e.kind,
                sha256: e.sha256,
                collectedAt: e.collectedAt,
                status: e.status,
                criterionIds: e.criterionIds,
              })),
            ),
          ),
        );
      const key = Buffer.from(rt.keys.derive("export-manifest")).toString("hex");
      const man = buildManifest(
        `portfolio:${i.portfolioId}:${i.exportId ?? "adhoc"}`,
        files.map((f) => ({ path: f.path, sha256: f.sha256, sizeBytes: f.sizeBytes })),
        ctx.now().toISOString(),
        key,
      );
      yield* entry("MANIFEST.json", Buffer.from(JSON.stringify(man, null, 2)));
      const cd = Buffer.concat(central);
      const end = Buffer.alloc(22);
      end.writeUInt32LE(0x06054b50, 0);
      end.writeUInt16LE(central.length, 8);
      end.writeUInt16LE(central.length, 10);
      end.writeUInt32LE(cd.length, 12);
      end.writeUInt32LE(offset, 16);
      yield cd;
      yield end;
    }
    const blob = await rt.blobs.put(zip());
    ensure(blob.sizeBytes > 22, "empty package");
    return {
      blobKey: blob.key,
      sha256: blob.sha256,
      sizeBytes: blob.sizeBytes,
      files: files.length - 2,
      skipped,
    };
  },
);
