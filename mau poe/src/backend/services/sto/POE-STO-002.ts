import { defineService, needRt } from "../../core/service";
/** Keeps large media out of the document store. `place` decides inline vs blob from size and type (anything over 16 KiB, or any media/archive/PDF, is a blob). `audit` scans every collection for oversized strings (base64 bodies hiding in documents) and reports where they are and how much they cost, so they can be moved to blob storage. */
export const INLINE_LIMIT = 16 * 1024;
const ALWAYS_BLOB =
  /^(image|video|audio)\/|^application\/(pdf|zip|octet-stream|vnd\.openxmlformats)/;
type In =
  | { op: "place"; sizeBytes: number; mime: string }
  | { op: "audit"; thresholdBytes?: number };
export default defineService<In, any>(
  {
    code: "POE-STO-002",
    name: "Store large media outside the relational database where appropriate",
    roles: "any",
  },
  (i, ctx) => {
    if (i.op === "place") {
      const blob = i.sizeBytes > INLINE_LIMIT || ALWAYS_BLOB.test(i.mime);
      return {
        placement: blob ? "blob" : "inline",
        reason: blob
          ? i.sizeBytes > INLINE_LIMIT
            ? `over ${INLINE_LIMIT} bytes`
            : `${i.mime} is media or a package`
          : "small text-like content",
      };
    }
    const rt = needRt(ctx);
    const th = i.thresholdBytes ?? 64 * 1024;
    const found: Array<{ collection: string; id: string; path: string; bytes: number }> = [];
    const walk = (v: unknown, path: string, out: (p: string, n: number) => void, d = 0) => {
      if (d > 6) return;
      if (typeof v === "string") {
        if (v.length > th) out(path, v.length);
      } else if (Array.isArray(v))
        v.slice(0, 200).forEach((x, k) => walk(x, `${path}[${k}]`, out, d + 1));
      else if (v && typeof v === "object")
        for (const [k, x] of Object.entries(v)) walk(x, path ? `${path}.${k}` : k, out, d + 1);
    };
    for (const col of rt.store.collections()) {
      if (col === "upload.chunks") continue;
      for (const { id, doc } of rt.store.list(col))
        walk(doc, "", (p, n) => found.push({ collection: col, id, path: p, bytes: n }));
    }
    return {
      oversized: found.sort((a, b) => b.bytes - a.bytes).slice(0, 200),
      totalBytes: found.reduce((n, f) => n + f.bytes, 0),
      clean: found.length === 0,
    };
  },
);
