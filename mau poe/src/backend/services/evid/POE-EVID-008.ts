import { conflict, defineService, ensure, forbidden, needRt, notFound } from "../../core/service";
import { C, C2 } from "../../runtime/collections";
import type { PortfolioDoc } from "../../runtime/domain";
export interface Artefact {
  id: string;
  portfolioId: string;
  description: string;
  kind: "product" | "document" | "tool" | "garment" | "sample" | "other";
  location: string;
  locationType:
    | "locked_cabinet"
    | "strongroom"
    | "workshop_store"
    | "employer_premises"
    | "learner_custody";
  custodian: string;
  condition: string;
  photoEvidenceId?: string;
  registeredBy: string;
  registeredAt: string;
  status: "held" | "in_transit" | "released" | "disposed";
  custody: Array<{
    at: string;
    from: string;
    to: string;
    reason: string;
    ack?: { by: string; at: string };
  }>;
  pendingTransferTo?: string;
  retainUntil?: string;
}
type In =
  | {
      op: "register";
      portfolioId: string;
      description: string;
      kind: Artefact["kind"];
      location: string;
      locationType: Artefact["locationType"];
      custodian: string;
      condition: string;
      photoEvidenceId?: string;
      retainUntil?: string;
    }
  | { op: "transfer"; id: string; to: string; reason: string; newLocation?: string }
  | { op: "acknowledge"; id: string }
  | { op: "release"; id: string; reason: string }
  | { op: "get"; id: string }
  | { op: "list"; portfolioId: string };
