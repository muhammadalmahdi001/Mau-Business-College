import type { Actor, Role } from "../../core/types";
import { C } from "../../runtime/collections";
import type { EvidenceDoc, PortfolioDoc } from "../../runtime/domain";
import type { Runtime } from "../../runtime/types";
import { scoreChecklist, type Checklist, type ChecklistScore } from "./consumers";
import { SettingsError } from "./types";
import type { SettingsService } from "./service";

export const CHECKS_COL = "quality.checks";
const CHECKERS: Role[] = [
  "internal_assessor",
  "rpl_assessor",
  "external_assessor",
  "internal_verifier",
  "external_verifier",
  "programme_coordinator",
  "qa_officer",
];

export interface QualityCheck {
  id: string;
  evidenceId: string;
  portfolioId: string;
  seq: number;
  checklistVersionId: string;
  checklistHash: string;
  answers: Record<string, "yes" | "no" | "na">;
  notes: Record<string, string>;
  score: ChecklistScore;
  passed: boolean;
  by: string;
  at: string;
  supersedesId?: string;
}

/**
 * Records an assessor's answers to the evidence-quality checklist in force, and scores them. Checks are append-only: a second check
 * of the same evidence is a new record that supersedes the first, so the history of what was concluded and when is never rewritten.
 * Each record keeps the checklist version it used, so a later change to the checklist does not change what an old check meant.
 */
export class QualityService {
  constructor(
    private rt: Runtime,
    private settings: SettingsService,
  ) {}

  private evidence(id: string): { e: EvidenceDoc; p: PortfolioDoc } {
    const e = this.rt.store.get<EvidenceDoc>(C.evidence, id);
    if (!e) throw new SettingsError("NOT_FOUND", "that evidence does not exist");
    const p = this.rt.store.get<PortfolioDoc>(C.portfolio, e.portfolioId);
    if (!p) throw new SettingsError("NOT_FOUND", "the portfolio for that evidence does not exist");
    return { e, p };
  }
  private canCheck(actor: Actor, p: PortfolioDoc) {
    if (!actor.roles.some((r) => CHECKERS.includes(r)))
      throw new SettingsError("FORBIDDEN", "your role cannot record evidence-quality checks");
    // An assessor checks work they are assigned to; verifiers, coordinators and QA officers may check any sampled or reviewed work.
    const broad = actor.roles.some((r) =>
      ["internal_verifier", "external_verifier", "programme_coordinator", "qa_officer"].includes(r),
    );
    if (!broad && p.assessorId !== actor.id)
      throw new SettingsError(
        "FORBIDDEN",
        "you can only check evidence in portfolios assigned to you",
      );
    if (p.learnerId === actor.id)
      throw new SettingsError("FOUR_EYES", "you cannot check your own evidence");
  }

  /** The checklist for this evidence's programme, or null when the college has not set one up. */
  checklistFor(p: PortfolioDoc) {
    return this.settings.resolve<Checklist>("evidence_checklist", p.programmeId ?? "*");
  }

  history(evidenceId: string): QualityCheck[] {
    return this.rt.store
      .list<QualityCheck>(CHECKS_COL, (c) => c.evidenceId === evidenceId)
      .map((x) => x.doc)
      .sort((a, b) => b.seq - a.seq);
  }

  view(actor: Actor, evidenceId: string) {
    const { e, p } = this.evidence(evidenceId);
    this.canCheck(actor, p);
    const list = this.checklistFor(p);
    const hist = this.history(evidenceId);
    const latest = hist[0] ?? null;
    const stale = !!(latest && list && latest.checklistVersionId !== list.versionId);
    return {
      evidence: { id: e.id, title: e.title, kind: e.kind, status: e.status },
      configured: !!list,
      checklist: list
        ? {
            versionId: list.versionId,
            version: list.version,
            passMarkPct: list.content.passMarkPct,
            items: list.content.items,
          }
        : null,
      latest,
      history: hist.slice(0, 10),
      stale,
    };
  }

