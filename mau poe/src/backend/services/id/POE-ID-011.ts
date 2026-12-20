import { createHash } from "node:crypto";
import { conflict, defineService, ensure, forbidden, needRt, notFound } from "../../core/service";
import { C, C2 } from "../../runtime/collections";
import type { PersonDoc, PortfolioDoc } from "../../runtime/domain";
export interface Correction {
  id: string;
  personId: string;
  field: "name" | "registrationNo" | "dateOfBirth" | "email" | "phone";
  oldValue: string | null;
  newValue: string;
  reason: string;
  supportingDocId?: string;
  requestedBy: string;
  requestedAt: string;
  status: "pending" | "approved" | "rejected" | "applied";
  decidedBy?: string;
  decidedAt?: string;
  decisionNote?: string;
  appliedAt?: string;
}
type In =
  | {
      op: "request";
      personId: string;
      field: Correction["field"];
      newValue: string;
      reason: string;
      supportingDocId?: string;
    }
  | { op: "decide"; id: string; approve: boolean; note: string }
  | { op: "list"; personId?: string; status?: Correction["status"] };
const FORMAT: Record<Correction["field"], RegExp> = {
  name: /^[\p{L}][\p{L}\p{M}.'’ -]{1,99}$/u,
  registrationNo: /^[A-Z0-9][A-Z0-9/._-]{3,29}$/i,
  dateOfBirth: /^\d{4}-\d{2}-\d{2}$/,
  email: /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/,
  phone: /^\+?\d[\d\s-]{7,15}$/,
};
/**
 * Authorised correction of identity information. A request names the field, new value and reason; name, registration number and date of birth need a supporting document and are
 * approved by a registrar who is NOT the requester; contact details a learner may correct themselves. Approval applies the change to the directory mirror, updates every portfolio
 * that carries the registration number, and keeps old values in the correction record. Nothing is overwritten silently; the audit entry carries before/after hashes, not the values.
 */
export default defineService<In, any>(
  {
    code: "POE-ID-011",
    name: "Support authorised correction of identity information",
    roles: ["student", "registrar", "programme_coordinator", "institution_admin", "system_admin"],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const col = C2.identity;
    const now = ctx.now().toISOString();
    const reg = ctx.actor.roles.some((r) => ["registrar", "institution_admin"].includes(r));
    if (i.op === "list") {
      const rows = rt.store
        .list<Correction>(
          col,
          (c) =>
            (!i.personId || c.personId === i.personId) &&
            (!i.status || c.status === i.status) &&
            (reg || c.personId === ctx.actor.id),
        )
        .map((x) => x.doc)
        .sort((a, b) => b.requestedAt.localeCompare(a.requestedAt));
      return { corrections: rows };
    }
    if (i.op === "request") {
      const person = rt.store.get<PersonDoc & { dateOfBirth?: string }>(C.person, i.personId);
      if (!person) throw notFound("person not found in the directory");
      if (!reg && person.id !== ctx.actor.id)
        throw forbidden("you can only request corrections to your own record");
      ensure(
        FORMAT[i.field].test(i.newValue.trim()),
        `the new ${i.field} is not in a valid format`,
      );
      ensure(i.reason.trim().length >= 10, "explain why the record is wrong");
      const old = (person as any)[i.field] ?? null;
      ensure(old !== i.newValue.trim(), "that is already the recorded value");
      const strict = ["name", "registrationNo", "dateOfBirth"].includes(i.field);
      if (strict)
        ensure(
          !!i.supportingDocId?.trim(),
          "attach a supporting document (ID, certificate or registrar record)",
        );
      if (i.field === "registrationNo") {
        const clash = rt.store.list<PersonDoc>(
          C.person,
          (p) =>
            p.registrationNo?.toLowerCase() === i.newValue.trim().toLowerCase() &&
            p.id !== person.id,
        )[0];
        if (clash) throw conflict("that registration number belongs to another person");
      }
      if (
        rt.store.list<Correction>(
          col,
          (c) => c.personId === person.id && c.field === i.field && c.status === "pending",
        ).length
      )
        throw conflict("a correction for this field is already pending");
      const id = `IC-${String(rt.store.nextSeq("idcorr.seq")).padStart(5, "0")}`;
      let c: Correction = {
        id,
        personId: person.id,
        field: i.field,
        oldValue: old,
        newValue: i.newValue.trim(),
        reason: i.reason.trim(),
        supportingDocId: i.supportingDocId,
        requestedBy: ctx.actor.id,
        requestedAt: now,
        status: "pending",
      };
      rt.store.put(col, id, c);
      if (!strict && person.id === ctx.actor.id) {
        rt.store.put(C.person, person.id, { ...person, [i.field]: c.newValue });
        c = {
          ...c,
          status: "applied",
          appliedAt: now,
          decidedBy: ctx.actor.id,
          decidedAt: now,
          decisionNote: "self-service contact change",
        };
        rt.store.put(col, id, c);
        rt.audit({
          actor: ctx.actor.id,
          action: "identity.contact_changed",
          entity: "person",
          entityId: person.id,
          data: { field: i.field },
        });
      } else
        rt.bus.publish("identity.correction_requested", {
          id,
          personId: person.id,
          field: i.field,
        });
      return { correction: c };
    }
    ensure(reg, "only the registrar or an institution administrator decides identity corrections");
    const c = rt.store.get<Correction>(col, i.id);
    if (!c) throw notFound("correction not found");
    if (c.status !== "pending") throw conflict(`correction is ${c.status}`);
    if (c.requestedBy === ctx.actor.id) throw forbidden("you cannot decide your own request");
    ensure(i.note.trim().length >= 5, "record your decision note");
    if (!i.approve) {
      rt.store.put(col, c.id, {
        ...c,
        status: "rejected",
        decidedBy: ctx.actor.id,
        decidedAt: now,
        decisionNote: i.note.trim(),
      });
      rt.audit({
        actor: ctx.actor.id,
        action: "identity.correction_rejected",
        entity: "person",
        entityId: c.personId,
        data: { id: c.id, field: c.field },
      });
      return { status: "rejected" };
    }
    const person = rt.store.get<PersonDoc>(C.person, c.personId);
    if (!person) throw notFound("person not found");
    const sha = (s: string | null) =>
      createHash("sha256").update(String(s)).digest("hex").slice(0, 12);
    let portfolios = 0;
    rt.store.transaction((tx) => {
      tx.put(C.person, person.id, { ...person, [c.field]: c.newValue });
      if (c.field === "registrationNo")
        for (const p of tx.list<PortfolioDoc>(C.portfolio, (x) => x.learnerId === person.id)) {
          tx.put(C.portfolio, p.id, { ...p.doc, registrationNo: c.newValue });
          portfolios++;
        }
      tx.put(col, c.id, {
        ...c,
        status: "applied",
        decidedBy: ctx.actor.id,
        decidedAt: now,
        appliedAt: now,
        decisionNote: i.note.trim(),
      });
    });
    rt.audit({
      actor: ctx.actor.id,
      action: "identity.correction_applied",
      entity: "person",
      entityId: person.id,
      data: {
        id: c.id,
        field: c.field,
        before: sha(c.oldValue),
        after: sha(c.newValue),
        portfolios,
      },
    });
    rt.bus.publish("identity.corrected", {
      personId: person.id,
      userId: person.id,
      field: c.field,
    });
    return { status: "applied", portfoliosUpdated: portfolios };
  },
);
