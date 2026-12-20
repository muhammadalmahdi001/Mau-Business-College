import { conflict, forbidden, invalid } from "../../core/service";
import { C, C2 } from "../../runtime/collections";
import type { PersonDoc } from "../../runtime/domain";
import { clock, isoDay, requireRole, type Ctx } from "../dash-kit";
import { F4B, calc, dateOf, need, nextId, str, svc, type RplDoc } from "./store";

/* ------------------------------------------------------------------------------------------------
 * Recognition of prior learning, learner side. A learner declares which units they want recognised,
 * lists their work experience with a referee for each, and attaches evidence they already hold.
 * Eligibility comes from POE-RPL-016, the workflow from POE-RPL-001, gaps from POE-RPL-008.
 * ---------------------------------------------------------------------------------------------- */

const MIN_MONTHS = 12;
const STAGES: RplDoc["status"][] = [
  "declared",
  "evidence_gathering",
  "evidence_review",
  "assessment",
  "recommendation",
  "decided",
  "closed",
];

export const rplOf = (c: Ctx, learnerId = c.actor.id): RplDoc | null =>
  c.app.store.list<RplDoc>(F4B.rpl, (d) => d.learnerId === learnerId).map((x) => x.doc)[0] ?? null;

const monthsBetween = (from: string, to: string): number =>
  Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / (30.44 * 86_400_000)));

export function experienceMonths(r: RplDoc, today: string): number {
  return r.experiences.reduce((n, e) => n + monthsBetween(e.from, e.to ?? today), 0);
}

async function eligibility(c: Ctx, r: RplDoc, today: string) {
  const person = c.app.store.get<PersonDoc>(C.person, r.learnerId);
  const units = r.targetUnitIds.map(
    (id) => c.app.store.get<{ code: string }>(C2.units, id)?.code ?? id,
  );
  return calc(c, "POE-RPL-016", {
    rules: { minWorkExperienceMonths: MIN_MONTHS, requiresIdentityVerification: true },
    candidate: {
      workExperienceMonths: experienceMonths(r, today),
      identityVerified: !!person?.registrationNo,
    },
    target: { qualificationId: "Q1", unitCodes: units },
    policyRef: "RPL-POLICY-1",
  });
}

export async function rplOverview(c: Ctx) {
  requireRole(c, "student");
  const today = isoDay(clock(c));
  const units = c.app.store
    .list<{ id: string; code: string; title: string }>(C2.units)
    .map((u) => u.doc);
  const r = rplOf(c);
  if (!r) return { claim: null, units, minMonths: MIN_MONTHS, stages: STAGES };
  const elig = await eligibility(c, r, today);
  const criteria = c.app.store
    .list<any>(C2.criteria, (x) => r.targetUnitIds.includes(x.unitId))
    .map((x) => x.doc);
  const evidence = r.evidenceIds.map((id) => c.app.store.get<any>(C.evidence, id)).filter(Boolean);
  const gaps = await calc(c, "POE-RPL-008", {
    criteria: criteria.map((x: any) => ({
      id: x.id,
      unitId: x.unitId,
      code: x.code,
      text: x.text,
      required: x.mandatory !== false,
    })),
    evidence,
    verifiedEvidenceIds: evidence.filter((e: any) => e.status === "accepted").map((e: any) => e.id),
  }).catch(() => ({ gaps: [], supplementaryActions: [] }));
  const months = experienceMonths(r, today);
  return {
    claim: {
      id: r.id,
      status: r.status,
      stageIndex: STAGES.indexOf(r.status),
      createdAt: r.createdAt,
      units: r.targetUnitIds.map((id) => ({
        id,
        ...(units.find((u) => u.id === id) ?? { code: id, title: id }),
      })),
      log: [...r.log].reverse().slice(0, 12),
    },
    eligibility: { eligible: elig.eligible, reasons: elig.reasons, months, needed: MIN_MONTHS },
    experiences: r.experiences,
    evidence: evidence.map((e: any) => ({
      id: e.id,
      title: e.title,
      status: e.status,
      criterionIds: e.criterionIds ?? [],
    })),
    gaps: gaps.gaps.map((g: any) => ({
      criterionId: g.criterionId,
      code: g.code,
      gapType: g.gapType,
    })),
    suggested: gaps.supplementaryActions,
    criteriaTotal: criteria.length,
    criteriaCovered: criteria.length - gaps.gaps.length,
    units,
    minMonths: MIN_MONTHS,
    stages: STAGES,
  };
}

export async function declareRpl(c: Ctx, body: any) {
  requireRole(c, "student");
  if (rplOf(c)) throw conflict("You already have an RPL claim. Open it to carry on.");
  const ids: string[] = Array.isArray(body?.unitIds) ? body.unitIds.map(String) : [];
  if (!ids.length) throw invalid("Pick at least one unit to ask for recognition");
  for (const id of ids) need(c.app.store.get(C2.units, id), "One of the units you chose");
  const id = nextId(c, "RPL");
  const doc: RplDoc = {
    id,
    learnerId: c.actor.id,
    status: "declared",
    log: [{ at: clock(c).toISOString(), by: c.actor.id, to: "declared" }],
    targetUnitIds: ids,
    experiences: [],
    evidenceIds: [],
    createdAt: clock(c).toISOString(),
  };
  c.app.store.put(F4B.rpl, id, doc);
  c.app.rt.audit({ actor: c.actor.id, action: "rpl.declare", entity: "rpl", entityId: id });
  return { id };
}

