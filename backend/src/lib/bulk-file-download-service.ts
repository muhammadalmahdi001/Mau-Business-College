// A36 FIL023 — bulk download. The person picks up to 100 files; each is checked (access, quarantine, deletion, exam restriction); allowed files come back with a fresh signed link and a de-duplicated archive entry name, the rest with the reason. Every file handed out is logged.
import { fail } from "./a35-kit.js";
import { downloadSelectionProblem, zipNames, humanSize } from "./a36-fil-rules.js";
import { mediaUrl } from "./signed-url.js";
import { checkFileAccess } from "./file-access-gate.js";
import { assetOf, type Actor } from "./file-core.js";
export async function bulkDownload(actor: Actor, ids: string[], ip?: string) {
  const bad = downloadSelectionProblem(ids);
  if (bad) return fail(400, bad);
  const ok: { id: string; name: string; sizeBytes: number }[] = [];
  const refused: { id: string; reason: string }[] = [];
  for (const id of new Set(ids)) {
    try {
      const a = await assetOf(id);
      const d = await checkFileAccess(actor, a, "download", ip);
      if (!d.allowed) refused.push({ id, reason: d.reason ?? "Not allowed." });
      else ok.push({ id, name: a.originalName, sizeBytes: a.sizeBytes });
    } catch (e) {
      refused.push({ id, reason: (e as Error).message });
    }
  }
  const names = new Map(zipNames(ok).map((z) => [z.id, z.entry]));
  const total = ok.reduce((s, f) => s + f.sizeBytes, 0);
  return {
    files: ok.map((f) => ({
      id: f.id,
      entry: names.get(f.id)!,
      sizeBytes: f.sizeBytes,
      url: mediaUrl(f.id, 3600),
    })),
    refused,
    totalBytes: total,
    totalHuman: humanSize(total),
    linksValidFor: "1 hour",
  };
}
