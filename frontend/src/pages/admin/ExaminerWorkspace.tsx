// A18 — external examiner workspace (EXT007, EXT011, IAM008): accept an appointment, read the papers you are appointed to, give feedback.
import { useCallback, useEffect, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection, Badge } from "../../components/portal/Primitives";
import { apiFetch, useCurrentUserName } from "../../lib/api";
import OpsConsole from "../../components/portal/OpsConsole"; // A35 EXT
import { examinerSelfOps } from "../../lib/ops-configs/ext";

type Appt = {
  id: string;
  scope: string;
  validFrom: string;
  validTo: string;
  state: string;
  daysLeft: number | null;
};
type Q = {
  id: string;
  title: string;
  type: string;
  totalMarks: number;
  course: string;
  myReview: { id: string; outcome: string } | null;
};
type Paper = {
  assessment: {
    id: string;
    title: string;
    course: string;
    totalMarks: number;
    instructions: string | null;
    durationMinutes: number | null;
  };
  questions: {
    number: number;
    type: string;
    prompt: string;
    options: unknown;
    markingGuide: unknown;
    marks: number;
  }[];
  questionTotal: number;
  reviews: { id: string; outcome: string; comments: string }[];
};
const links = [
  { to: "/admin/examiner", label: "My appointments & papers" },
  { to: "/admin/examiner-desk", label: "Examiner desk" },
  { to: "/admin/dashboard", label: "Dashboard" },
];
const show = (v: unknown) =>
  typeof v === "string" ? v : v === null || v === undefined ? "" : JSON.stringify(v);

