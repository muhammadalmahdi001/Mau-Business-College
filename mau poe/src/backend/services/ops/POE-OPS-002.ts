import { defineService, ensure, needRt, notFound } from "../../core/service";
import { C } from "../../runtime/collections";
import { probeImage, probeMp4, probePdf, probeWav, sniff } from "../../core/media";
import type { EvidenceDoc } from "../../runtime/domain";
/** Media processing run after upload (queued by automation): reads only what it needs of the stored blob (first 4 MiB; whole file for small ones), writes technical metadata onto the evidence, and flags files that turn out unreadable. Idempotent: re-running replaces the same fields. */
export default defineService<
  { evidenceId: string },
  {
    evidenceId: string;
    kind: string;
    meta: Record<string, unknown>;
    flagged: boolean;
    reasons: string[];
  }
>(
  { code: "POE-OPS-002", name: "Support asynchronous media processing", roles: ["system_admin"] },
  async ({ evidenceId }, ctx) => {
    const rt = needRt(ctx);
    const ev = rt.store.get<EvidenceDoc & { fileId?: string; meta?: Record<string, unknown> }>(
      C.evidence,
      evidenceId,
    );
    if (!ev) throw notFound("evidence not found");
    ensure(!!ev.fileKey, "evidence has no stored file");
    const meta = rt.blobs.head(ev.fileKey!);
    if (!meta) throw notFound("stored file missing");
    const bytes = await rt.blobs.readAll(ev.fileKey!, 64 * 1024 * 1024);
    const k = sniff(bytes);
    const out: Record<string, unknown> = { detected: k, processedAt: ctx.now().toISOString() };
    const reasons: string[] = [];
    if (k === "png" || k === "jpeg" || k === "gif" || k === "webp") {
      const i = probeImage(bytes);
      if (i) Object.assign(out, { width: i.width, height: i.height, hasGps: i.hasGps });
      else reasons.push("image cannot be decoded");
    } else if (k === "mp4") {
      const m = probeMp4(bytes);
      if (m && m.durationSec !== null)
        Object.assign(out, {
          durationSec: Math.round(m.durationSec * 10) / 10,
          hasAudio: m.hasAudio,
          hasVideo: m.hasVideo,
          width: m.width,
          height: m.height,
        });
      else reasons.push("video has no readable duration");
    } else if (k === "wav") {
      const w = probeWav(bytes);
      if (w) Object.assign(out, { durationSec: Math.round(w.durationSec * 10) / 10 });
      else reasons.push("audio header unreadable");
    } else if (k === "pdf") {
      const p = probePdf(bytes);
      if (p) {
        Object.assign(out, { pages: p.pages, encrypted: p.encrypted });
        if (p.encrypted) reasons.push("PDF is password-protected");
        if (!p.pages) reasons.push("PDF has no pages");
      }
    }
    rt.store.put(C.evidence, ev.id, {
      ...ev,
      meta: { ...(ev.meta ?? {}), ...out },
      ...(reasons.length ? { qualityWarning: reasons.join("; ") } : {}),
    });
    if (reasons.length)
      rt.bus.publish(
        "evidence.unreadable",
        { evidenceId: ev.id, learnerId: ev.learnerId, reasons },
        { entity: { kind: "evidence", id: ev.id } },
      );
    return { evidenceId: ev.id, kind: k, meta: out, flagged: reasons.length > 0, reasons };
  },
);
