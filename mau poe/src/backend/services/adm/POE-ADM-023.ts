import { defineService } from "../../core/service";
export default defineService<
  {
    portfolios: Array<{
      id: string;
      learnerId: string;
      state: string;
      curriculumVersion: string;
      unitCount: number;
      assessorId?: string;
    }>;
    evidence: Array<{
      id: string;
      portfolioId: string;
      status: string;
      criterionCount: number;
      hasHash: boolean;
      hasAlt?: boolean;
      isImage?: boolean;
    }>;
    knownCurriculumVersions: string[];
  },
  { issues: Array<{ kind: string; ids: string[] }>; healthScorePct: number }
>(
  {
    code: "POE-ADM-023",
    name: "Support data-quality diagnostics",
    roles: ["system_admin", "qa_officer", "institution_admin"],
  },
  ({ portfolios, evidence, knownCurriculumVersions }) => {
    const pids = new Set(portfolios.map((p) => p.id));
    const issues: Array<{ kind: string; ids: string[] }> = [];
    const add = (kind: string, ids: string[]) => ids.length && issues.push({ kind, ids });
    add(
      "portfolio_without_units",
      portfolios.filter((p) => p.unitCount === 0 && p.state !== "withdrawn").map((p) => p.id),
    );
    add(
      "unknown_curriculum_version",
      portfolios
        .filter((p) => !knownCurriculumVersions.includes(p.curriculumVersion))
        .map((p) => p.id),
    );
    add(
      "under_review_without_assessor",
      portfolios.filter((p) => p.state === "under_review" && !p.assessorId).map((p) => p.id),
    );
    add(
      "orphan_evidence",
      evidence.filter((e) => !pids.has(e.portfolioId)).map((e) => e.id),
    );
    add(
      "submitted_evidence_without_hash",
      evidence
        .filter((e) => ["submitted", "accepted"].includes(e.status) && !e.hasHash)
        .map((e) => e.id),
    );
    add(
      "submitted_evidence_unmapped",
      evidence
        .filter((e) => ["submitted", "accepted"].includes(e.status) && e.criterionCount === 0)
        .map((e) => e.id),
    );
    add(
      "image_without_alt_text",
      evidence.filter((e) => e.isImage && !e.hasAlt).map((e) => e.id),
    );
    const bad = new Set(issues.flatMap((i) => i.ids));
    const total = portfolios.length + evidence.length;
    return {
      issues,
      healthScorePct: total ? Math.round(((total - bad.size) / total) * 1000) / 10 : 100,
    };
  },
);
