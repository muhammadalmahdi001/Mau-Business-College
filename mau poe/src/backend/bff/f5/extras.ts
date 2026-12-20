import { forbidden } from "../../core/service";
import { dispatch, type Ctx, type RouteModule } from "../dash-kit";
import { personasFor } from "../personas";
import { F5, X, type RecDoc } from "./kit";

/* ------------------------------------------------------------------------------------------------
 * Backend pieces that the task screens need beyond running a rule: reading back the lasting records that tasks wrote.
 * Declarations, extensions, tool versions, interviews and the like are stored by the task that created them; these
 * routes let the same screens list them. A learner sees only records about themselves; staff see what their role may.
 * ---------------------------------------------------------------------------------------------- */

/** What each kind of record is called on screen. Kinds not listed here are internal and never shown. */
import { RECORD_NOTE_LABELS } from "./records-on-save";
export const RECORD_LABELS: Record<string, string> = {
  ...RECORD_NOTE_LABELS,
  coi: "Conflict declaration",
  declaration: "Assessor declaration",
  interview: "Assessment interview",
  annotation: "Annotation",
  "more-evidence": "Request for more evidence",
  clarification: "Clarification question",
  extension: "Deadline extension",
  "extension-log": "Extension history",
  exception: "Submission exception",
  tool: "Assessment tool",
  "tool-validation": "Tool validation",
  plan: "Assessment plan",
  observation: "Observation",
  "cont-event": "Assessment event",
  "verifier-assignment": "Verifier assignment",
  "verification-plan": "Verification plan",
  "verification-sample": "Verification sample",
  meeting: "Standardisation meeting",
  "verifier-declaration": "Verifier declaration",
  "workplace-signoff": "Workplace sign-off",
  "visit-report": "Workplace visit report",
  "rpl-declaration": "Prior-learning declaration",
  "placement-link": "Evidence linked to a placement",
  dsr: "Personal-data request",
  "privacy-incident": "Privacy incident",
  "notif-prefs": "Notification preferences",
  "candidate-no": "Candidate number",
  assembly: "Portfolio assembly version",
  "folio-template": "Folio template",
  vocab: "Outcome words",
  "reg.qualification": "Qualification",
  "reg.programme": "Curriculum version",
  concern: "Authenticity concern",
  authenticity: "Authenticity check",
  "identity-check": "Identity check",
  rejection: "Rejection reason",
  "flag-override": "Flag override",
  followup: "Follow-up demonstration",
  "vbl-kind": "Approved lab activity kind",
};

export interface RecordRow {
  id: string;
  kind: string;
  label: string;
  key: string;
  by: string;
  at: string;
  summary: string;
}

/** One short line describing a record, built from its own fields so no private detail is shown twice. */
export function summarise(r: RecDoc): string {
  const d = r.doc as Record<string, unknown>;
  const pick = (k: string): string | null =>
    typeof d[k] === "string" || typeof d[k] === "number" ? String(d[k]) : null;
  const parts = [
    pick("title") ?? pick("code"),
    pick("status"),
    pick("portfolioId") ?? pick("learnerId") ?? pick("evidenceId"),
    pick("dueOn") ?? pick("newDue") ?? pick("heldOn") ?? pick("declaredOn"),
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : r.key;
}

/**
 * Records a person may read. A learner sees records they wrote, and records of the few kinds meant for learners that name them.
 * Records of kinds that are private to their author (notification preferences, identity checks, privacy incidents) are never shown to anyone else.
 */
/** The only staff-written kinds a learner may read about themselves: things asked of them or decided for them. */
const LEARNER_FACING = new Set([
  "clarification",
  "more-evidence",
  "extension",
  "exception",
  "followup",
  "rejection",
]);

const AUTHOR_ONLY = new Set([
  "notif-prefs",
  "identity-check",
  "privacy-incident",
  "dsr",
  "verifier-declaration",
  "coi",
]);

export function listRecords(
  c: Ctx,
  kind: string | null,
  limit = 40,
): { rows: RecordRow[]; kinds: Array<{ kind: string; label: string; count: number }> } {
  const x = new X(c);
  const learner = personasFor(c.actor)[0] === "learner";
  const admin = personasFor(c.actor).includes("admin");
  const visible = c.app.store
    .list<RecDoc>(F5.rec, (r) => r.kind in RECORD_LABELS)
    .map((r) => r.doc)
    .filter((r) => {
      if (
        AUTHOR_ONLY.has(r.kind) &&
        r.by !== c.actor.id &&
        !(admin && r.kind !== "notif-prefs" && r.kind !== "identity-check")
      )
        return false;
      if (!learner) return true;
      const d = r.doc as Record<string, unknown>;
      if (r.by === c.actor.id) return true;
      const about =
        d.learnerId === c.actor.id ||
        d.candidateId === c.actor.id ||
        String(r.key).startsWith(`${c.actor.id}:`);
      return LEARNER_FACING.has(r.kind) && about;
    });
  const counts = new Map<string, number>();
  for (const r of visible) counts.set(r.kind, (counts.get(r.kind) ?? 0) + 1);
  const rows = visible
    .filter((r) => !kind || r.kind === kind)
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, limit)
    .map((r) => ({
      id: r.id,
      kind: r.kind,
      label: RECORD_LABELS[r.kind],
      key: r.key,
      by: x.nameOf(r.by),
      at: r.at,
      summary: summarise(r),
    }));
  return {
    rows,
    kinds: [...counts]
      .map(([k, n]) => ({ kind: k, label: RECORD_LABELS[k], count: n }))
      .sort((a, b) => a.label.localeCompare(b.label)),
  };
}

export const routes: RouteModule = (input) =>
  dispatch(input, [
    [
      "GET",
      "/f5/records",
      ({ input: i }) => {
        const kind = i.query.get("kind");
        if (kind && !(kind in RECORD_LABELS))
          throw forbidden("that kind of record is not available");
        return listRecords(i.c, kind);
      },
    ],
  ]);
