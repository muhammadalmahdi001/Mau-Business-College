import { defineService, forbidden, needRt } from "../../core/service";
import { C } from "../../runtime/collections";
import type { PortfolioDoc, EvidenceDoc } from "../../runtime/domain";
/** Storage consumption by authorised scope: a learner sees only their own, a programme coordinator their programmes (from staff scope), administrators everything. Breaks usage down by evidence kind and flags the largest files, so storage can be managed without exposing other people's records. */
export default defineService<
  { by: "learner" | "programme" | "kind" | "month"; programmeId?: string; top?: number },
  {
    rows: Array<{ key: string; files: number; bytes: number; pct: number }>;
    totalBytes: number;
    largest: Array<{ evidenceId: string; title: string; bytes: number }>;
  }
>(
  {
    code: "POE-STO-006",
    name: "Track storage consumption by authorised scope",
    roles: ["student", "programme_coordinator", "institution_admin", "system_admin", "qa_officer"],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const admin = ctx.actor.roles.some((r) =>
      ["institution_admin", "system_admin", "qa_officer"].includes(r),
    );
    const coordinator = ctx.actor.roles.includes("programme_coordinator");
    const scopeProg = coordinator
      ? new Set(
          rt.store
            .list<{ programmeIds: string[] }>("staff.scope", (s: any) => s.id === ctx.actor.id)
            .flatMap((s) => s.doc.programmeIds),
        )
      : new Set<string>();
    const ports = new Map(rt.store.list<PortfolioDoc>(C.portfolio).map((x) => [x.id, x.doc]));
    const visible = (p: PortfolioDoc) =>
      admin || (coordinator && scopeProg.has(p.programmeId)) || p.learnerId === ctx.actor.id;
    if (!admin && !coordinator && i.by !== "kind" && i.by !== "month" && i.by !== "learner")
      throw forbidden("not allowed");
    const evs = rt.store
      .list<EvidenceDoc>(C.evidence)
      .map((x) => x.doc)
      .filter((e) => {
        const p = ports.get(e.portfolioId);
        return !!p && visible(p) && (!i.programmeId || p.programmeId === i.programmeId);
      });
    const key = (e: EvidenceDoc) => {
      const p = ports.get(e.portfolioId)!;
      return i.by === "learner"
        ? p.learnerId
        : i.by === "programme"
          ? p.programmeId
          : i.by === "kind"
            ? e.kind
            : (e.submittedAt ?? "").slice(0, 7);
    };
    const g = new Map<string, { files: number; bytes: number }>();
    for (const e of evs) {
      const k = key(e);
      const r = g.get(k) ?? { files: 0, bytes: 0 };
      r.files++;
      r.bytes += e.sizeBytes;
      g.set(k, r);
    }
    const total = evs.reduce((n, e) => n + e.sizeBytes, 0);
    return {
      rows: [...g]
        .map(([k, v]) => ({
          key: k,
          ...v,
          pct: total ? Math.round((v.bytes / total) * 1000) / 10 : 0,
        }))
        .sort((a, b) => b.bytes - a.bytes),
      totalBytes: total,
      largest: [...evs]
        .sort((a, b) => b.sizeBytes - a.sizeBytes)
        .slice(0, i.top ?? 10)
        .map((e) => ({ evidenceId: e.id, title: e.title, bytes: e.sizeBytes })),
    };
  },
);
