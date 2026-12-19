import { FormEvent, useEffect, useState } from "react";
import { EmptyState } from "../../components/portal/StateViews";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection, Badge } from "../../components/portal/Primitives";
import { openEvidenceFile, uploadEvidenceFile, apiFetch, useCurrentUserName } from "../../lib/api";

const links = [
  { to: "/student/dashboard", label: "Dashboard" },
  { to: "/student/profile", label: "My Profile" },
  { to: "/student/id-card", label: "Digital ID" },
  { to: "/student/roadmap", label: "Programme Roadmap" },
  { to: "/student/courses", label: "My Courses" },
  { to: "/student/assignments", label: "Assignment Centre" },
  { to: "/student/exams", label: "Assessment Centre" },
  { to: "/student/alerts", label: "Academic Alerts" },
  { to: "/student/notebook", label: "Knowledge Notebook" },
  { to: "/student/portfolio", label: "Digital Portfolio" },
  { to: "/student/advisor", label: "AI Study Advisor" },
  { to: "/student/letters", label: "Official Letters" },
  { to: "/student/receipts", label: "Payment Receipts" },
  { to: "/student/research", label: "Research Workspace" },
  { to: "/student/messages", label: "Messages & Office Hours" },
  { to: "/student/forums", label: "Discussion Forums" },
  { to: "/student/timetable", label: "Timetable" },
  { to: "/student/attendance", label: "Attendance" },
  { to: "/student/achievements", label: "Achievements" },
  { to: "/student/library", label: "Digital Library" },
  { to: "/student/tutor", label: "AI Tutor" },
  { to: "/student/career", label: "Career Services" },
  { to: "/student/job-matches", label: "Job Matches" },
  { to: "/student/simulation", label: "Business Simulation Lab" },
  { to: "/student/virtual-lab", label: "Virtual Business Lab" },
  { to: "/student/viva", label: "AI Viva Practice" },
  { to: "/student/passport", label: "Competency Passport" },
  { to: "/student/grades", label: "Grades & Transcript" },
  { to: "/student/appeals", label: "Appeals" },
  { to: "/student/fees", label: "Fees" },
  { to: "/student/attachment", label: "Industrial Attachment" },
  { to: "/student/graduation", label: "Graduation Status" },
  { to: "/student/wellbeing", label: "Counselling & Support" },
  { to: "/student/events", label: "Clubs & Events" },
  { to: "/student/support", label: "Support" },
  { to: "/student/accessibility", label: "Accessibility Settings" },
  { to: "/student/credit-transfer", label: "Credit Transfer" },
  { to: "/student/tutor-sessions", label: "Tutor Session History" },
];

type Record_ = {
  id: string;
  level: string;
  evidenceSummary: string | null;
  assessmentScore: number | null;
  trainerVerifiedById: string | null;
  industryVerifiedByEmployerId: string | null;
  competency: { name: string };
};

type Gap = { competencyId: string; name: string; description: string | null; status: string };
type GapResponse = { totalCompetencies: number; achievedCount: number; gaps: Gap[] };
type Evidence = {
  id: string;
  description: string;
  evidenceUrl: string | null;
  status: string;
  reviewNote: string | null;
  competency: { name: string };
  files?: { assetId: string; name: string }[];
};

