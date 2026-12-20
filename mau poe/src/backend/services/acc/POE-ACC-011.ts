import { conflict, defineService, ensure, forbidden, needRt, notFound } from "../../core/service";
export interface Accommodation {
  id: string;
  learnerId: string;
  kind:
    | "extra_time"
    | "reader"
    | "scribe"
    | "rest_breaks"
    | "separate_room"
    | "assistive_tech"
    | "format"
    | "other";
  summary: string;
  extraTimeFactor?: number;
  approvedBy: string;
  approvedAt: string;
  validFrom: string;
  validTo?: string;
  evidenceRef?: string;
  revokedAt?: string;
  revokedBy?: string;
}
type In =
  | {
      op: "add";
      learnerId: string;
      kind: Accommodation["kind"];
      summary: string;
      extraTimeFactor?: number;
      validFrom: string;
      validTo?: string;
      evidenceRef?: string;
    }
  | { op: "revoke"; id: string; reason: string }
  | { op: "effective"; learnerId: string; on?: string }
  | { op: "list"; learnerId: string };
/** Approved accommodations, with restricted access. Only the registrar/coordinator/institution admin can add or read the details; assessors and trainers get only the EFFECTIVE adjustments they must apply (e.g. extra-time factor, reader allowed) — never the reason or the supporting document. Learners can see their own. Every read of detail is audited. */
export default defineService<In, any>(
  {
    code: "POE-ACC-011",
    name: "Record approved accommodations with restricted access",
    roles: [
      "student",
      "registrar",
      "programme_coordinator",
      "institution_admin",
      "internal_assessor",
      "trainer",
      "external_assessor",
      "rpl_assessor",
      "centre_manager",
    ],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const col = "acc.accommodations";
    const now = ctx.now().toISOString();
    const day = now.slice(0, 10);
    const keeper = ctx.actor.roles.some((r) =>
      ["registrar", "programme_coordinator", "institution_admin"].includes(r),
    );
    const all = () => rt.store.list<Accommodation>(col).map((x) => x.doc);
    const active = (a: Accommodation, d: string) =>
      !a.revokedAt && a.validFrom <= d && (!a.validTo || a.validTo >= d);
    if (i.op === "effective") {
      if (
        !keeper &&
        i.learnerId !== ctx.actor.id &&
        !ctx.actor.roles.some((r) =>
          [
            "internal_assessor",
            "trainer",
            "external_assessor",
            "rpl_assessor",
            "centre_manager",
          ].includes(r),
        )
      )
        throw forbidden("not allowed");
      const d = i.on ?? day;
      const act = all().filter((a) => a.learnerId === i.learnerId && active(a, d));
      return {
        learnerId: i.learnerId,
        extraTimeFactor: Math.max(1, ...act.map((a) => a.extraTimeFactor ?? 1)),
        adjustments: [...new Set(act.map((a) => a.kind))],
        count: act.length,
      };
    }
    if (i.op === "list") {
      if (!keeper && i.learnerId !== ctx.actor.id)
        throw forbidden("accommodation details are restricted");
      rt.audit({
        actor: ctx.actor.id,
        action: "accommodation.read",
        entity: "person",
        entityId: i.learnerId,
      });
      return {
        accommodations: all()
          .filter((a) => a.learnerId === i.learnerId)
          .map((a) =>
            keeper
              ? a
              : {
                  id: a.id,
                  kind: a.kind,
                  validFrom: a.validFrom,
                  validTo: a.validTo,
                  extraTimeFactor: a.extraTimeFactor,
                  revokedAt: a.revokedAt,
                },
          ),
      };
    }
    ensure(keeper, "only the registrar, coordinators and administrators manage accommodations");
    if (i.op === "revoke") {
      const a = rt.store.get<Accommodation>(col, i.id);
      if (!a) throw notFound("accommodation not found");
      if (a.revokedAt) throw conflict("already revoked");
      ensure(i.reason.trim().length >= 5, "give a reason");
      rt.store.put(col, a.id, { ...a, revokedAt: now, revokedBy: ctx.actor.id });
      rt.audit({
        actor: ctx.actor.id,
        action: "accommodation.revoked",
        entity: "person",
        entityId: a.learnerId,
        data: { id: a.id },
      });
      return { revoked: true };
    }
    ensure(i.summary.trim().length >= 5, "summarise the adjustment");
    ensure(
      i.extraTimeFactor === undefined || (i.extraTimeFactor >= 1 && i.extraTimeFactor <= 2),
      "extra time factor must be 1-2",
    );
    ensure(!i.validTo || i.validTo >= i.validFrom, "end date is before start date");
    ensure(i.learnerId !== ctx.actor.id, "you cannot approve your own accommodation");
    const id = `AC-${String(rt.store.nextSeq("accom.seq")).padStart(5, "0")}`;
    const a: Accommodation = {
      id,
      learnerId: i.learnerId,
      kind: i.kind,
      summary: i.summary.trim(),
      extraTimeFactor: i.extraTimeFactor,
      approvedBy: ctx.actor.id,
      approvedAt: now,
      validFrom: i.validFrom,
      validTo: i.validTo,
      evidenceRef: i.evidenceRef,
    };
    rt.store.put(col, id, a);
    rt.audit({
      actor: ctx.actor.id,
      action: "accommodation.approved",
      entity: "person",
      entityId: i.learnerId,
      data: { id, kind: i.kind },
    });
    if (i.extraTimeFactor)
      rt.audit({
        actor: ctx.actor.id,
        action: "a11y.extra_time_granted",
        entity: "person",
        entityId: i.learnerId,
        data: { factor: i.extraTimeFactor },
      });
    return { accommodation: { id, kind: a.kind, validFrom: a.validFrom, validTo: a.validTo } };
  },
);
