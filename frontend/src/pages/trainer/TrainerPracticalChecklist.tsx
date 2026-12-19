import { FormEvent, useEffect, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection, Badge } from "../../components/portal/Primitives";
import { apiFetch, useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";
import { AssessmentPicker } from "../../components/portal/TrainerPickers";
import { LoadingState } from "../../components/portal/StateViews"; // A25 (UX005)

type Criterion = {
  name: string;
  description?: string;
  mandatory: boolean;
  competentWhen?: string;
  notYetWhen?: string;
}; // A29 CBA019
type ChecklistResult = {
  id: string;
  submissionId: string;
  criteriaCalls: {
    name: string;
    competent: boolean;
    comment?: string;
    evidenceAssetIds?: string[];
  }[];
  overallOutcome: "competent" | "not_yet_competent";
  feedback?: string | null;
  attemptCount?: number;
};
type Checklist = {
  id: string;
  criteria: Criterion[];
  results: ChecklistResult[];
  competencyId?: string | null;
  instructions?: string | null;
};
type Evidence = { assetId: string; name: string; kind: string; sizeBytes: number };
type Competency = { id: string; name: string };
type Submission = { id: string; studentName: string; submittedAt: string };

// EX034 — Practical assessment. lib/practical-checklist.ts and the routes in
// exam-accommodations.ts have been real and unit-tested since batch 56; the
// only genuine gap left was that nobody had built a screen for a trainer to
// actually reach them. This page is that screen: build a CBET-style
// criterion checklist for an assessment, then score real submissions against
// it as competent / not-yet-competent per criterion.
export default function TrainerPracticalChecklist() {
  const userName = useCurrentUserName();
  const [assessmentId, setAssessmentId] = useState("");
  const [checklist, setChecklist] = useState<Checklist | null>(null);
  const [criteria, setCriteria] = useState<Criterion[]>([
    { name: "", description: "", mandatory: true },
  ]);
  const [submissions, setSubmissions] = useState<Submission[] | null>(null);
  const [calls, setCalls] = useState<Record<string, boolean>>({});
  const [comments, setComments] = useState<Record<string, string>>({});
  const [scoringFor, setScoringFor] = useState<string | null>(null);
  // A16 — competency link, per-candidate feedback and evidence linked to criteria
  const [competencies, setCompetencies] = useState<Competency[]>([]);
  const [competencyId, setCompetencyId] = useState("");
  const [instructions, setInstructions] = useState("");
  const [feedback, setFeedback] = useState<Record<string, string>>({});
  const [evidence, setEvidence] = useState<Record<string, Evidence[]>>({});
  const [linked, setLinked] = useState<Record<string, string[]>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function load() {
    if (!assessmentId) {
      setChecklist(null);
      return;
    }
    apiFetch<Checklist>(`/exams/assessments/${assessmentId}/practical-checklist`)
      .then((c) => {
        setChecklist(c);
        setCriteria(c.criteria);
        setCompetencyId(c.competencyId ?? "");
        setInstructions(c.instructions ?? "");
      })
      .catch(() => setChecklist(null));
    apiFetch<{ programmeId?: string }>(`/exams/assessments/${assessmentId}/programme`)
      .then((p) =>
        p.programmeId ? apiFetch<Competency[]>(`/competency/programme/${p.programmeId}`) : [],
      )
      .then(setCompetencies)
      .catch(() => setCompetencies([]));
    apiFetch<Submission[]>(`/exams/assessments/${assessmentId}/submissions`)
      .then(setSubmissions)
      .catch(() => setSubmissions(null));
  }
  useEffect(load, [assessmentId]);

  function updateCriterion(i: number, patch: Partial<Criterion>) {
    setCriteria((c) => c.map((cr, idx) => (idx === i ? { ...cr, ...patch } : cr)));
  }

  async function saveChecklist(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setMsg(null);
    const clean = criteria.filter((c) => c.name.trim());
    if (clean.length === 0) return setError("Add at least one criterion.");
    if (!clean.some((c) => c.mandatory))
      return setError("Mark at least one criterion as mandatory.");
    try {
      await apiFetch(`/exams/assessments/${assessmentId}/practical-checklist`, {
        method: "POST",
        body: JSON.stringify({
          criteria: clean,
          competencyId: competencyId || null,
          instructions: instructions || null,
        }),
      });
      setMsg("Checklist saved.");
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the checklist.");
    }
  }

  async function scoreSubmission(submissionId: string) {
    if (!checklist) return;
    setError(null);
    setScoringFor(submissionId);
    try {
      const criteriaCalls = checklist.criteria.map((c) => ({
        name: c.name,
        competent: !!calls[`${submissionId}:${c.name}`],
        comment: comments[`${submissionId}:${c.name}`] || undefined,
        evidenceAssetIds: linked[`${submissionId}:${c.name}`]?.length
          ? linked[`${submissionId}:${c.name}`]
          : undefined,
      }));
      await apiFetch(`/exams/assessments/${assessmentId}/practical-checklist/score`, {
        method: "POST",
        body: JSON.stringify({
          submissionId,
          criteriaCalls,
          feedback: feedback[submissionId] || undefined,
        }),
      });
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not score this submission.");
    } finally {
      setScoringFor(null);
    }
  }

  function loadEvidence(submissionId: string) {
    apiFetch<Evidence[]>(
      `/exams/assessments/${assessmentId}/practical-checklist/submissions/${submissionId}/evidence`,
    )
      .then((e) => setEvidence((m) => ({ ...m, [submissionId]: e })))
      .catch(() => setEvidence((m) => ({ ...m, [submissionId]: [] })));
  }
  function toggleLink(key: string, assetId: string) {
    setLinked((m) => {
      const cur = m[key] ?? [];
      return {
        ...m,
        [key]: cur.includes(assetId) ? cur.filter((x) => x !== assetId) : [...cur, assetId],
      };
    });
  }

  function resultFor(submissionId: string) {
    return checklist?.results.find((r) => r.submissionId === submissionId) ?? null;
  }

  return (
    <PortalShell role="Trainer portal" links={links} userName={userName}>
      <h1 className="font-display text-2xl">Practical checklist (CBET)</h1>
      <p className="mt-2 max-w-prose text-sm text-ink/60">
        Competency-based assessment: score each student competent / not-yet-competent per criterion
        instead of by marks. Any unmet mandatory criterion makes the overall outcome
        not-yet-competent — the same rule
        <code className="mx-1 rounded bg-line/40 px-1">lib/practical-checklist.ts</code>
        already enforces and unit-tests server-side.
      </p>

      <div className="mt-6 max-w-2xl">
        <AssessmentPicker
          required
          value={assessmentId}
          onChange={setAssessmentId}
          label="Practical assessment"
        />
      </div>

      {assessmentId && (
        <form onSubmit={saveChecklist} className="mt-6 max-w-2xl space-y-4">
          <PortalSection title={checklist ? "Edit checklist" : "Build checklist"}>
            <label className="mb-3 block text-xs text-ink/70">
              Competency this assessment demonstrates (a competent result is recorded against it)
              <select
                className="input mt-1"
                value={competencyId}
                onChange={(e) => setCompetencyId(e.target.value)}
              >
                <option value="">Not linked to a competency</option>
                {competencies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="mb-3 block text-xs text-ink/70">
              Instructions for the assessor (optional)
              <textarea
                className="input mt-1"
                rows={2}
                maxLength={4000}
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
              />
            </label>
            <div className="space-y-3">
              {criteria.map((c, i) => (
                <div
                  key={i}
                  className="grid gap-2 border-b border-line pb-3 last:border-0 sm:grid-cols-[2fr_2fr_auto]"
                >
                  <input
                    aria-label="Criterion name"
                    placeholder="Criterion name"
                    value={c.name}
                    onChange={(e) => updateCriterion(i, { name: e.target.value })}
                    className="input"
                  />
                  <input
                    aria-label="Description (optional)"
                    placeholder="Description (optional)"
                    value={c.description ?? ""}
                    onChange={(e) => updateCriterion(i, { description: e.target.value })}
                    className="input"
                  />
                  <label className="flex items-center gap-1.5 text-xs text-ink/60">
                    <input
                      type="checkbox"
                      checked={c.mandatory}
                      onChange={(e) => updateCriterion(i, { mandatory: e.target.checked })}
                    />
                    Mandatory
                  </label>
                  <input
                    placeholder="Competent when… (what the assessor should see)"
                    aria-label={`Competent when, criterion ${i + 1}`}
                    maxLength={500}
                    value={c.competentWhen ?? ""}
                    onChange={(e) => updateCriterion(i, { competentWhen: e.target.value })}
                    className="input sm:col-span-1"
                  />
                  <input
                    placeholder="Not yet competent when…"
                    aria-label={`Not yet competent when, criterion ${i + 1}`}
                    maxLength={500}
                    value={c.notYetWhen ?? ""}
                    onChange={(e) => updateCriterion(i, { notYetWhen: e.target.value })}
                    className="input sm:col-span-2"
                  />
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={() =>
                setCriteria((c) => [...c, { name: "", description: "", mandatory: true }])
              }
              className="btn-secondary mt-3 px-3 py-1 text-xs"
            >
              + Add criterion
            </button>
          </PortalSection>
          {error && <p className="text-sm text-navy-dark">{error}</p>}
          {msg && <p className="text-sm text-ink/60">{msg}</p>}
          <button type="submit" className="btn-primary px-4 py-2 text-sm">
            {checklist ? "Save changes" : "Create checklist"}
          </button>
        </form>
      )}

      {checklist && (
        <div className="mt-8 max-w-3xl">
          <PortalSection title="Score submissions">
            {!submissions && <LoadingState label="Loading submissions…" />}
            {submissions && submissions.length === 0 && (
              <p className="text-sm text-ink/50">No submissions yet.</p>
            )}
            <div className="space-y-6">
              {submissions?.map((s) => {
                const result = resultFor(s.id);
                return (
                  <div key={s.id} className="rounded-lg border border-line p-4">
                    <div className="flex items-center justify-between">
                      <p className="text-sm font-medium">{s.studentName}</p>
                      {result && (
                        <Badge tone={result.overallOutcome === "competent" ? "ok" : "warn"}>
                          {result.overallOutcome === "competent"
                            ? "Competent"
                            : "Not yet competent"}
                          {result.attemptCount && result.attemptCount > 1
                            ? ` · attempt ${result.attemptCount}`
                            : ""}
                        </Badge>
                      )}
                    </div>
                    <div className="mt-3 space-y-2">
                      {checklist.criteria.map((c) => {
                        const key = `${s.id}:${c.name}`;
                        const priorCall = result?.criteriaCalls.find((cc) => cc.name === c.name);
                        const checked = key in calls ? calls[key] : (priorCall?.competent ?? false);
                        return (
                          <div key={c.name} className="flex flex-wrap items-center gap-2">
                            <label className="flex items-center gap-2 text-xs text-ink/70">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) =>
                                  setCalls((m) => ({ ...m, [key]: e.target.checked }))
                                }
                              />
                              {c.name}
                              {c.mandatory && <span className="text-navy-dark">*mandatory</span>}
                            </label>
                            {(c.competentWhen || c.notYetWhen) && (
                              <p className="w-full pl-6 text-[11px] text-ink/50">
                                {c.competentWhen && <span>Competent: {c.competentWhen}. </span>}
                                {c.notYetWhen && <span>Not yet: {c.notYetWhen}.</span>}
                              </p>
                            )}
                            <input
                              className="input ml-auto max-w-sm py-1"
                              aria-label={`Comment for ${c.name}`}
                              placeholder={
                                checked
                                  ? "Assessor comment (optional)"
                                  : "What was missing? (required)"
                              }
                              value={comments[key] ?? priorCall?.comment ?? ""}
                              onChange={(e) =>
                                setComments((m) => ({ ...m, [key]: e.target.value }))
                              }
                            />
                            {(evidence[s.id] ?? []).length > 0 && (
                              <div className="flex w-full flex-wrap gap-2 pl-6 text-xs text-ink/60">
                                {(evidence[s.id] ?? []).map((ev) => (
                                  <label key={ev.assetId} className="flex items-center gap-1">
                                    <input
                                      type="checkbox"
                                      checked={(
                                        linked[key] ??
                                        priorCall?.evidenceAssetIds ??
                                        []
                                      ).includes(ev.assetId)}
                                      onChange={() => {
                                        if (!linked[key] && priorCall?.evidenceAssetIds)
                                          setLinked((m) => ({
                                            ...m,
                                            [key]: priorCall.evidenceAssetIds!.filter(
                                              (x) => x !== ev.assetId,
                                            ),
                                          }));
                                        else toggleLink(key, ev.assetId);
                                      }}
                                    />
                                    {ev.name}
                                  </label>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                    <textarea
                      className="input mt-3 w-full text-xs"
                      rows={2}
                      maxLength={4000}
                      aria-label="Feedback to the candidate"
                      placeholder="Feedback to the candidate (required when not yet competent)"
                      value={feedback[s.id] ?? result?.feedback ?? ""}
                      onChange={(e) => setFeedback((m) => ({ ...m, [s.id]: e.target.value }))}
                    />
                    <button
                      type="button"
                      onClick={() => loadEvidence(s.id)}
                      className="btn-secondary mr-2 mt-3 px-3 py-1 text-xs"
                    >
                      Show candidate evidence
                    </button>
                    <button
                      type="button"
                      disabled={scoringFor === s.id}
                      onClick={() => scoreSubmission(s.id)}
                      className="btn-primary mt-3 px-3 py-1 text-xs disabled:opacity-50"
                    >
                      {result ? "Record reassessment" : "Score"}
                    </button>
                  </div>
                );
              })}
            </div>
          </PortalSection>
        </div>
      )}
    </PortalShell>
  );
}
