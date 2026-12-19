// A64 APL — a learner's route to a fair second look: check the appeal window, ask what a grade means, request a marking review, and attach evidence.
// Real routes (under /registry-apl40): GET /deadline/assessment/:id, GET /deadline/assignment/:id, GET /eligibility/assessment/:id, GET /eligibility/assignment/:id,
// POST /clarification, GET /clarification/mine, POST /clarification/:id/escalate, POST /marking-review, GET /marking-review/:id,
// POST|GET /evidence/:id, POST /evidence/:id/remove.
import { useState } from "react";
import { uploadMedia } from "../../../lib/api";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, StatusPill, TwoStep, stamp } from "../ui56";
import { Banner, Empty, Segmented, asArr, bool, num, rec, str } from "../ui57";
import { Go, Panel, Tally } from "../ui59";
import { FormCard, State } from "../ui60";
import { Section } from "../ui62";
import { P } from "./aplRoutes";
import { AppealPick, AssessmentPick, AssignmentPickMine, rowsOf } from "./aplShared";

type Kind = "assessment" | "assignment";

export function WindowPanel() {
  const [kind, setKind] = useState<Kind>("assessment");
  const [id, setId] = useState("");
  const deadline = useGet<unknown>(
    id ? (kind === "assessment" ? P.getDeadlineAssessment(id) : P.getDeadlineAssignment(id)) : null,
    [kind, id],
  );
  const eligible = useGet<unknown>(
    id
      ? kind === "assessment"
        ? P.getEligibilityAssessment(id)
        : P.getEligibilityAssignment(id)
      : null,
    [kind, id],
  );
  const d = rec(deadline.data);
  const e = rec(eligible.data);
  const problems = asArr<unknown>(e.problems).map(String);
  const open = bool(d.open);
  return (
    <div className="space-y-4">
      <Banner>
        You have a limited time after a result is published to appeal it. Check how many days are
        left, and whether you are allowed to appeal at all, before you write anything.
      </Banner>
      <Segmented<Kind>
        name="window-kind"
        value={kind}
        onChange={(v) => {
          setKind(v);
          setId("");
        }}
        options={[
          { id: "assessment", label: "An exam or test" },
          { id: "assignment", label: "An assignment" },
        ]}
      />
      {kind === "assessment" ? (
        <AssessmentPick value={id} onChange={setId} />
      ) : (
        <AssignmentPickMine value={id} onChange={setId} />
      )}
      {id && (
        <>
          <Loaded q={deadline}>
            {() => (
              <Panel title="Time left to appeal">
                {str(d.closesAt) ? (
                  <State tone={open ? (num(d.daysLeft) <= 2 ? "warn" : "ok") : "danger"}>
                    {open
                      ? `You have ${num(d.daysLeft)} day${num(d.daysLeft) === 1 ? "" : "s"} left. The window closes on ${stamp(str(d.closesAt))}.`
                      : `The window closed on ${stamp(str(d.closesAt))}, ${num(d.daysLate)} day${num(d.daysLate) === 1 ? "" : "s"} ago.`}
                  </State>
                ) : (
                  <State tone="neutral">
                    {str(d.message) ||
                      "No result has been published yet, so the window has not started."}
                  </State>
                )}
              </Panel>
            )}
          </Loaded>
          <Loaded q={eligible}>
            {() => (
              <Panel title="Can you appeal?">
                {problems.length === 0 ? (
                  <State tone="ok">Nothing stops you from appealing this result.</State>
                ) : (
                  <ul className="list-disc space-y-1 pl-5 text-sm">
                    {problems.map((p, i) => (
                      <li key={i}>{p}</li>
                    ))}
                  </ul>
                )}
              </Panel>
            )}
          </Loaded>
        </>
      )}
    </div>
  );
}

