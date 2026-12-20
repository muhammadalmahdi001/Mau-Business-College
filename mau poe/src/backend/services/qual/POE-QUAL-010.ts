import { defineService, ensure, needRt, notFound } from "../../core/service";
import { C } from "../../runtime/collections";
import type { EvidenceDoc } from "../../runtime/domain";
export interface DupFlag {
  id: string;
  evidenceIds: [string, string];
  kind: "identical_file" | "same_title_size" | "similar_text";
  similarity: number;
  scope: "same_learner" | "cross_learner";
  raisedAt: string;
  status: "open" | "dismissed" | "confirmed";
  reviewedBy?: string;
  reviewedAt?: string;
  note?: string;
}
/** Shingled-Jaccard similarity over word 5-grams. Exported for tests. */
export function similarity(a: string, b: string, n = 5): number {
  const sh = (t: string) => {
    const w = t
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, " ")
      .split(/\s+/)
      .filter(Boolean);
    const s = new Set<string>();
    for (let k = 0; k + n <= w.length; k++) s.add(w.slice(k, k + n).join(" "));
    return s;
  };
  const x = sh(a);
  const y = sh(b);
  if (!x.size || !y.size) return 0;
  let inter = 0;
  for (const t of x) if (y.has(t)) inter++;
  return inter / (x.size + y.size - inter);
}
type In =
  | { op: "scan"; portfolioId?: string; texts?: Record<string, string>; textThreshold?: number }
  | { op: "review"; flagId: string; decision: "dismissed" | "confirmed"; note: string }
  | { op: "list"; status?: DupFlag["status"] };
/** Potentially duplicated submissions are FLAGGED, never auto-removed. `scan` compares evidence (one portfolio against the rest, or everything): identical file hash, same title and size, and — when text is supplied — near-identical text. Flags are idempotent per pair. A human dismisses or confirms with a note. */
export default defineService<In, any>(
  {
    code: "POE-QUAL-010",
    name: "Flag potentially duplicated submissions for human review",
    roles: [
      "internal_assessor",
      "internal_verifier",
      "qa_officer",
      "programme_coordinator",
      "system_admin",
    ],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const col = "qual.dupflags";
    const now = ctx.now().toISOString();
    if (i.op === "list")
      return {
        flags: rt.store
          .list<DupFlag>(col, (f) => !i.status || f.status === i.status)
          .map((x) => x.doc)
          .sort((a, b) => b.similarity - a.similarity),
      };
    if (i.op === "review") {
      const f = rt.store.get<DupFlag>(col, i.flagId);
      if (!f) throw notFound("flag not found");
      ensure(f!.status === "open", "already reviewed");
      ensure(i.note.trim().length >= 5, "record your reasoning");
      rt.store.put(col, f!.id, {
        ...f!,
        status: i.decision,
        reviewedBy: ctx.actor.id,
        reviewedAt: now,
        note: i.note.trim(),
      });
      rt.audit({
        actor: ctx.actor.id,
        action: `duplicate.${i.decision}`,
        entity: "evidence",
        entityId: f!.evidenceIds[0],
        data: { flagId: f!.id },
      });
      return { flag: rt.store.get(col, f!.id) };
    }
    const all = rt.store
      .list<EvidenceDoc>(
        C.evidence,
        (e) => !["rejected", "superseded", "disposed"].includes(e.status as string),
      )
      .map((x) => x.doc);
    const focus = i.portfolioId ? all.filter((e) => e.portfolioId === i.portfolioId) : all;
    const created: DupFlag[] = [];
    const th = i.textThreshold ?? 0.6;
    const seen = new Set<string>();
    const raise = (a: EvidenceDoc, b: EvidenceDoc, kind: DupFlag["kind"], sim: number) => {
      const [x, y] = a.id < b.id ? [a, b] : [b, a];
      const id = `DF-${x.id}-${y.id}-${kind}`;
      if (seen.has(id) || rt.store.version(col, id)) return;
      seen.add(id);
      const f: DupFlag = {
        id,
        evidenceIds: [x.id, y.id],
        kind,
        similarity: Math.round(sim * 100) / 100,
        scope: x.learnerId === y.learnerId ? "same_learner" : "cross_learner",
        raisedAt: now,
        status: "open",
      };
      rt.store.put(col, id, f);
      created.push(f);
    };
    for (const a of focus)
      for (const b of all) {
        if (a.id >= b.id && i.portfolioId && b.portfolioId === i.portfolioId) continue;
        if (a.id === b.id) continue;
        if (a.sha256 === b.sha256) raise(a, b, "identical_file", 1);
        else if (
          a.title.trim().toLowerCase() === b.title.trim().toLowerCase() &&
          a.sizeBytes === b.sizeBytes &&
          a.learnerId !== b.learnerId
        )
          raise(a, b, "same_title_size", 0.9);
        else if (i.texts?.[a.id] && i.texts?.[b.id]) {
          const s = similarity(i.texts[a.id], i.texts[b.id]);
          if (s >= th) raise(a, b, "similar_text", s);
        }
      }
    if (created.length) rt.bus.publish("quality.duplicates_flagged", { count: created.length });
    return { compared: focus.length, flagged: created.length, flags: created };
  },
);