export default function StudentPassport() {
  const userName = useCurrentUserName();
  const [records, setRecords] = useState<Record_[] | null>(null);
  const [gapData, setGapData] = useState<GapResponse | null>(null);
  const [evidenceList, setEvidenceList] = useState<Evidence[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  function loadEvidence() {
    apiFetch<Evidence[]>("/competency/evidence/mine")
      .then(setEvidenceList)
      .catch(() => setEvidenceList([]));
  }

  useEffect(() => {
    apiFetch<Record_[]>("/competency/passport/mine")
      .then(setRecords)
      .catch((err) =>
        setError(err instanceof Error ? err.message : "Could not load your passport."),
      );
    apiFetch<GapResponse>("/me/competency-gaps")
      .then(setGapData)
      .catch(() => setGapData(null));
    loadEvidence();
  }, []);

  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <h1 className="font-display text-2xl">Competency passport</h1>
      <p className="mt-2 max-w-prose text-sm text-ink/60">
        Evidence-backed record of what you can actually do, not just the grade you scored — verified
        by your trainer and, where relevant, an employer from your attachment.
      </p>

      {error && <p className="mt-6 text-sm text-navy-dark">{error}</p>}

      <div className="mt-8 space-y-6">
        <PracticalRubrics />
        <PracticalResults />
        <PortfolioAndHistory />
        <PortalSection title="Your competencies">
          {records && records.length === 0 && (
            <p className="text-sm text-ink/50">Nothing recorded yet.</p>
          )}
          <ul className="divide-y divide-line">
            {records?.map((r) => (
              <li key={r.id} className="py-4">
                <div className="flex items-center justify-between">
                  <p className="font-medium">{r.competency.name}</p>
                  <Badge
                    tone={
                      r.level === "advanced" ? "ok" : r.level === "competent" ? "warn" : "neutral"
                    }
                  >
                    {r.level}
                  </Badge>
                </div>
                {r.evidenceSummary && (
                  <p className="mt-2 text-sm text-ink/65">{r.evidenceSummary}</p>
                )}
                <div className="mt-2 flex gap-4 text-xs text-ink/45">
                  {r.assessmentScore !== null && <span>Score: {r.assessmentScore}%</span>}
                  <span>
                    {r.trainerVerifiedById ? "Trainer verified" : "Awaiting trainer verification"}
                  </span>
                  {r.industryVerifiedByEmployerId && <span>Industry verified</span>}
                </div>
              </li>
            ))}
          </ul>
        </PortalSection>

        {/* SP029 — competency-gap analysis: a real, deterministic comparison
            of the programme's competencies against what this student has
            already achieved. Not an AI judgment call. */}
        {gapData && (
          <PortalSection
            title={`Competency gaps (${gapData.achievedCount}/${gapData.totalCompetencies} achieved)`}
          >
            {gapData.gaps.length === 0 ? (
              <p className="text-sm text-forest">Every programme competency is achieved.</p>
            ) : (
              <ul className="divide-y divide-line">
                {gapData.gaps.map((g) => (
                  <li
                    key={g.competencyId}
                    className="flex items-center justify-between py-2 text-sm"
                  >
                    <span>{g.name}</span>
                    <Badge tone={g.status === "developing" ? "warn" : "neutral"}>
                      {g.status.replace("_", " ")}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </PortalSection>
        )}

        {/* SP022 — competency evidence portfolio: submit your own evidence
            for a gap; a trainer reviews and decides whether it counts. */}
        {gapData && gapData.gaps.length > 0 && (
          <EvidenceForm gaps={gapData.gaps} onSubmitted={loadEvidence} />
        )}

        <PortalSection title="Your evidence submissions">
          {evidenceList && evidenceList.length === 0 && (
            <EmptyState
              title="No evidence submitted yet."
              hint="Upload evidence of your practical work above to start building your passport."
            />
          )}
          <ul className="divide-y divide-line">
            {evidenceList?.map((e) => (
              <li key={e.id} className="py-3 text-sm">
                <div className="flex items-center justify-between">
                  <span>{e.competency.name}</span>
                  <Badge
                    tone={
                      e.status === "accepted"
                        ? "ok"
                        : e.status === "rejected"
                          ? "danger"
                          : "neutral"
                    }
                  >
                    {e.status}
                  </Badge>
                </div>
                <p className="mt-1 text-xs text-ink/55">{e.description}</p>
                {e.files && e.files.length > 0 && (
                  <p className="mt-1 flex flex-wrap gap-3 text-xs">
                    {e.files.map((f) => (
                      <button
                        key={f.assetId}
                        type="button"
                        className="underline"
                        onClick={() => openEvidenceFile(f.assetId).catch(() => undefined)}
                      >
                        {f.name}
                      </button>
                    ))}
                  </p>
                )}
                {e.reviewNote && (
                  <p className="mt-1 text-xs text-ink/45">Reviewer note: {e.reviewNote}</p>
                )}
              </li>
            ))}
          </ul>
        </PortalSection>
      </div>
    </PortalShell>
  );
}

function EvidenceForm({ gaps, onSubmitted }: { gaps: Gap[]; onSubmitted: () => void }) {
  const [competencyId, setCompetencyId] = useState(gaps[0]?.competencyId ?? "");
  const [description, setDescription] = useState("");
  const [evidenceUrl, setEvidenceUrl] = useState("");
  const [files, setFiles] = useState<{ id: string; name: string }[]>([]);
  const [uploading, setUploading] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  // A10 STU033 — attach photos, video or documents of the practical work (up to 5), not only a link
  async function addFiles(list: FileList | null) {
    if (!list) return;
    setError(null);
    for (const file of Array.from(list)) {
      if (files.length >= 5) {
        setError("Attach at most 5 files to one submission.");
        break;
      }
      try {
        setUploading(0);
        const up = await uploadEvidenceFile(file, setUploading);
        setFiles((f) => [...f, { id: up.id, name: up.name }]);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not upload that file.");
      } finally {
        setUploading(null);
      }
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSaved(false);
    try {
      await apiFetch("/competency/evidence", {
        method: "POST",
        body: JSON.stringify({
          competencyId,
          description,
          evidenceUrl: evidenceUrl || undefined,
          fileAssetIds: files.map((f) => f.id),
        }),
      });
      setDescription("");
      setEvidenceUrl("");
      setFiles([]);
      setSaved(true);
      onSubmitted();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not submit evidence.");
    }
  }

  return (
    <PortalSection title="Submit evidence for a gap">
      <form onSubmit={submit} className="space-y-3">
        <label className="block">
          <span className="text-sm font-medium text-ink/80">Competency</span>
          <select
            value={competencyId}
            onChange={(e) => setCompetencyId(e.target.value)}
            className="input mt-1.5"
          >
            {gaps.map((g) => (
              <option key={g.competencyId} value={g.competencyId}>
                {g.name}
              </option>
            ))}
          </select>
        </label>
        <textarea
          aria-label="Describe what you did and why it demonstrates this competency…"
          required
          rows={3}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Describe what you did and why it demonstrates this competency…"
          className="input"
        />
        <input
          aria-label="Link to evidence (optional — e.g. a document or photo URL)"
          value={evidenceUrl}
          onChange={(e) => setEvidenceUrl(e.target.value)}
          placeholder="Link to evidence (optional — e.g. a document or photo URL)"
          className="input"
        />
        <div>
          <label className="text-sm font-medium text-ink/80">
            Photos, video or documents (optional)
            <input
              type="file"
              multiple
              className="mt-1.5 block text-sm"
              disabled={uploading !== null || files.length >= 5}
              onChange={(e) => {
                void addFiles(e.target.files);
                e.target.value = "";
              }}
            />
          </label>
          {uploading !== null && (
            <p className="mt-1 text-xs text-ink/50">Uploading… {uploading}%</p>
          )}
          {files.length > 0 && (
            <ul className="mt-2 space-y-1 text-xs">
              {files.map((f) => (
                <li key={f.id} className="flex items-center gap-3">
                  {f.name}
                  <button
                    type="button"
                    className="underline"
                    onClick={() => setFiles((all) => all.filter((x) => x.id !== f.id))}
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <button type="submit" className="btn-primary" disabled={uploading !== null}>
          Submit for review
        </button>
      </form>
      {error && <p className="mt-2 text-xs text-navy-dark">{error}</p>}
      {saved && <p className="mt-2 text-xs text-forest">Submitted — awaiting trainer review.</p>}
    </PortalSection>
  );
}

// A16 (CBA012/016/026/027) — my practical assessment results, competency history and a printable evidence portfolio.
type PracticalResult = {
  assessmentId: string;
  assessment: string;
  competency: string | null;
  outcome: string | null;
  stillToDemonstrate: string[];
  attemptsLeft: number;
  attempts: {
    attemptNo: number;
    outcome: string;
    feedback: string | null;
    assessedAt: string;
    criteria: { name: string; competent: boolean; comment: string | null; evidenceCount: number }[];
  }[];
};
// A29 (CBA019) — the marking rubric of my practical tasks, readable before I am assessed.
type PracticalRubric = {
  assessmentId: string;
  title: string;
  course: string;
  instructions: string | null;
  competency: string | null;
  rule: string;
  criteria: {
    name: string;
    description: string | null;
    mandatory: boolean;
    competentWhen: string | null;
    notYetWhen: string | null;
  }[];
};
function PracticalRubrics() {
  const [rows, setRows] = useState<PracticalRubric[] | null>(null);
  useEffect(() => {
    apiFetch<PracticalRubric[]>("/exams/practical/rubrics/mine")
      .then(setRows)
      .catch(() => setRows([]));
  }, []);
  if (!rows || rows.length === 0) return null;
  return (
    <PortalSection title="How my practical tasks are marked">
      <div className="space-y-4 text-sm">
        {rows.map((r) => (
          <details key={r.assessmentId} className="border-b border-line pb-3 last:border-0">
            <summary className="cursor-pointer font-medium">
              {r.title}{" "}
              <span className="text-xs font-normal text-ink/60">
                {r.course}
                {r.competency ? ` · builds ${r.competency}` : ""}
              </span>
            </summary>
            {r.instructions && <p className="mt-2 text-xs text-ink/70">{r.instructions}</p>}
            <ul className="mt-2 space-y-2">
              {r.criteria.map((c) => (
                <li key={c.name} className="text-xs">
                  <span className="font-medium">{c.name}</span>
                  {c.mandatory && <span className="text-navy-dark"> · must be met</span>}
                  {c.description && <p className="text-ink/60">{c.description}</p>}
                  {c.competentWhen && (
                    <p className="text-ink/60">Competent when: {c.competentWhen}</p>
                  )}
                  {c.notYetWhen && <p className="text-ink/60">Not yet when: {c.notYetWhen}</p>}
                </li>
              ))}
            </ul>
            <p className="mt-2 text-[11px] text-ink/50">{r.rule}</p>
          </details>
        ))}
      </div>
    </PortalSection>
  );
}
function PracticalResults() {
  const [rows, setRows] = useState<PracticalResult[] | null>(null);
  useEffect(() => {
    apiFetch<PracticalResult[]>("/exams/practical/mine")
      .then(setRows)
      .catch(() => setRows([]));
  }, []);
  if (!rows || rows.length === 0) return null;
  return (
    <PortalSection title="Practical assessment results">
      <ul className="space-y-4 text-sm">
        {rows.map((r) => (
          <li key={r.assessmentId} className="border-b border-line pb-3 last:border-0">
            <div className="flex items-center justify-between gap-3">
              <p className="font-medium">
                {r.assessment}
                {r.competency ? <span className="text-ink/50"> · {r.competency}</span> : null}
              </p>
              <Badge tone={r.outcome === "competent" ? "ok" : "warn"}>
                {r.outcome === "competent" ? "Competent" : "Not yet competent"}
              </Badge>
            </div>
            {r.stillToDemonstrate.length > 0 && (
              <p className="mt-1 text-xs text-ink/70">
                Still to demonstrate: {r.stillToDemonstrate.join(", ")}. Reassessments left:{" "}
                {r.attemptsLeft}.
              </p>
            )}
            <ul className="mt-2 space-y-1 text-xs text-ink/60">
              {r.attempts.map((a) => (
                <li key={a.attemptNo}>
                  Attempt {a.attemptNo} · {new Date(a.assessedAt).toLocaleDateString()} ·{" "}
                  {a.outcome === "competent" ? "competent" : "not yet competent"}
                  {a.feedback ? ` — ${a.feedback}` : ""}
                  {a.criteria
                    .filter((c) => !c.competent && c.comment)
                    .map((c) => (
                      <span key={c.name} className="block pl-3">
                        {c.name}: {c.comment}
                      </span>
                    ))}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </PortalSection>
  );
}

type Portfolio = {
  student: { fullName: string; studentNumber: string; programme: string };
  summary: {
    competencies: number;
    achieved: number;
    evidenceAccepted: number;
    portfolioItemsApproved?: number;
  };
  competencies: {
    name: string;
    level: string;
    achieved: boolean;
    achievedAt: string | null;
    verifiedBy: string[];
    acceptedEvidence: { description: string; files: { name: string }[] }[];
    pendingEvidence: number;
    portfolioItems?: {
      title: string;
      reviewedAt: string | null;
      files: number;
      verifications: number;
    }[];
    practicalAssessments: { assessment: string; attemptNo: number; outcome: string }[];
  }[];
};
type HistoryRow = { at: string; kind: string; competency: string; text: string };
function PortfolioAndHistory() {
  const [portfolio, setPortfolio] = useState<Portfolio | null>(null);
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [show, setShow] = useState(false);
  useEffect(() => {
    apiFetch<Portfolio>("/exams/practical/portfolio/mine")
      .then(setPortfolio)
      .catch(() => setPortfolio(null));
    apiFetch<HistoryRow[]>("/exams/practical/history/mine")
      .then(setHistory)
      .catch(() => setHistory([]));
  }, []);
  if (!portfolio || portfolio.competencies.length === 0) return null;
  return (
    <PortalSection title="Evidence portfolio and history">
      <p className="text-sm text-ink/70">
        {portfolio.summary.achieved} of {portfolio.summary.competencies} competencies achieved ·{" "}
        {portfolio.summary.evidenceAccepted} accepted pieces of evidence
        {portfolio.summary.portfolioItemsApproved
          ? ` · ${portfolio.summary.portfolioItemsApproved} approved portfolio item(s)`
          : ""}
        .
      </p>
      <div className="mt-3 flex gap-2">
        <button
          type="button"
          onClick={() => setShow((v) => !v)}
          className="rounded-sm bg-navy/[0.06] px-3 py-1.5 text-xs"
        >
          {show ? "Hide portfolio" : "View portfolio"}
        </button>
        <button
          type="button"
          onClick={() => window.print()}
          className="rounded-sm bg-navy px-3 py-1.5 text-xs text-paper"
        >
          Print / save as PDF
        </button>
      </div>
      {show && (
        <div className="mt-4 text-sm">
          <p className="font-medium">
            {portfolio.student.fullName} · {portfolio.student.studentNumber} ·{" "}
            {portfolio.student.programme}
          </p>
          <ul className="mt-3 space-y-3">
            {portfolio.competencies.map((c) => (
              <li key={c.name}>
                <p className="font-medium">
                  {c.name}{" "}
                  <span className="text-xs text-ink/50">
                    · {c.level}
                    {c.verifiedBy.length ? ` · verified by ${c.verifiedBy.join(" and ")}` : ""}
                  </span>
                </p>
                {c.acceptedEvidence.map((e, i) => (
                  <p key={i} className="text-xs text-ink/70">
                    Evidence: {e.description}
                    {e.files.length ? ` (${e.files.map((f) => f.name).join(", ")})` : ""}
                  </p>
                ))}
                {c.practicalAssessments.map((p, i) => (
                  <p key={i} className="text-xs text-ink/70">
                    Practical: {p.assessment}, attempt {p.attemptNo} —{" "}
                    {p.outcome === "competent" ? "competent" : "not yet competent"}
                  </p>
                ))}
                {c.portfolioItems?.map((p, i) => (
                  <p key={`pi${i}`} className="text-xs text-ink/70">
                    Portfolio: {p.title} — approved
                    {p.reviewedAt ? ` ${new Date(p.reviewedAt).toLocaleDateString()}` : ""}
                    {p.files ? `, ${p.files} file(s)` : ""}
                    {p.verifications ? `, checked ${p.verifications}×` : ""}
                  </p>
                ))}
                {c.pendingEvidence > 0 && (
                  <p className="text-xs text-ink/50">
                    {c.pendingEvidence} piece(s) awaiting review
                  </p>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {history.length > 0 && (
        <details className="mt-4 text-xs text-ink/70">
          <summary>Competency history ({history.length})</summary>
          <ul className="mt-2 space-y-1">
            {history.map((h, i) => (
              <li key={i}>
                {new Date(h.at).toLocaleDateString()} · {h.competency} — {h.text}
              </li>
            ))}
          </ul>
        </details>
      )}
    </PortalSection>
  );
}