export function ClarificationPanel() {
  const [n, setN] = useState(0);
  const mine = useGet<unknown>(P.getClarificationMine, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const [assessmentId, setAssessmentId] = useState("");
  const [question, setQuestion] = useState("");
  const [open, setOpen] = useState("");
  const [why, setWhy] = useState("");
  const rows = rowsOf(mine.data, "items", "requests");
  const problem = !assessmentId
    ? "Choose the assessment."
    : question.trim().length < 10
      ? "Write your question (at least 10 letters)."
      : question.length > 2000
        ? "Keep it under 2000 letters."
        : "";
  return (
    <div className="space-y-4">
      <Banner>
        Not sure how a grade was worked out? Ask first. A trainer answers in plain words. If the
        answer does not help, you can send the question on for a formal look.
      </Banner>
      <FormCard
        title="Ask about a grade"
        submit="Send my question"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem}
        onSubmit={async () => {
          const ok = await act.run(
            P.postClarification,
            "POST",
            { assessmentId, question: question.trim() },
            "Question sent.",
          );
          if (ok) setQuestion("");
        }}
      >
        {problem && <p className="text-xs text-ink/60">Sending is off because: {problem}</p>}
        <AssessmentPick value={assessmentId} onChange={setAssessmentId} />
        <Field
          label="What would you like explained?"
          value={question}
          onChange={setQuestion}
          area
          rows={4}
          max={2000}
        />
      </FormCard>
      <Section title="My questions">
        <Loaded q={mine}>
          {() =>
            rows.length === 0 ? (
              <Empty>You have not asked about any grade.</Empty>
            ) : (
              <ul className="space-y-3">
                {rows.map((r) => {
                  const id = str(r.id);
                  const answered = !!str(r.answer ?? r.answerText);
                  return (
                    <li key={id} className="rounded border border-line bg-white p-3 text-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs text-ink/60">Asked {stamp(str(r.createdAt))}</span>
                        <StatusPill status={str(r.status)} />
                      </div>
                      <p className="mt-1">{str(r.question)}</p>
                      {answered && (
                        <div className="mt-2 rounded bg-sand p-2">
                          <p className="text-xs font-medium">Answer</p>
                          <p className="whitespace-pre-wrap">{str(r.answer ?? r.answerText)}</p>
                        </div>
                      )}
                      {answered &&
                        str(r.status) !== "escalated" &&
                        (open === id ? (
                          <div className="mt-2 space-y-2 border-t border-line pt-2">
                            <Field
                              label="Why is the answer not enough?"
                              value={why}
                              onChange={setWhy}
                              area
                              rows={3}
                              max={1000}
                            />
                            <div className="flex gap-2">
                              <Go
                                busy={act.busy}
                                disabled={why.trim().length < 10}
                                onClick={async () => {
                                  if (
                                    await act.run(
                                      P.postClarificationEscalate(id),
                                      "POST",
                                      { reason: why.trim() },
                                      "Sent on for a formal review.",
                                    )
                                  ) {
                                    setOpen("");
                                    setWhy("");
                                  }
                                }}
                              >
                                Send it on
                              </Go>
                              <Go quiet onClick={() => setOpen("")}>
                                Cancel
                              </Go>
                            </div>
                          </div>
                        ) : (
                          <Go
                            quiet
                            onClick={() => {
                              setOpen(id);
                              setWhy("");
                            }}
                          >
                            The answer does not help
                          </Go>
                        ))}
                    </li>
                  );
                })}
              </ul>
            )
          }
        </Loaded>
      </Section>
    </div>
  );
}

export function MarkingReviewPanel() {
  const [assignmentId, setAssignmentId] = useState("");
  const [reason, setReason] = useState("");
  const [url, setUrl] = useState("");
  const [made, setMade] = useState("");
  const act = useAction();
  const status = useGet<unknown>(made ? P.getMarkingReview(made) : null, [made]);
  const s = rec(status.data);
  const problem = !assignmentId
    ? "Choose the assignment."
    : reason.trim().length < 20
      ? "Explain what you think was marked wrongly (at least 20 letters)."
      : reason.length > 3000
        ? "Keep it under 3000 letters."
        : url && !/^https:\/\/\S+\.\S+/.test(url)
          ? "The evidence link must start with https://."
          : "";
  return (
    <div className="space-y-4">
      <Banner>
        If you believe your work was marked unfairly, ask for a marking review. Say exactly what you
        think was missed and point to your evidence. A different marker looks at it, and your mark
        can go up, stay the same or go down.
      </Banner>
      <FormCard
        title="Request a marking review"
        submit="Request the review"
        busy={act.busy}
        err={act.err}
        disabled={!!problem}
        onSubmit={async () => {
          const r = await act.run(
            P.postMarkingReview,
            "POST",
            { assignmentId, reason: reason.trim(), ...(url ? { evidenceUrl: url.trim() } : {}) },
            "Review requested.",
          );
          if (r) setReason("");
        }}
      >
        {problem && <p className="text-xs text-ink/60">Requesting is off because: {problem}</p>}
        <AssignmentPickMine value={assignmentId} onChange={setAssignmentId} />
        <Field
          label="What was marked wrongly?"
          value={reason}
          onChange={setReason}
          area
          rows={6}
          max={3000}
        />
        <Field
          label="A link to evidence (optional)"
          value={url}
          onChange={setUrl}
          placeholder="https://"
          hint="You can also attach files on the Evidence tab once your appeal exists."
        />
      </FormCard>
      {act.msg && <State tone="ok">{act.msg} Open “My appeals and evidence” to follow it.</State>}
      <Section title="Check a review request" note="Choose it from your appeals.">
        <AppealPick staff={false} value={made} onChange={setMade} />
        {made && (
          <Loaded q={status}>
            {() => (
              <Tally
                items={[
                  { k: "Status", v: str(s.status).replace(/_/g, " ") || "—" },
                  { k: "Reviewer", v: str(s.reviewerName) || "Not assigned yet" },
                  { k: "Decision due", v: str(s.dueAt) ? stamp(str(s.dueAt)) : "—" },
                ]}
              />
            )}
          </Loaded>
        )}
      </Section>
    </div>
  );
}