export async function addExperience(c: Ctx, body: any) {
  requireRole(c, "student");
  const r = need(rplOf(c), "Your RPL claim");
  if (STAGES.indexOf(r.status) > 1)
    throw conflict(
      "Your claim is already with an assessor, so experience can no longer be added here.",
    );
  const from = dateOf(body?.from, "The start date");
  const to = body?.to ? dateOf(body.to, "The end date") : undefined;
  if (to && to < from) throw invalid("The end date is before the start date");
  if (from > isoDay(clock(c))) throw invalid("The start date is in the future");
  const e = {
    id: nextId(c, "EXP"),
    employer: str(body?.employer, "The employer", 2, 120),
    role: str(body?.role, "Your role", 2, 120),
    from,
    to,
    refereeName: str(body?.refereeName, "The referee name", 3, 120),
    refereeContact: str(body?.refereeContact, "The referee contact", 5, 120),
    refereeConfirmed: false,
  };
  const check = await calc(c, "POE-RPL-004", {
    experiences: [...r.experiences, e].map((x) => ({
      employer: x.employer,
      role: x.role,
      from: x.from,
      to: x.to,
      referee: { name: x.refereeName, contact: x.refereeContact, confirmed: x.refereeConfirmed },
    })),
    asOf: isoDay(clock(c)),
  });
  const hard = check.problems.filter((p: string) => !/referee|unverified|not confirmed/i.test(p));
  if (hard.length) throw invalid(`That experience cannot be added: ${hard.join("; ")}`);
  c.app.store.put(F4B.rpl, r.id, { ...r, experiences: [...r.experiences, e] });
  c.app.rt.audit({
    actor: c.actor.id,
    action: "rpl.experience.add",
    entity: "rpl",
    entityId: r.id,
  });
  return { id: e.id };
}

export function removeExperience(c: Ctx, expId: string) {
  requireRole(c, "student");
  const r = need(rplOf(c), "Your RPL claim");
  if (STAGES.indexOf(r.status) > 1) throw conflict("Your claim is already with an assessor.");
  if (!r.experiences.some((e) => e.id === expId)) throw need(null, "That experience");
  c.app.store.put(F4B.rpl, r.id, {
    ...r,
    experiences: r.experiences.filter((e) => e.id !== expId),
  });
  return { ok: true };
}

export function attachEvidence(c: Ctx, body: any) {
  requireRole(c, "student");
  const r = need(rplOf(c), "Your RPL claim");
  const ids: string[] = Array.isArray(body?.evidenceIds) ? body.evidenceIds.map(String) : [];
  if (!ids.length) throw invalid("Choose at least one piece of evidence");
  for (const id of ids) {
    const e = c.app.store.get<{ learnerId: string }>(C.evidence, id);
    if (!e) throw invalid("One of the pieces of evidence was not found");
    if (e.learnerId !== c.actor.id) throw forbidden("that evidence belongs to someone else");
  }
  const merged = [...new Set([...r.evidenceIds, ...ids])];
  c.app.store.put(F4B.rpl, r.id, { ...r, evidenceIds: merged });
  c.app.rt.audit({
    actor: c.actor.id,
    action: "rpl.evidence.attach",
    entity: "rpl",
    entityId: r.id,
    data: { count: ids.length },
  });
  return { attached: merged.length };
}

export function detachEvidence(c: Ctx, evidenceId: string) {
  requireRole(c, "student");
  const r = need(rplOf(c), "Your RPL claim");
  if (STAGES.indexOf(r.status) > 1) throw conflict("Your claim is already with an assessor.");
  c.app.store.put(F4B.rpl, r.id, {
    ...r,
    evidenceIds: r.evidenceIds.filter((e) => e !== evidenceId),
  });
  return { ok: true };
}

/** The learner can move their own claim from declared to evidence gathering, and hand it over for review. Later steps belong to the assessor. */
export async function advanceRpl(c: Ctx, body: any) {
  requireRole(c, "student");
  const r = need(rplOf(c), "Your RPL claim");
  const to = String(body?.to ?? "") as RplDoc["status"];
  if (!["evidence_gathering", "evidence_review"].includes(to))
    throw forbidden("only your assessor can take the claim further");
  const elig = await eligibility(c, r, isoDay(clock(c)));
  if (r.status === "declared" && !elig.eligible)
    throw invalid(`You are not eligible yet: ${elig.reasons.join("; ")}`);
  if (to === "evidence_review" && r.evidenceIds.length === 0)
    throw invalid("Attach at least one piece of evidence before handing over for review");
  const next: RplDoc = await svc(c, "POE-RPL-001", {
    rpl: { status: r.status, learnerId: r.learnerId, assessorId: r.assessorId, log: r.log },
    to,
    eligibilityPassed: elig.eligible,
  });
  c.app.store.put(F4B.rpl, r.id, { ...r, status: next.status, log: next.log });
  c.app.rt.audit({
    actor: c.actor.id,
    action: "rpl.advance",
    entity: "rpl",
    entityId: r.id,
    data: { to },
  });
  return { status: next.status };
}
