import { createHash } from "node:crypto";
import { conflict, defineService, ensure, forbidden, needRt, notFound } from "../../core/service";
import { C } from "../../runtime/collections";
import type { EvidenceDoc } from "../../runtime/domain";
import { canAccessPortfolio, loadFolio, portfolioOrThrow, saveFolio } from "./folio-core";
export interface Snapshot {
  id: string;
  portfolioId: string;
  takenAt: string;
  takenBy: string;
  reason: "submission" | "verification" | "export" | "manual";
  order: Array<{
    position: number;
    evidenceId: string;
    folioNo: number | null;
    ref: string | null;
    sha256: string;
    title: string;
    status: string;
    criterionIds: string[];
  }>;
  sha256: string;
}
type In =
  | { op: "take"; portfolioId: string; reason: Snapshot["reason"] }
  | { op: "get"; snapshotId: string }
  | { op: "verify"; snapshotId: string }
  | { op: "list"; portfolioId: string };
/**
 * Submitted snapshots preserve evidence ORDER and content identity. A snapshot freezes the folio, lists each item in folio order with its hash, status and mapped criteria,
 * and hashes the whole list; later re-ordering, edits or version changes cannot alter it. `verify` rebuilds the list from the folio of record and reports every
 * difference (moved, changed hash, added, removed) — which is what an external verifier needs to know whether the portfolio changed after submission.
 */
export default defineService<In, any>(
  {
    code: "POE-FOL-022",
    name: "Preserve the order of evidence in submitted snapshots",
    roles: [
      "student",
      "trainer",
      "internal_assessor",
      "internal_verifier",
      "external_verifier",
      "qa_officer",
      "registrar",
      "programme_coordinator",
      "system_admin",
      "external_assessor",
    ],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const col = "folio.snapshots";
    const build = (pid: string): Snapshot["order"] => {
      const f = loadFolio(ctx, pid);
      const no = new Map(f.entries.map((e) => [e.evidenceId, e]));
      return rt.store
        .list<EvidenceDoc>(
          C.evidence,
          (e) => e.portfolioId === pid && !["rejected", "disposed"].includes(e.status as string),
        )
        .map((x) => x.doc)
        .sort(
          (a, b) =>
            (no.get(a.id)?.folioNo ?? 1e9) - (no.get(b.id)?.folioNo ?? 1e9) ||
            a.id.localeCompare(b.id),
        )
        .map((e, k) => ({
          position: k + 1,
          evidenceId: e.id,
          folioNo: no.get(e.id)?.folioNo ?? null,
          ref: no.get(e.id)?.ref ?? null,
          sha256: e.sha256,
          title: e.title,
          status: e.status as string,
          criterionIds: [...e.criterionIds].sort(),
        }));
    };
    const hash = (o: Snapshot["order"]) =>
      createHash("sha256")
        .update(
          JSON.stringify(
            o.map((x) => [x.position, x.evidenceId, x.folioNo, x.sha256, x.criterionIds]),
          ),
        )
        .digest("hex");
    if (i.op === "list") {
      const p = portfolioOrThrow(ctx, i.portfolioId);
      if (!canAccessPortfolio(ctx, p)) throw forbidden("not your portfolio");
      return {
        snapshots: rt.store
          .list<Snapshot>(col, (s) => s.portfolioId === p.id)
          .map((x) => ({
            id: x.id,
            takenAt: x.doc.takenAt,
            reason: x.doc.reason,
            sha256: x.doc.sha256,
            items: x.doc.order.length,
          }))
          .sort((a, b) => b.takenAt.localeCompare(a.takenAt)),
      };
    }
    if (i.op === "take") {
      const p = portfolioOrThrow(ctx, i.portfolioId);
      if (!canAccessPortfolio(ctx, p)) throw forbidden("not your portfolio");
      const unnumbered = rt.store
        .list<EvidenceDoc>(
          C.evidence,
          (e) =>
            e.portfolioId === p.id &&
            !["rejected", "superseded", "disposed"].includes(e.status as string),
        )
        .filter((e) => !loadFolio(ctx, p.id).entries.some((x) => x.evidenceId === e.id));
      ensure(
        !unnumbered.length,
        `${unnumbered.length} item(s) have no folio number yet (POE-FOL-007)`,
      );
      const order = build(p.id);
      const id = `SN-${String(rt.store.nextSeq("snapshot.seq")).padStart(6, "0")}`;
      const s: Snapshot = {
        id,
        portfolioId: p.id,
        takenAt: ctx.now().toISOString(),
        takenBy: ctx.actor.id,
        reason: i.reason,
        order,
        sha256: hash(order),
      };
      rt.store.put(col, id, s);
      if (i.reason === "submission") {
        const f = loadFolio(ctx, p.id);
        if (!f.frozenAt) saveFolio(ctx, { ...f, frozenAt: s.takenAt, frozenBy: ctx.actor.id });
      }
      rt.audit({
        actor: ctx.actor.id,
        action: "folio.snapshot",
        entity: "portfolio",
        entityId: p.id,
        data: { id, reason: i.reason, items: order.length, sha256: s.sha256 },
      });
      return { snapshot: { id, sha256: s.sha256, items: order.length, takenAt: s.takenAt } };
    }
    const s = rt.store.get<Snapshot>(col, i.snapshotId);
    if (!s) throw notFound("snapshot not found");
    const p = portfolioOrThrow(ctx, s.portfolioId);
    if (!canAccessPortfolio(ctx, p)) throw forbidden("not your portfolio");
    if (i.op === "get") return { snapshot: s };
    const now = build(s.portfolioId);
    const differences: Array<{
      evidenceId: string;
      change: "moved" | "content_changed" | "added" | "removed" | "criteria_changed";
      was?: unknown;
      now?: unknown;
    }> = [];
    const was = new Map(s.order.map((x) => [x.evidenceId, x]));
    const cur = new Map(now.map((x) => [x.evidenceId, x]));
    for (const [id, w] of was) {
      const c = cur.get(id);
      if (!c) {
        differences.push({ evidenceId: id, change: "removed" });
        continue;
      }
      if (c.sha256 !== w.sha256)
        differences.push({
          evidenceId: id,
          change: "content_changed",
          was: w.sha256.slice(0, 12),
          now: c.sha256.slice(0, 12),
        });
      if (c.folioNo !== w.folioNo)
        differences.push({ evidenceId: id, change: "moved", was: w.folioNo, now: c.folioNo });
      if (JSON.stringify(c.criterionIds) !== JSON.stringify(w.criterionIds))
        differences.push({
          evidenceId: id,
          change: "criteria_changed",
          was: w.criterionIds,
          now: c.criterionIds,
        });
    }
    for (const id of cur.keys())
      if (!was.has(id)) differences.push({ evidenceId: id, change: "added" });
    return {
      snapshotId: s.id,
      snapshotIntact: hash(s.order) === s.sha256,
      unchangedSinceSnapshot: differences.length === 0,
      differences,
    };
  },
);