const TYPES = [
  "application/pdf",
  "image/png",
  "image/jpeg",
  "text/plain",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
];

export function EvidencePanel() {
  const [appealId, setAppealId] = useState("");
  const [n, setN] = useState(0);
  const list = useGet<unknown>(appealId ? P.getEvidence(appealId) : null, [appealId, n]);
  const act = useAction(() => setN((x) => x + 1));
  const [pct, setPct] = useState<number | null>(null);
  const [err, setErr] = useState("");
  const rows = rowsOf(list.data, "items", "files");

  async function add(file: File | undefined) {
    if (!file) return;
    setErr("");
    if (file.size > 10 * 1024 * 1024) return setErr("A file can be at most 10 MB.");
    if (rows.length >= 5) return setErr("An appeal can hold at most 5 files. Remove one first.");
    if (file.type && !TYPES.includes(file.type))
      return setErr("Use a PDF, PNG, JPEG, plain text or Word file.");
    setPct(0);
    try {
      const up = await uploadMedia(file, null, setPct);
      await act.run(
        P.postEvidence(appealId),
        "POST",
        {
          fileName: up.name || file.name,
          url: up.url,
          mimeType: file.type || undefined,
          size: file.size,
        },
        "File attached.",
      );
    } catch (e) {
      setErr((e as Error).message || "The file could not be sent.");
    } finally {
      setPct(null);
    }
  }

  return (
    <div className="space-y-4">
      <Banner>
        Attach proof to your appeal: a screenshot, a doctor’s note, your notes. Up to 5 files of 10
        MB each (PDF, PNG, JPEG, text or Word).
      </Banner>
      <AppealPick staff={false} value={appealId} onChange={setAppealId} />
      {appealId && (
        <>
          <Panel title="Add a file">
            <label className="block text-sm font-medium">
              File
              <input
                type="file"
                accept=".pdf,.png,.jpg,.jpeg,.txt,.docx"
                disabled={pct !== null || rows.length >= 5}
                className="mt-1 block min-h-[44px] w-full text-sm"
                onChange={(e) => void add(e.target.files?.[0])}
              />
            </label>
            {pct !== null && (
              <p role="status" className="text-xs">
                Sending… {pct}%
              </p>
            )}
            {rows.length >= 5 && (
              <p className="text-xs text-ink/60">The limit of 5 files is reached.</p>
            )}
            {err && <State tone="danger">{err}</State>}
            {act.err && <State tone="danger">{act.err}</State>}
          </Panel>
          <Section title={`Attached files (${rows.length} of 5)`}>
            <Loaded q={list}>
              {() =>
                rows.length === 0 ? (
                  <Empty>No files attached yet.</Empty>
                ) : (
                  <ul className="space-y-2">
                    {rows.map((f) => (
                      <li
                        key={str(f.id)}
                        className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-3 text-sm"
                      >
                        <span>
                          {str(f.fileName)}
                          <span className="block text-xs text-ink/60">
                            {stamp(str(f.createdAt))}
                          </span>
                        </span>
                        <span className="flex gap-3">
                          {str(f.url) && (
                            <a
                              className="min-h-[44px] underline"
                              href={str(f.url)}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              Open
                            </a>
                          )}
                          <TwoStep
                            label="Remove"
                            sure="Yes, remove"
                            danger
                            onYes={() =>
                              void act.run(
                                P.postEvidenceRemove(str(f.id)),
                                "POST",
                                undefined,
                                "File removed.",
                              )
                            }
                          />
                        </span>
                      </li>
                    ))}
                  </ul>
                )
              }
            </Loaded>
          </Section>
        </>
      )}
    </div>
  );
}
