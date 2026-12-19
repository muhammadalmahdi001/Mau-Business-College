// PRD-PRT-01 / INT-137: runnable stand-in for the MAU main portal. It speaks the REAL contracts and the REAL signatures:
//   * portal-issued sign-in assertions (same shape VBL's own /integration/v1/sso verifies)
//   * HMAC-signed events to POST /api/v1/integration/events with source "portal"
//   * the portal's authority data: programmes, cohorts, units (incl. lab mapping), competency codes, timetable, official grades,
//     account lifecycle (suspend / close / reactivate)
// The portal team can run the whole flow against a gateway with no real portal; the platform's own tests use this same class.
import { signBody } from "../../shared/utilities/sig.mjs";
import { issuePortalAssertion } from "../../integration/portal/portal-sso.mjs";
import { randomBytes } from "node:crypto";

const rid = (p) => `${p}-${Date.now()}-${randomBytes(4).toString("hex")}`;
export class PortalSim {
  constructor({
    gatewayUrl,
    eventSecret,
    ssoSecret,
    institution = "DEMO",
    fetchFn = fetch,
    now = () => new Date(),
  }) {
    Object.assign(this, {
      gatewayUrl: gatewayUrl.replace(/\/$/, ""),
      eventSecret,
      ssoSecret,
      institution,
      f: fetchFn,
      now,
    });
  }

  // ---- sign-in -----------------------------------------------------------------------------------------------------------------------
  assertion({ studentId, trainerId, registrationNumber, ttlSec = 300, nonce = rid("n") }) {
    return issuePortalAssertion(
      {
        expiresAt: Math.floor(this.now().getTime() / 1000) + ttlSec,
        nonce,
        ...(studentId
          ? { portalStudentId: studentId, ...(registrationNumber ? { registrationNumber } : {}) }
          : { portalTrainerId: trainerId }),
      },
      this.ssoSecret,
    );
  }
  async signIn(subject) {
    const r = await this.f(`${this.gatewayUrl}/api/v1/integration/auth/portal-sso`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ assertion: this.assertion(subject) }),
    });
    return { status: r.status, body: await r.json().catch(() => null) };
  }

  // ---- events ------------------------------------------------------------------------------------------------------------------------
  envelope(type, data, o = {}) {
    return {
      event_id: o.id || rid("portal"),
      type,
      version: "v1",
      source: "portal",
      occurred_at: (o.at || this.now()).toISOString(),
      institution_code: o.institution || this.institution,
      data,
    };
  }
  signed(env, ts) {
    const body = JSON.stringify(env),
      s = signBody(this.eventSecret, body, ts);
    return {
      body,
      headers: {
        "Content-Type": "application/json",
        "X-Mau-Source": "portal",
        "X-Mau-Timestamp": s.timestamp,
        "X-Mau-Signature": s.signature,
      },
    };
  }
  async publish(type, data, o = {}) {
    const { body, headers } = this.signed(this.envelope(type, data, o), o.ts);
    const r = await this.f(`${this.gatewayUrl}/api/v1/integration/events`, {
      method: "POST",
      headers,
      body,
    });
    return { status: r.status, body: await r.json().catch(() => null) };
  }

  programme(code, title, cohortCodes = []) {
    return this.publish("programme.reference", { code, title, cohort_codes: cohortCodes });
  }
  cohort(code, programmeCode, startsOn, title) {
    return this.publish("cohort.reference", {
      code,
      title,
      programme_code: programmeCode,
      starts_on: startsOn,
    });
  }
  unit(u) {
    return this.publish("unit.reference", {
      code: u.code,
      title: u.title,
      programme_code: u.programme,
      labs: u.labs,
      ...(u.lab_features ? { lab_features: u.lab_features } : {}),
    });
  }
  async loadUnits(units) {
    const out = [];
    for (const u of units) out.push({ code: u.code, ...(await this.unit(u)) });
    return out;
  } // PRD-PRT-05
  competency(portalCode, sourceSystem, sourceCode, title, unitCode) {
    return this.publish("competency.reference", {
      competency_ref: { code: portalCode, title, ...(unitCode ? { unit_code: unitCode } : {}) },
      source_system: sourceSystem,
      source_code: sourceCode,
    });
  }
  timetable(t) {
    return this.publish("timetable.event", t);
  }
  officialGrade({
    unifiedId,
    sourceAssessmentId,
    unitRef,
    score,
    maxScore,
    outcome = "pass",
    resultKind = "summative",
    assessorUnifiedId,
  }) {
    return this.publish("assessment.result", {
      unified_id: unifiedId,
      source_assessment_id: sourceAssessmentId,
      result_kind: resultKind,
      official: true,
      ...(unitRef ? { unit_ref: unitRef } : {}),
      ...(score !== undefined ? { score, max_score: maxScore } : {}),
      outcome,
      decided_at: this.now().toISOString(),
      ...(assessorUnifiedId ? { assessor_unified_id: assessorUnifiedId } : {}),
    });
  }
  lifecycle(unifiedId, status, extra = {}) {
    return this.publish("identity.provisioned", {
      unified_id: unifiedId,
      role: extra.role || "student",
      account_status: status,
      ...(extra.portalUserId ? { portal_user_id: extra.portalUserId } : {}),
    });
  } // PRD-PRT-07
  suspend(unifiedId) {
    return this.lifecycle(unifiedId, "suspended");
  }
  reactivate(unifiedId) {
    return this.lifecycle(unifiedId, "active");
  }
  close(unifiedId) {
    return this.lifecycle(unifiedId, "closed");
  }

  // The whole portal-side rehearsal in one call; every step's status is returned so a portal team can see exactly what the gateway said.
  async scenario({ unifiedId, programme = "SIM-PROG", cohort = "SIM-COHORT-1", unit = "SIM-U1" }) {
    const steps = [],
      step = async (name, p) => {
        const r = await p;
        steps.push({
          step: name,
          status: r.status,
          ok: r.status >= 200 && r.status < 300,
          detail: r.body?.error || undefined,
        });
        return r;
      };
    await step("programme.reference", this.programme(programme, "Simulated programme", [cohort]));
    await step(
      "cohort.reference",
      this.cohort(cohort, programme, "2026-01-12", "Simulated cohort"),
    );
    await step(
      "unit.reference",
      this.unit({ code: unit, title: "Simulated unit", programme, labs: ["vbl", "vtl"] }),
    );
    await step(
      "timetable.event",
      this.timetable({
        timetable_id: rid("tt"),
        title: "Practical session",
        starts_at: "2026-02-02T08:00:00Z",
        ends_at: "2026-02-02T10:00:00Z",
        cohort_id: cohort,
        unit_ref: unit,
        lab: "vtl",
        status: "scheduled",
      }),
    );
    if (unifiedId)
      await step(
        "assessment.result (official)",
        this.officialGrade({
          unifiedId,
          sourceAssessmentId: rid("grade"),
          unitRef: unit,
          score: 72,
          maxScore: 100,
        }),
      );
    return { ok: steps.every((s) => s.ok), steps };
  }
}
