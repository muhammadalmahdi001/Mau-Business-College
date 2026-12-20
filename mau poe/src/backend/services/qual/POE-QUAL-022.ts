import { defineService, ensure, forbidden, needRt, notFound } from "../../core/service";
import { C } from "../../runtime/collections";
import type { EvidenceDoc, PortfolioDoc } from "../../runtime/domain";
/** Revalidation dates for evidence that goes stale (first-aid certificates, safety inductions, licences): `set` records the date and period (and a reason), `due` lists everything in the caller's scope whose revalidation falls within N days or is overdue, and `complete` records that it was revalidated (a new date; the old date is kept in history). */
type In =
  | { op: "set"; evidenceId: string; revalidateOn: string; reason: string }
  | { op: "due"; withinDays?: number; portfolioId?: string }
  | { op: "complete"; evidenceId: string; newRevalidateOn?: string; verifiedBy?: string };
export default defineService<In, any>(
  {
    code: "POE-QUAL-022",
    name: "Record revalidation dates where required",
    roles: [
      "trainer",
      "internal_assessor",
      "programme_coordinator",
      "qa_officer",
      "student",
      "registrar",
    ],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const today = ctx.now().toISOString().slice(0, 10);
    const staff = ctx.actor.roles.some((r) => r !== "student");
    if (i.op === "due") {
      const lim = new Date(ctx.now().getTime() + (i.withinDays ?? 30) * 86400000)
        .toISOString()
        .slice(0, 10);
      const ports = new Map(rt.store.list<PortfolioDoc>(C.portfolio).map((x) => [x.id, x.doc]));
      const rows = rt.store
        .list<EvidenceDoc & { revalidateOn?: string }>(
          C.evidence,
          (e) =>
            !!e.revalidateOn &&
            e.revalidateOn <= lim &&
            !!ports.get(e.portfolioId) &&
            (!i.portfolioId || e.portfolioId === i.portfolioId) &&
            (staff || ports.get(e.portfolioId)!.learnerId === ctx.actor.id) &&
            !["rejected", "superseded", "disposed"].includes(e.status as string),
        )
        .map((x) => ({
          evidenceId: x.id,
          portfolioId: x.doc.portfolioId,
          learnerId: x.doc.learnerId,
          title: x.doc.title,
          revalidateOn: x.doc.revalidateOn!,
          overdue: x.doc.revalidateOn! < today,
          daysLeft: Math.ceil((Date.parse(x.doc.revalidateOn!) - Date.parse(today)) / 86400000),
        }))
        .sort((a, b) => a.revalidateOn.localeCompare(b.revalidateOn));
      return { items: rows, overdue: rows.filter((r) => r.overdue).length };
    }
    const e = rt.store.get<
      EvidenceDoc & {
        revalidateOn?: string;
        revalidationHistory?: Array<{ at: string; by: string; previous?: string; note?: string }>;
      }
    >(C.evidence, i.evidenceId);
    if (!e) throw notFound("evidence not found");
    const p = rt.store.get<PortfolioDoc>(C.portfolio, e.portfolioId)!;
    if (!staff && p.learnerId !== ctx.actor.id) throw forbidden("not your evidence");
    if (i.op === "set") {
      ensure(/^\d{4}-\d{2}-\d{2}$/.test(i.revalidateOn), "date must be YYYY-MM-DD");
      ensure(i.revalidateOn > today, "revalidation date must be in the future");
      ensure(i.reason.trim().length >= 5, "say why this needs revalidating");
      rt.store.put(C.evidence, e.id, {
        ...e,
        revalidateOn: i.revalidateOn,
        revalidationHistory: [
          ...(e.revalidationHistory ?? []),
          {
            at: ctx.now().toISOString(),
            by: ctx.actor.id,
            previous: e.revalidateOn,
            note: i.reason.trim(),
          },
        ],
      } as never);
      return { revalidateOn: i.revalidateOn };
    }
    ensure(staff, "only staff record a completed revalidation");
    ensure(!!e.revalidateOn, "no revalidation date is set");
    if (i.newRevalidateOn)
      ensure(i.newRevalidateOn > today, "next revalidation date must be in the future");
    rt.store.put(C.evidence, e.id, {
      ...e,
      revalidateOn: i.newRevalidateOn,
      validUntil: i.newRevalidateOn ?? e.validUntil,
      revalidationHistory: [
        ...(e.revalidationHistory ?? []),
        {
          at: ctx.now().toISOString(),
          by: ctx.actor.id,
          previous: e.revalidateOn,
          note: `revalidated${i.verifiedBy ? ` (verified by ${i.verifiedBy})` : ""}`,
        },
      ],
    } as never);
    rt.audit({
      actor: ctx.actor.id,
      action: "evidence.revalidated",
      entity: "evidence",
      entityId: e.id,
    });
    return { revalidated: true, next: i.newRevalidateOn ?? null };
  },
);