  record(
    actor: Actor,
    evidenceId: string,
    input: { answers: Record<string, unknown>; notes?: Record<string, unknown> },
  ): QualityCheck {
    const { e, p } = this.evidence(evidenceId);
    this.canCheck(actor, p);
    const list = this.checklistFor(p);
    if (!list)
      throw new SettingsError(
        "STATE",
        "no evidence-quality checklist is in force for this programme; ask your QA officer to set one up",
      );
    if (["draft", "withdrawn"].includes(e.status))
      throw new SettingsError("STATE", `evidence that is ${e.status} cannot be checked`);
    const score = scoreChecklist(list.content, input.answers ?? {});
    if (score.unanswered.length || score.invalid.length)
      throw new SettingsError("INVALID", "answer every question before saving", [
        ...score.invalid,
        ...(score.unanswered.length ? [`not answered: ${score.unanswered.join(", ")}`] : []),
      ]);
    const notes: Record<string, string> = {};
    for (const [k, v] of Object.entries(input.notes ?? {}))
      if (typeof v === "string" && v.trim()) notes[k] = v.trim().slice(0, 500);
    // A "no" needs a reason: a failed question with no explanation cannot be acted on by the learner or defended at verification.
    const bare = list.content.items
      .filter((i) => input.answers[i.id] === "no" && !notes[i.id])
      .map((i) => i.id);
    if (bare.length)
      throw new SettingsError(
        "INVALID",
        'explain each "no" answer so the learner knows what to fix',
        bare.map((id) => `${id}: add a note`),
      );
    const prev = this.history(evidenceId)[0];
    const seq = (prev?.seq ?? 0) + 1;
    const id = `QC-${evidenceId}-${seq}`;
    const doc: QualityCheck = {
      id,
      evidenceId,
      portfolioId: p.id,
      seq,
      checklistVersionId: list.versionId,
      checklistHash: list.contentHash,
      answers: input.answers as QualityCheck["answers"],
      notes,
      score,
      passed: score.passed,
      by: actor.id,
      at: this.rt.clock().toISOString(),
      supersedesId: prev?.id,
    };
    this.rt.store.put(CHECKS_COL, id, doc);
    this.rt.audit({
      actor: actor.id,
      action: "quality.checked",
      entity: "evidence",
      entityId: evidenceId,
      data: {
        checkId: id,
        passed: doc.passed,
        scorePct: score.scorePct,
        checklist: list.versionId,
      },
    });
    this.rt.bus.publish(
      "quality.checked",
      {
        evidenceId,
        portfolioId: p.id,
        learnerId: p.learnerId,
        passed: doc.passed,
        scorePct: score.scorePct,
      },
      { actor: actor.id, entity: { kind: "evidence", id: evidenceId } },
    );
    return doc;
  }

  /** Evidence waiting for a check (no check yet, or the last one used an older checklist) among the assessor's own portfolios. */
  queue(actor: Actor) {
    if (!actor.roles.some((r) => CHECKERS.includes(r)))
      throw new SettingsError("FORBIDDEN", "your role cannot record evidence-quality checks");
    const broad = actor.roles.some((r) =>
      ["internal_verifier", "external_verifier", "programme_coordinator", "qa_officer"].includes(r),
    );
    const ports = new Map(
      this.rt.store
        .list<PortfolioDoc>(C.portfolio, (p) => broad || p.assessorId === actor.id)
        .map((x) => [x.id, x.doc] as const),
    );
    const rows: Array<{
      evidenceId: string;
      title: string;
      portfolioId: string;
      status: string;
      reason: "never_checked" | "older_checklist" | "failed";
    }> = [];
    for (const { doc: e } of this.rt.store.list<EvidenceDoc>(
      C.evidence,
      (x) => ports.has(x.portfolioId) && ["submitted", "accepted", "returned"].includes(x.status),
    )) {
      const p = ports.get(e.portfolioId)!;
      const list = this.checklistFor(p);
      if (!list) continue;
      const last = this.history(e.id)[0];
      const reason = !last
        ? "never_checked"
        : last.checklistVersionId !== list.versionId
          ? "older_checklist"
          : !last.passed
            ? "failed"
            : null;
      if (reason)
        rows.push({
          evidenceId: e.id,
          title: e.title,
          portfolioId: p.id,
          status: e.status,
          reason,
        });
    }
    return { rows: rows.slice(0, 200), total: rows.length };
  }
}
