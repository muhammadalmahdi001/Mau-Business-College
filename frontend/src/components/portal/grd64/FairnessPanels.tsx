// A64 GRD — fairness and control around results: work that was not handed in, resits, special consideration, links to integrity cases, locking grades, and reopening them.
// Real routes (under /grade-ops): GET /missing/:assessmentId, POST /missing, GET /reassessments/:assessmentId, POST /reassessments,
// GET|POST /considerations, POST /considerations/mine, POST /considerations/:id/decide, GET|POST /integrity-links, POST /integrity-links/:id/clear,
// GET /locks/:assessmentId/report, POST|DELETE /locks/:assessmentId, GET|POST /reopenings, POST /reopenings/sweep, POST /reopenings/:id/decide.
import { useState } from "react";
import { confirmAction } from "../../../lib/confirmAction";
import { Loaded, useAction, useGet } from "../ui51";
import { Check, Field, StatusPill, TwoStep, stamp } from "../ui56";
import { Banner, Empty, Segmented, num, rec, str, type Rec } from "../ui57";
import { Go, Panel, Tally } from "../ui59";
import { FormCard, Select, State } from "../ui60";
import { AutoTable } from "../ui61";
import { NumBox, ResultView, Section, Stat, Stats, useResult } from "../ui62";
import { G } from "./grdRoutes";
import { AssessmentChoice, SubmissionChoice, rowsOf } from "./grdShared";

const TREAT = [
  { id: "zero", label: "Counts as zero" },
  { id: "excused", label: "Excused: left out of the average" },
  { id: "deferred", label: "Deferred: to be done later" },
  { id: "incomplete", label: "Marked incomplete" },
];

export function MissingWorkPanel() {
  const [aid, setAid] = useState("");
  const [n, setN] = useState(0);
  const list = useGet<unknown>(aid ? G.getMissing(aid) : null, [aid, n]);
  const act = useAction(() => setN((x) => x + 1));
  const [user, setUser] = useState("");
  const [treat, setTreat] = useState("zero");
  const [reason, setReason] = useState("");
  const rows = rowsOf(list.data, "items", "missing");
  const problem = !aid
    ? "Choose the assessment."
    : !user
      ? "Choose the learner."
      : reason.trim().length < 5
        ? "Give a reason (at least 5 letters)."
        : reason.length > 500
          ? "Keep it under 500 letters."
          : "";
  return (
    <div className="space-y-4">
      <Banner>
        What should happen to a learner who did not hand in or sit an assessment? Record the
        decision, with the reason, so the gradebook treats it the same way everywhere.
      </Banner>
      <AssessmentChoice
        value={aid}
        onChange={(v) => {
          setAid(v);
          setUser("");
        }}
      />
      {aid && (
        <FormCard
          title="Record how missing work is treated"
          submit="Record it"
          busy={act.busy}
          msg={act.msg}
          err={act.err}
          disabled={!!problem}
          onSubmit={async () => {
            const ok = await act.run(
              G.postMissing,
              "POST",
              { assessmentId: aid, studentUserId: user, treatment: treat, reason: reason.trim() },
              "Recorded.",
            );
            if (ok) {
              setReason("");
              setUser("");
            }
          }}
        >
          {problem && <p className="text-xs text-ink/60">Recording is off because: {problem}</p>}
          <SubmissionChoice
            assessmentId={aid}
            value={user}
            onChange={setUser}
            by="user"
            label="Learner"
          />
          <Select label="Treatment" value={treat} onChange={setTreat} options={TREAT} />
          <Field label="Reason" value={reason} onChange={setReason} area rows={2} max={500} />
        </FormCard>
      )}
      {aid && (
        <Section title="Decisions so far">
          <Loaded q={list}>
            {() => (
              <AutoTable
                caption="Missing work"
                rows={rows.map((r) => ({
                  Learner: str(r.studentName ?? r.studentUserId).slice(0, 30),
                  Treatment:
                    TREAT.find((t) => t.id === str(r.treatment))?.label ?? str(r.treatment),
                  Reason: str(r.reason),
                  Recorded: stamp(str(r.createdAt)),
                }))}
                empty="No decisions recorded."
              />
            )}
          </Loaded>
        </Section>
      )}
    </div>
  );
}