export default function ExaminerWorkspace() {
  const userName = useCurrentUserName();
  const [appts, setAppts] = useState<Appt[]>([]);
  const [queue, setQueue] = useState<Q[]>([]);
  const [terms, setTerms] = useState<string[]>([]);
  const [paper, setPaper] = useState<Paper | null>(null);
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState<
    Record<string, { has: boolean; note: string; accept: boolean }>
  >({});
  const [comments, setComments] = useState("");
  const [outcome, setOutcome] = useState("");

  const load = useCallback(() => {
    Promise.all([apiFetch<Appt[]>("/examiner/appointments"), apiFetch<Q[]>("/examiner/queue")])
      .then(([a, q]) => {
        setAppts(a);
        setQueue(q);
        setError("");
      })
      .catch((e) => setError(e.message));
  }, []);
  useEffect(() => {
    load();
    apiFetch<{ terms: string[] }>("/examiner/terms")
      .then((t) => setTerms(t.terms))
      .catch(() => undefined);
  }, [load]);

  async function respond(id: string) {
    const c = conflict[id] ?? { has: false, note: "", accept: false };
    try {
      await apiFetch(`/examiner/appointments/${id}/respond`, {
        method: "POST",
        body: JSON.stringify({
          conflictOfInterest: c.has,
          conflictNote: c.note || null,
          confidentialityAccepted: c.accept,
        }),
      });
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not answer.");
    }
  }
  async function openPaper(id: string) {
    try {
      setPaper(await apiFetch<Paper>(`/examiner/assessments/${id}/paper`));
      setComments("");
      setOutcome("");
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not open the paper.");
    }
  }
  async function send() {
    if (!paper) return;
    try {
      await apiFetch(`/examiner/assessments/${paper.assessment.id}/feedback`, {
        method: "POST",
        body: JSON.stringify({ comments, outcome: outcome || undefined }),
      });
      await openPaper(paper.assessment.id);
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save your feedback.");
    }
  }
  async function decide(reviewId: string, o: "approved" | "changes_requested") {
    if (!paper) return;
    try {
      await apiFetch(`/examiner/reviews/${reviewId}/outcome`, {
        method: "PATCH",
        body: JSON.stringify({ outcome: o, comments: comments || undefined }),
      });
      await openPaper(paper.assessment.id);
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not record the outcome.");
    }
  }

  const invited = appts.filter((a) => a.state === "invited");
  return (
    <PortalShell role="External examiner" links={links} userName={userName}>
      <h1 className="font-display text-2xl">Examiner workspace</h1>
      {error && (
        <p role="alert" className="mt-4 text-sm text-navy-dark">
          {error}
        </p>
      )}

      {invited.map((a) => {
        const c = conflict[a.id] ?? { has: false, note: "", accept: false };
        const set = (p: Partial<typeof c>) => setConflict({ ...conflict, [a.id]: { ...c, ...p } });
        return (
          <PortalSection key={a.id} title={`Invitation: ${a.scope}`}>
            <p className="text-sm">
              {a.validFrom.slice(0, 10)} to {a.validTo.slice(0, 10)}
            </p>
            <ul className="mt-2 list-disc pl-5 text-sm">
              {terms.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
            <label className="mt-3 flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={c.has}
                onChange={(e) => set({ has: e.target.checked })}
              />{" "}
              I have a conflict of interest
            </label>
            {c.has ? (
              <textarea
                aria-label="Describe the conflict"
                className="input mt-2 w-full"
                rows={2}
                value={c.note}
                onChange={(e) => set({ note: e.target.value })}
                placeholder="Describe the conflict"
              />
            ) : (
              <label className="mt-2 flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={c.accept}
                  onChange={(e) => set({ accept: e.target.checked })}
                />{" "}
                I accept the confidentiality terms
              </label>
            )}
            <button className="btn-primary mt-3" onClick={() => respond(a.id)}>
              {c.has ? "Decline appointment" : "Accept appointment"}
            </button>
          </PortalSection>
        );
      })}

      <PortalSection title="My appointments">
        {appts.length === 0 ? (
          <p className="text-sm text-ink/60">You have no appointments yet.</p>
        ) : (
          <ul className="text-sm">
            {appts.map((a) => (
              <li key={a.id} className="py-1">
                {a.scope}{" "}
                <Badge
                  tone={
                    a.state === "active"
                      ? "ok"
                      : a.state === "invited" || a.state === "upcoming"
                        ? "warn"
                        : "danger"
                  }
                >
                  {a.state}
                </Badge>{" "}
                <span className="text-xs text-ink/55">until {a.validTo.slice(0, 10)}</span>
              </li>
            ))}
          </ul>
        )}
      </PortalSection>

      <PortalSection title="Papers to moderate">
        {queue.length === 0 ? (
          <p className="text-sm text-ink/60">
            No papers are open to you. Papers appear here once an appointment is active.
          </p>
        ) : (
          <ul className="divide-y divide-line">
            {queue.map((q) => (
              <li key={q.id}>
                <button
                  className="flex w-full items-center justify-between py-3 text-left hover:bg-paper"
                  onClick={() => openPaper(q.id)}
                >
                  <span>
                    <span className="font-medium">{q.title}</span>
                    <span className="block text-xs text-ink/55">
                      {q.course} · {q.type} · {q.totalMarks} marks
                    </span>
                  </span>
                  {q.myReview ? (
                    <Badge
                      tone={
                        q.myReview.outcome === "approved"
                          ? "ok"
                          : q.myReview.outcome === "pending"
                            ? "warn"
                            : "danger"
                      }
                    >
                      {q.myReview.outcome.replace("_", " ")}
                    </Badge>
                  ) : (
                    <Badge tone="neutral">not reviewed</Badge>
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}
      </PortalSection>

      {paper && (
        <PortalSection
          title={paper.assessment.title}
          action={
            <button className="text-sm underline" onClick={() => setPaper(null)}>
              Close
            </button>
          }
        >
          <p className="text-sm text-ink/70">
            {paper.assessment.course} · {paper.assessment.totalMarks} marks
            {paper.questionTotal !== paper.assessment.totalMarks
              ? ` · questions add up to ${paper.questionTotal}`
              : ""}
          </p>
          {paper.assessment.instructions && (
            <p className="mt-2 text-sm">{paper.assessment.instructions}</p>
          )}
          <ol className="mt-4 grid gap-4">
            {paper.questions.map((q) => (
              <li key={q.number} className="border border-line p-3 text-sm">
                <p className="font-medium">
                  Q{q.number} ({q.marks} marks, {q.type.replace(/_/g, " ").toLowerCase()})
                </p>
                <p className="mt-1 whitespace-pre-wrap">{q.prompt}</p>
                {q.options ? (
                  <p className="mt-1 text-xs text-ink/60">Options: {show(q.options)}</p>
                ) : null}
                {q.markingGuide ? (
                  <p className="mt-1 text-xs">
                    <strong>Marking guide:</strong> {show(q.markingGuide)}
                  </p>
                ) : null}
              </li>
            ))}
          </ol>
          {paper.reviews.length > 0 && (
            <ul className="mt-4 text-sm">
              {paper.reviews.map((r) => (
                <li key={r.id} className="py-1">
                  <Badge
                    tone={
                      r.outcome === "approved" ? "ok" : r.outcome === "pending" ? "warn" : "danger"
                    }
                  >
                    {r.outcome.replace("_", " ")}
                  </Badge>{" "}
                  {r.comments}
                  {r.outcome === "pending" && (
                    <span className="ml-2 inline-flex gap-2">
                      <button className="underline" onClick={() => decide(r.id, "approved")}>
                        Approve paper
                      </button>
                      <button
                        className="underline"
                        onClick={() => decide(r.id, "changes_requested")}
                      >
                        Ask for changes
                      </button>
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
          {!paper.reviews.some((r) => r.outcome === "pending") && (
            <div className="mt-4 grid gap-2">
              <textarea
                aria-label="Your comments on the paper and marking guide"
                className="input"
                rows={4}
                value={comments}
                onChange={(e) => setComments(e.target.value)}
                placeholder="Your comments on the paper and marking guide"
              />
              <select
                className="input"
                value={outcome}
                onChange={(e) => setOutcome(e.target.value)}
                aria-label="Outcome"
              >
                <option value="">Save as a draft (no outcome yet)</option>
                <option value="approved">Approve the paper</option>
                <option value="changes_requested">Ask for changes</option>
              </select>
              <button className="btn-primary" onClick={send}>
                Save feedback
              </button>
            </div>
          )}
        </PortalSection>
      )}
      <OpsConsole config={examinerSelfOps} />
    </PortalShell>
  );
}
