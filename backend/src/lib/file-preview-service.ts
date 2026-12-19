// A38 FIL009 — secure file previews. Decides how a file may be previewed: images, PDFs, audio and mp4/webm video open inline through a 10-minute signed link; plain text is returned as sanitised text (first
// 20 KB); Office files and everything else are download-only with the reason given. The access check is the same one downloads use, and every preview link is logged (content delivery).
import fs from "node:fs";
import { fail } from "./a35-kit.js";
import { issue, mayOpen } from "./content-delivery-service.js";
import { resolveStoragePath } from "./media-storage.js";
import { previewMode, safeText } from "./a38-lib-rules.js";
export async function preview(actor: { id: string; role: string }, assetId: string, ip?: string) {
  const g = await mayOpen(actor, assetId, ip);
  if (!g.ok || !g.asset) return fail(g.asset ? 403 : 404, g.reason ?? "No access.");
  const mode = previewMode(g.asset.mimeType),
    base = { name: g.asset.originalName, mimeType: g.asset.mimeType, sizeBytes: g.asset.sizeBytes };
  if (mode === "inline") {
    const l = await issue(actor, assetId, "preview", 600, ip);
    return { ...base, mode, url: (l as { url: string }).url, expiresInSeconds: 600 };
  }
  if (mode === "text") {
    const p = resolveStoragePath(g.asset.storageKey);
    if (!p || !fs.existsSync(p)) return fail(404, "The file's contents are not on this server.");
    const fd = fs.openSync(p, "r");
    try {
      const buf = Buffer.alloc(Math.min(20_000, g.asset.sizeBytes));
      fs.readSync(fd, buf, 0, buf.length, 0);
      return {
        ...base,
        mode,
        text: safeText(buf.toString("utf8")),
        truncated: g.asset.sizeBytes > 20_000,
      };
    } finally {
      fs.closeSync(fd);
    }
  }
  return {
    ...base,
    mode,
    reason:
      "This type of file can't be shown safely in the browser. Download it to open it in the right program.",
  };
}