export function ResitsPanel() {
  const [aid, setAid] = useState("");
  const [n, setN] = useState(0);
  const list = useGet<unknown>(aid ? G.getReassessments(aid) : null, [aid, n]);
  const act = useAction(() => setN((x) => x + 1));
  const [user, setUser] = useState("");
  const [score, setScore] = useState("");
  const [cap, setCap] = useState(true);
  const s = Number(score);
  const problem = !user
    ? "Choose the learner."
    : score === "" || !Number.isFinite(s) || s < 0
      ? "Type the resit mark."
      : "";
  const rows = rowsOf(list.data, "items", "reassessments");
  return (
    <div className="space-y-4">
      <Banner>
        Record a resit result. By default a resit is capped at the pass mark, so a learner who
        passes on a resit gets the pass mark rather than a higher score. Untick the box only when
        the rules allow a full mark.
      </Banner>
      <AssessmentChoice
        value={aid}
        onChange={(v) => {
          setAid(v);
          setUser("");
        }}
      />
      {aid && (
        <FormCard
          title="Record a resit"
          submit="Record the resit"
          busy={act.busy}
          msg={act.msg}
          err={act.err}
          disabled={!!problem}
          onSubmit={async () => {
            const ok = await act.run(
              G.postReassessments,
              "POST",
              { assessmentId: aid, studentUserId: user, attemptScore: s, capAtPass: cap },
              "Resit recorded.",
            );
            if (ok) {
              setScore("");
              setUser("");
            }
          }}
        >
          {problem && <p className="text-xs text-ink/60">Recording is off because: {problem}</p>}
          <SubmissionChoice
            assessmentId={aid}
            value={user}
            onChange={setUser}
            by="user"
            label="Learner"
          />
          <NumBox label="Mark in the resit" value={score} onChange={setScore} min={0} step={0.5} />
          <Check label="Cap the mark at the pass mark" checked={cap} onChange={setCap} />
        </FormCard>
      )}
      {aid && (
        <Section title="Resits recorded">
          <Loaded q={list}>
            {() => (
              <AutoTable
                caption="Resits"
                rows={rows.map((r) => ({
                  Learner: str(r.studentName ?? r.studentUserId).slice(0, 30),
                  "Resit mark": num(r.attemptScore),
                  "Mark kept": num(r.finalScore ?? r.recordedScore),
                  Capped: r.capped === true || r.capAtPass === true ? "Yes" : "No",
                  When: stamp(str(r.createdAt)),
                }))}
                empty="No resits recorded."
              />
            )}
          </Loaded>
        </Section>
      )}
    </div>
  );
}

const SC_KINDS = [
  { id: "illness", label: "Illness" },
  { id: "bereavement", label: "Bereavement" },
  { id: "technical_failure", label: "Technical failure" },
  { id: "accommodation", label: "Needed an adjustment that was not given" },
  { id: "other", label: "Something else" },
];
const SC_OUTCOMES = [
  { id: "resit", label: "Allow a resit without penalty" },
  { id: "exclude", label: "Leave this assessment out of the result" },
  { id: "extension", label: "Give more time" },
];