/** Physical artefacts (products, samples, tools) that cannot be uploaded: where they are held and who is responsible, with a chain of custody. A transfer is not complete until the receiving person acknowledges; custody gaps and learner custody for assessed items are flagged; every step is audited. */
export default defineService<In, any>(
  {
    code: "POE-EVID-008",
    name: "Record where physical artefacts are securely held",
    roles: [
      "trainer",
      "internal_assessor",
      "centre_manager",
      "programme_coordinator",
      "attachment_supervisor",
      "qa_officer",
      "registrar",
      "student",
      "system_admin",
    ],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const col = C2.custody;
    const now = ctx.now().toISOString();
    const staff = ctx.actor.roles.some((r) => r !== "student");
    const get = (id: string) => {
      const a = rt.store.get<Artefact>(col, id);
      if (!a) throw notFound("artefact not found");
      return a;
    };
    const view = (a: Artefact) => ({
      ...a,
      warnings: [
        ...(a.locationType === "learner_custody"
          ? ["held by the learner: not independent custody"]
          : []),
        ...(a.status === "in_transit"
          ? [`awaiting acknowledgement by ${a.pendingTransferTo}`]
          : []),
        ...(a.retainUntil && a.retainUntil < now.slice(0, 10) ? ["retention date has passed"] : []),
      ],
    });
    if (i.op === "list") {
      const p = rt.store.get<PortfolioDoc>(C.portfolio, i.portfolioId);
      if (!p) throw notFound("portfolio not found");
      if (!staff && p.learnerId !== ctx.actor.id) throw forbidden("not your portfolio");
      return {
        artefacts: rt.store
          .list<Artefact>(col, (a) => a.portfolioId === i.portfolioId)
          .map((x) => view(x.doc)),
      };
    }
    if (i.op === "get") return { artefact: view(get(i.id)) };
    ensure(staff, "only staff record custody");
    if (i.op === "register") {
      const p = rt.store.get<PortfolioDoc>(C.portfolio, i.portfolioId);
      if (!p) throw notFound("portfolio not found");
      ensure(i.description.trim().length >= 10, "describe the artefact (at least 10 characters)");
      ensure(
        i.location.trim().length >= 3 && i.custodian.trim().length >= 2,
        "say where it is held and who is responsible",
      );
      ensure(i.condition.trim().length >= 3, "record its condition");
      const id = `ART-${String(rt.store.nextSeq("artefact.seq")).padStart(6, "0")}`;
      const a: Artefact = {
        id,
        portfolioId: p.id,
        description: i.description.trim(),
        kind: i.kind,
        location: i.location.trim(),
        locationType: i.locationType,
        custodian: i.custodian.trim(),
        condition: i.condition.trim(),
        photoEvidenceId: i.photoEvidenceId,
        registeredBy: ctx.actor.id,
        registeredAt: now,
        status: "held",
        custody: [
          {
            at: now,
            from: "learner",
            to: i.custodian.trim(),
            reason: "registered",
            ack: { by: ctx.actor.id, at: now },
          },
        ],
        retainUntil: i.retainUntil,
      };
      rt.store.put(col, id, a);
      rt.audit({
        actor: ctx.actor.id,
        action: "artefact.registered",
        entity: "artefact",
        entityId: id,
        data: { portfolioId: p.id, locationType: i.locationType },
      });
      return { artefact: view(a) };
    }
    const a = get(i.id);
    if (i.op === "transfer") {
      if (a.status !== "held") throw conflict(`artefact is ${a.status}`);
      if (
        a.custodian !== ctx.actor.id &&
        !ctx.actor.roles.some((r) => ["centre_manager", "system_admin"].includes(r))
      )
        throw forbidden("only the current custodian can hand it over");
      ensure(i.to !== a.custodian, "already held by that person");
      ensure(i.reason.trim().length >= 5, "give a reason");
      const t = {
        ...a,
        status: "in_transit" as const,
        pendingTransferTo: i.to,
        custody: [...a.custody, { at: now, from: a.custodian, to: i.to, reason: i.reason.trim() }],
        ...(i.newLocation ? { location: i.newLocation } : {}),
      };
      rt.store.put(col, a.id, t);
      rt.audit({
        actor: ctx.actor.id,
        action: "artefact.transfer_started",
        entity: "artefact",
        entityId: a.id,
        data: { to: i.to },
      });
      rt.bus.publish("artefact.transfer_pending", { artefactId: a.id, userId: i.to });
      return { artefact: view(t) };
    }
    if (i.op === "acknowledge") {
      if (a.status !== "in_transit" || a.pendingTransferTo !== ctx.actor.id)
        throw forbidden("there is no transfer waiting for you to acknowledge");
      const last = a.custody[a.custody.length - 1];
      const custody = [...a.custody.slice(0, -1), { ...last, ack: { by: ctx.actor.id, at: now } }];
      const t = {
        ...a,
        status: "held" as const,
        custodian: ctx.actor.id,
        pendingTransferTo: undefined,
        custody,
      };
      rt.store.put(col, a.id, t);
      rt.audit({
        actor: ctx.actor.id,
        action: "artefact.transfer_acknowledged",
        entity: "artefact",
        entityId: a.id,
      });
      return { artefact: view(t) };
    }
    if (a.status === "in_transit") throw conflict("finish the pending transfer first");
    ensure(i.reason.trim().length >= 5, "give a reason");
    ensure(
      ctx.actor.roles.some((r) =>
        ["centre_manager", "programme_coordinator", "registrar", "system_admin"].includes(r),
      ),
      "only a centre manager or coordinator releases artefacts",
    );
    if (a.retainUntil && a.retainUntil > now.slice(0, 10))
      throw conflict(`must be kept until ${a.retainUntil}`);
    const t = {
      ...a,
      status: "released" as const,
      custody: [
        ...a.custody,
        {
          at: now,
          from: a.custodian,
          to: "released",
          reason: i.reason.trim(),
          ack: { by: ctx.actor.id, at: now },
        },
      ],
    };
    rt.store.put(col, a.id, t);
    rt.audit({
      actor: ctx.actor.id,
      action: "artefact.released",
      entity: "artefact",
      entityId: a.id,
    });
    return { artefact: view(t) };
  },
);