export function ConsiderationsPanel() {
  const [status, setStatus] = useState<"pending" | "approved" | "refused">("pending");
  const [n, setN] = useState(0);
  const list = useGet<unknown>(`${G.getConsiderations}?status=${status}`, [status, n]);
  const act = useAction(() => setN((x) => x + 1));
  const [aid, setAid] = useState("");
  const [user, setUser] = useState("");
  const [kind, setKind] = useState("illness");
  const [evidence, setEvidence] = useState("");
  const [open, setOpen] = useState("");
  const [outcome, setOutcome] = useState("resit");
  const [note, setNote] = useState("");
  const rows = rowsOf(list.data, "items", "considerations");
  const problem = !aid
    ? "Choose the assessment."
    : !user
      ? "Choose the learner."
      : evidence.trim().length < 10
        ? "Describe the evidence (at least 10 letters)."
        : evidence.length > 2000
          ? "Keep it under 2000 letters."
          : "";
  return (
    <div className="space-y-4">
      <Banner>
        Special consideration is for a learner whose result was hurt by something outside their
        control. Record the request with its evidence; the exams office decides and says what
        happens next.
      </Banner>
      <FormCard
        title="Record a request for a learner"
        submit="Record it"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem}
        onSubmit={async () => {
          const ok = await act.run(
            G.postConsiderations,
            "POST",
            { assessmentId: aid, studentUserId: user, kind, evidenceNote: evidence.trim() },
            "Recorded.",
          );
          if (ok) setEvidence("");
        }}
      >
        {problem && <p className="text-xs text-ink/60">Recording is off because: {problem}</p>}
        <AssessmentChoice
          value={aid}
          onChange={(v) => {
            setAid(v);
            setUser("");
          }}
        />
        {aid && (
          <SubmissionChoice
            assessmentId={aid}
            value={user}
            onChange={setUser}
            by="user"
            label="Learner"
          />
        )}
        <Select label="What happened?" value={kind} onChange={setKind} options={SC_KINDS} />
        <Field label="Evidence" value={evidence} onChange={setEvidence} area rows={4} max={2000} />
      </FormCard>
      <Segmented
        name="sc-status"
        value={status}
        onChange={(v) => setStatus(v as typeof status)}
        options={[
          { id: "pending", label: "Waiting" },
          { id: "approved", label: "Approved" },
          { id: "refused", label: "Refused" },
        ]}
      />
      <Loaded q={list}>
        {() =>
          rows.length === 0 ? (
            <Empty>No requests here.</Empty>
          ) : (
            <ul className="space-y-2">
              {rows.map((r) => (
                <li key={str(r.id)} className="rounded border border-line bg-white p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">
                      {str(r.studentName)}{" "}
                      <span className="text-xs text-ink/60">
                        {SC_KINDS.find((k) => k.id === str(r.kind))?.label ?? str(r.kind)}
                      </span>
                    </span>
                    <StatusPill status={str(r.status)} />
                  </div>
                  <p className="mt-1">{str(r.evidenceNote)}</p>
                  {str(r.outcome) && (
                    <p className="text-xs text-ink/70">
                      Outcome:{" "}
                      {SC_OUTCOMES.find((o) => o.id === str(r.outcome))?.label ?? str(r.outcome)}
                    </p>
                  )}
                  {str(r.status) === "pending" &&
                    (open === str(r.id) ? (
                      <div className="mt-2 space-y-2 border-t border-line pt-2">
                        <Select
                          label="If approved, what happens?"
                          value={outcome}
                          onChange={setOutcome}
                          options={SC_OUTCOMES}
                        />
                        <Field
                          label="Note (required if refusing)"
                          value={note}
                          onChange={setNote}
                          max={500}
                        />
                        <div className="flex flex-wrap gap-2">
                          <Go
                            busy={act.busy}
                            onClick={async () => {
                              if (
                                await act.run(
                                  G.postConsiderationsDecide(str(r.id)),
                                  "POST",
                                  { approve: true, outcome, note: note.trim() || null },
                                  "Approved.",
                                )
                              )
                                setOpen("");
                            }}
                          >
                            Approve
                          </Go>
                          <Go
                            quiet
                            danger
                            busy={act.busy}
                            disabled={!note.trim()}
                            onClick={async () => {
                              if (
                                await act.run(
                                  G.postConsiderationsDecide(str(r.id)),
                                  "POST",
                                  { approve: false, outcome: null, note: note.trim() },
                                  "Refused.",
                                )
                              )
                                setOpen("");
                            }}
                          >
                            Refuse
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
                          setOpen(str(r.id));
                          setNote("");
                        }}
                      >
                        Decide
                      </Go>
                    ))}
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </div>
  );
}

export function AskConsiderationPanel() {
  const [aid, setAid] = useState("");
  const [kind, setKind] = useState("illness");
  const [evidence, setEvidence] = useState("");
  const act = useAction();
  const problem = !aid
    ? "Choose the assessment."
    : evidence.trim().length < 20
      ? "Tell us what happened (at least 20 letters)."
      : evidence.length > 2000
        ? "Keep it under 2000 letters."
        : "";
  return (
    <div className="space-y-4">
      <Banner>
        Something outside your control hurt your result, such as illness, a death in the family or a
        failure of the system? Ask for special consideration. Say what happened and what proof you
        can show. You will be told the decision.
      </Banner>
      <FormCard
        title="Ask for special consideration"
        submit="Send my request"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem}
        onSubmit={async () => {
          const ok = await act.run(
            G.postConsiderationsMine,
            "POST",
            { assessmentId: aid, kind, evidenceNote: evidence.trim() },
            "Request sent.",
          );
          if (ok) setEvidence("");
        }}
      >
        {problem && <p className="text-xs text-ink/60">Sending is off because: {problem}</p>}
        <AssessmentChoice value={aid} onChange={setAid} />
        <Select label="What happened?" value={kind} onChange={setKind} options={SC_KINDS} />
        <Field
          label="Describe it and any proof you can show"
          value={evidence}
          onChange={setEvidence}
          area
          rows={5}
          max={2000}
        />
      </FormCard>
    </div>
  );
}

const EFFECTS = [
  { id: "hold", label: "Hold the mark until the case ends" },
  { id: "zero", label: "Score zero" },
  { id: "cap", label: "Cap the mark" },
  { id: "none", label: "No effect on the mark" },
];

export function IntegrityLinksPanel() {
  const [status, setStatus] = useState<"active" | "cleared">("active");
  const [n, setN] = useState(0);
  const list = useGet<unknown>(`${G.getIntegrityLinks}?status=${status}`, [status, n]);
  const act = useAction(() => setN((x) => x + 1));
  const [aid, setAid] = useState("");
  const [sid, setSid] = useState("");
  const [caseId, setCaseId] = useState("");
  const [effect, setEffect] = useState("hold");
  const [capPct, setCapPct] = useState("50");
  const cp = Number(capPct);
  const rows = rowsOf(list.data, "items", "links");
  const problem = !sid
    ? "Choose the hand-in."
    : caseId.trim().length < 3
      ? "Type the integrity case reference."
      : effect === "cap" && (!Number.isFinite(cp) || cp < 0 || cp > 100)
        ? "The cap is 0 to 100 percent."
        : "";
  return (
    <div className="space-y-4">
      <Banner>
        When a hand-in is under an academic-integrity case, link it, so its mark is held, capped or
        zeroed until the case is decided. Clearing the link releases the mark.
      </Banner>
      <FormCard
        title="Link a hand-in to a case"
        submit="Link it"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem}
        onSubmit={async () => {
          const ok = await act.run(
            G.postIntegrityLinks,
            "POST",
            {
              submissionId: sid,
              caseId: caseId.trim(),
              effect,
              capPercent: effect === "cap" ? cp : null,
            },
            "Linked.",
          );
          if (ok) setCaseId("");
        }}
      >
        {problem && <p className="text-xs text-ink/60">Linking is off because: {problem}</p>}
        <AssessmentChoice
          value={aid}
          onChange={(v) => {
            setAid(v);
            setSid("");
          }}
        />
        {aid && <SubmissionChoice assessmentId={aid} value={sid} onChange={setSid} />}
        <Field
          label="Case reference"
          value={caseId}
          onChange={setCaseId}
          hint="Copy it from the integrity case page."
        />
        <Select
          label="What happens to the mark?"
          value={effect}
          onChange={setEffect}
          options={EFFECTS}
        />
        {effect === "cap" && (
          <NumBox
            label="Highest mark allowed"
            value={capPct}
            onChange={setCapPct}
            min={0}
            max={100}
            suffix="%"
          />
        )}
      </FormCard>
      <Segmented
        name="il-status"
        value={status}
        onChange={(v) => setStatus(v as typeof status)}
        options={[
          { id: "active", label: "Active" },
          { id: "cleared", label: "Cleared" },
        ]}
      />
      <Loaded q={list}>
        {() =>
          rows.length === 0 ? (
            <Empty>No links here.</Empty>
          ) : (
            <ul className="space-y-2">
              {rows.map((l) => (
                <li
                  key={str(l.id)}
                  className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-3 text-sm"
                >
                  <span>
                    <span className="font-medium">
                      {str(l.studentName ?? l.submissionId).slice(0, 30)}
                    </span>
                    <span className="block text-xs text-ink/60">
                      Case {str(l.caseId).slice(0, 10)} ·{" "}
                      {EFFECTS.find((e) => e.id === str(l.effect))?.label ?? str(l.effect)}
                      {l.capPercent !== null && l.capPercent !== undefined
                        ? ` (${num(l.capPercent)}%)`
                        : ""}
                    </span>
                  </span>
                  {str(l.status) === "active" && (
                    <TwoStep
                      label="Clear the link"
                      sure="Yes, release the mark"
                      onYes={() =>
                        void act.run(
                          G.postIntegrityLinksClear(str(l.id)),
                          "POST",
                          undefined,
                          "Cleared.",
                        )
                      }
                    />
                  )}
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </div>
  );
}

export function LocksPanel() {
  const [aid, setAid] = useState("");
  const [n, setN] = useState(0);
  const report = useGet<unknown>(aid ? G.getLocksReport(aid) : null, [aid, n]);
  const act = useAction(() => setN((x) => x + 1));
  const [reason, setReason] = useState("");
  const r = rec(report.data);
  const locked = r.locked === true || !!str(r.lockedAt);
  return (
    <div className="space-y-4">
      <Banner>
        Locking an assessment’s grades freezes them: no mark can be changed, except through an
        approved override. Lock when results are final; unlock only to correct a real mistake.
      </Banner>
      <AssessmentChoice value={aid} onChange={setAid} />
      {aid && (
        <Loaded q={report}>
          {() => (
            <div className="space-y-3">
              <Stats>
                <Stat
                  label="Grades"
                  value={locked ? "Locked" : "Open"}
                  tone={locked ? "ok" : "warn"}
                />
                <Stat label="Hand-ins" value={num(r.total ?? r.submissions)} />
                <Stat label="Marked" value={num(r.graded ?? r.marked)} />
                <Stat
                  label="Not marked"
                  value={num(r.ungraded ?? r.unmarked)}
                  tone={num(r.ungraded ?? r.unmarked) ? "warn" : "ok"}
                />
              </Stats>
              {!locked ? (
                <FormCard
                  title="Lock the grades"
                  submit="Lock them"
                  busy={act.busy}
                  msg={act.msg}
                  err={act.err}
                  disabled={reason.trim().length < 5}
                  onSubmit={async () => {
                    if (await confirmAction("Lock the grades for this assessment?")) {
                      const ok = await act.run(
                        G.postLocks(aid),
                        "POST",
                        { reason: reason.trim() },
                        "Grades locked.",
                      );
                      if (ok) setReason("");
                    }
                  }}
                >
                  {num(r.ungraded ?? r.unmarked) > 0 && (
                    <State tone="warn">
                      {num(r.ungraded ?? r.unmarked)} hand-in(s) are not marked yet.
                    </State>
                  )}
                  <Field label="Reason" value={reason} onChange={setReason} max={300} />
                </FormCard>
              ) : (
                <Panel
                  title="Unlock the grades"
                  note={`Locked ${str(r.lockedAt) ? stamp(str(r.lockedAt)) : ""}. Unlocking is recorded.`}
                >
                  <TwoStep
                    label="Unlock the grades"
                    sure="Yes, unlock"
                    danger
                    onYes={() =>
                      void act.run(G.deleteLocks(aid), "DELETE", undefined, "Grades unlocked.")
                    }
                  />
                </Panel>
              )}
              {act.err && <State tone="danger">{act.err}</State>}
              {act.msg && locked === false && (
                <p role="status" className="text-sm text-green-800">
                  {act.msg}
                </p>
              )}
              <ResultView
                data={report.data}
                caption="Lock report"
                skip={["total", "graded", "ungraded", "locked", "lockedAt"]}
              />
            </div>
          )}
        </Loaded>
      )}
    </div>
  );
}

export function ReopeningsPanel() {
  const [status, setStatus] = useState<"pending" | "approved" | "refused">("pending");
  const [n, setN] = useState(0);
  const list = useGet<unknown>(`${G.getReopenings}?status=${status}`, [status, n]);
  const act = useAction(() => setN((x) => x + 1));
  const sweep = useResult<Rec>();
  const [aid, setAid] = useState("");
  const [reason, setReason] = useState("");
  const [open, setOpen] = useState("");
  const [note, setNote] = useState("");
  const rows = rowsOf(list.data, "items", "reopenings");
  const problem = !aid
    ? "Choose the assessment."
    : reason.trim().length < 10
      ? "Explain why (at least 10 letters)."
      : reason.length > 1000
        ? "Keep it under 1000 letters."
        : "";
  return (
    <div className="space-y-4">
      <Banner>
        Approved results are closed. To correct one, ask to reopen the grades. A different person
        approves, and an approved reopening lasts a short time before the grades close again by
        themselves.
      </Banner>
      <FormCard
        title="Ask to reopen grades"
        submit="Ask to reopen"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem}
        onSubmit={async () => {
          const ok = await act.run(
            G.postReopenings,
            "POST",
            { assessmentId: aid, reason: reason.trim() },
            "Requested.",
          );
          if (ok) setReason("");
        }}
      >
        {problem && <p className="text-xs text-ink/60">Asking is off because: {problem}</p>}
        <AssessmentChoice value={aid} onChange={setAid} />
        <Field
          label="Why must they be reopened?"
          value={reason}
          onChange={setReason}
          area
          rows={3}
          max={1000}
        />
      </FormCard>
      <Segmented
        name="ro-status"
        value={status}
        onChange={(v) => setStatus(v as typeof status)}
        options={[
          { id: "pending", label: "Waiting" },
          { id: "approved", label: "Open now" },
          { id: "refused", label: "Refused" },
        ]}
      />
      <Loaded q={list}>
        {() =>
          rows.length === 0 ? (
            <Empty>Nothing here.</Empty>
          ) : (
            <ul className="space-y-2">
              {rows.map((r) => (
                <li key={str(r.id)} className="rounded border border-line bg-white p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">
                      {str(r.assessmentTitle ?? r.assessmentId).slice(0, 50)}
                    </span>
                    <StatusPill status={str(r.status)} />
                  </div>
                  <p>{str(r.reason)}</p>
                  <p className="text-xs text-ink/60">
                    Asked by {str(r.requestedByName ?? r.requestedById).slice(0, 30)} ·{" "}
                    {stamp(str(r.createdAt))}
                    {str(r.expiresAt) && ` · closes again ${stamp(str(r.expiresAt))}`}
                  </p>
                  {str(r.status) === "pending" &&
                    (open === str(r.id) ? (
                      <div className="mt-2 space-y-2 border-t border-line pt-2">
                        <Field
                          label="Note (required if refusing)"
                          value={note}
                          onChange={setNote}
                          max={500}
                        />
                        <div className="flex flex-wrap gap-2">
                          <Go
                            busy={act.busy}
                            onClick={async () => {
                              if (
                                await act.run(
                                  G.postReopeningsDecide(str(r.id)),
                                  "POST",
                                  { approve: true, note: note.trim() || null },
                                  "Approved. The grades are open for a short time.",
                                )
                              )
                                setOpen("");
                            }}
                          >
                            Approve
                          </Go>
                          <Go
                            quiet
                            danger
                            busy={act.busy}
                            disabled={!note.trim()}
                            onClick={async () => {
                              if (
                                await act.run(
                                  G.postReopeningsDecide(str(r.id)),
                                  "POST",
                                  { approve: false, note: note.trim() },
                                  "Refused.",
                                )
                              )
                                setOpen("");
                            }}
                          >
                            Refuse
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
                          setOpen(str(r.id));
                          setNote("");
                        }}
                      >
                        Decide
                      </Go>
                    ))}
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
      <Section
        title="Close grades whose time is up"
        note="Reopened grades close by themselves; this does it now."
      >
        <Go
          quiet
          busy={sweep.busy}
          onClick={async () => {
            await sweep.run(G.postReopeningsSweep, "POST");
            list.reload();
          }}
        >
          Close expired reopenings
        </Go>
        {sweep.err && <State tone="danger">{sweep.err}</State>}
        {sweep.data && <ResultView data={sweep.data} caption="Closed" />}
      </Section>
      <Tally items={[{ k: "Shown", v: rows.length }]} />
    </div>
  );
}
