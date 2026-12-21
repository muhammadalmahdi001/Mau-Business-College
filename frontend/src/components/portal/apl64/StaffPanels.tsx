// A64 APL — running appeals: answering grade questions, giving each appeal a fair reviewer, keeping sensitive ones confidential, telling learners the outcome, reporting, retention, and the stages of the process.
// Real routes (under /registry-apl40): GET /clarification/mine, POST /clarification/:id/answer, GET /cases/mine, GET /cases/:id, POST /cases/:id/assign, GET /cases/:id/suggest,
// POST /cases/:id/assign-independent, GET /cases/:id/conflicts/:reviewer, GET /cases/:id/candidates, POST /outcome/:id/notify, POST /confidential/:id, POST /confidential/:id/lift,
// GET /confidential, POST /report, GET /retention/plan, POST /retention/enforce, GET|POST /workflow, GET /workflow/history, POST /workflow/rollback.
import { useEffect, useState } from "react";
import { confirmAction } from "../../../lib/confirmAction";
import { Loaded, useAction, useGet } from "../ui51";
import { Check, Field, StatusPill, TwoStep, stamp } from "../ui56";
import { Banner, Empty, asArr, bool, num, rec, str, type Rec } from "../ui57";
import { PersonPicker, useDirectory } from "../ui58";
import { Go, Panel, Tally } from "../ui59";
import { FormCard, RowGrid, State } from "../ui60";
import { AutoTable } from "../ui61";
import { ResultView, Section, Stat, Stats, useResult, whole } from "../ui62";
import { P } from "./aplRoutes";
import { AppealPick, rowsOf } from "./aplShared";

export function AnswerQuestionsPanel() {
  const [n, setN] = useState(0);
  const q = useGet<unknown>(P.getClarificationMine, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const [open, setOpen] = useState("");
  const [text, setText] = useState("");
  const rows = rowsOf(q.data, "items", "requests");
  const waiting = rows.filter((r) => !str(r.answer ?? r.answerText)).length;
  return (
    <div className="space-y-4">
      <Banner>
        Questions from learners about how a grade was worked out. A clear, kind answer often settles
        it without a formal appeal.
      </Banner>
      <Tally
        items={[
          { k: "Questions", v: rows.length },
          { k: "Waiting for an answer", v: waiting, tone: waiting ? "warn" : "ok" },
        ]}
      />
      <Loaded q={q}>
        {() =>
          rows.length === 0 ? (
            <Empty>No questions are waiting.</Empty>
          ) : (
            <ul className="space-y-3">
              {rows.map((r) => {
                const id = str(r.id);
                const done = !!str(r.answer ?? r.answerText);
                return (
                  <li key={id} className="rounded border border-line bg-white p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs text-ink/60">
                        {str(r.studentName)} · {stamp(str(r.createdAt))}
                      </span>
                      <StatusPill status={str(r.status)} />
                    </div>
                    <p className="mt-1">{str(r.question)}</p>
                    {done && (
                      <p className="mt-2 rounded bg-sand p-2">{str(r.answer ?? r.answerText)}</p>
                    )}
                    {!done &&
                      (open === id ? (
                        <div className="mt-2 space-y-2 border-t border-line pt-2">
                          <Field
                            label="Your answer"
                            value={text}
                            onChange={setText}
                            area
                            rows={4}
                            max={3000}
                          />
                          <div className="flex gap-2">
                            <Go
                              busy={act.busy}
                              disabled={text.trim().length < 10}
                              onClick={async () => {
                                if (
                                  await act.run(
                                    P.postClarificationAnswer(id),
                                    "POST",
                                    { text: text.trim() },
                                    "Answer sent.",
                                  )
                                ) {
                                  setOpen("");
                                  setText("");
                                }
                              }}
                            >
                              Send the answer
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
                            setText("");
                          }}
                        >
                          Answer
                        </Go>
                      ))}
                  </li>
                );
              })}
            </ul>
          )
        }
      </Loaded>
      {act.err && <State tone="danger">{act.err}</State>}
      {act.msg && (
        <p role="status" className="text-sm text-green-800">
          {act.msg}
        </p>
      )}
    </div>
  );
}

export function MyCasesPanel() {
  const q = useGet<unknown>(P.getCasesMine);
  const rows = rowsOf(q.data, "items", "cases");
  return (
    <div className="space-y-4">
      <Banner>
        Appeals that have been given to you to review. Open the appeal in the Appeals page to read
        it and record your decision.
      </Banner>
      <Loaded q={q}>
        {() =>
          rows.length === 0 ? (
            <Empty>No appeal is waiting for your review.</Empty>
          ) : (
            <AutoTable
              caption="Appeals for me to review"
              rows={rows.map((c) => ({
                Appeal: str(c.appealId).slice(0, 10),
                Due: stamp(str(c.dueAt)),
                Status: str(c.status),
                Assigned: stamp(str(c.assignedAt ?? c.createdAt)),
              }))}
            />
          )
        }
      </Loaded>
    </div>
  );
}

const REVIEWER_ROLES = [
  "DEPARTMENT_HEAD",
  "PROGRAMME_COORDINATOR",
  "EXAMINATION_OFFICER",
  "QA_OFFICER",
  "DEPUTY_PRINCIPAL",
  "REGISTRAR",
];

export function AssignReviewerPanel() {
  const [appealId, setAppealId] = useState("");
  const [n, setN] = useState(0);
  const cases = useGet<unknown>(appealId ? P.getCases(appealId) : null, [appealId, n]);
  const cands = useGet<unknown>(appealId ? P.getCasesCandidates(appealId) : null, [appealId, n]);
  const suggest = useGet<unknown>(appealId ? P.getCasesSuggest(appealId) : null, [appealId, n]);
  const dir = useDirectory();
  const [who, setWho] = useState("");
  const check = useResult<Rec>();
  const act = useAction(() => setN((x) => x + 1));
  const caseRows = rowsOf(cases.data, "items", "cases");
  const candRows = rowsOf(cands.data, "items", "candidates");
  const sg = rec(suggest.data);
  return (
    <div className="space-y-4">
      <Banner>
        A reviewer must be fair: not the learner, not the person who marked the work, and not
        someone with a stake in the result. Candidates with a conflict are shown, with the reason.
        The system can pick the least busy reviewer without a conflict.
      </Banner>
      <AppealPick
        staff
        value={appealId}
        onChange={(v) => {
          setAppealId(v);
          setWho("");
          check.clear();
        }}
      />
      {appealId && (
        <>
          <Section title="Reviewers on this appeal">
            <Loaded q={cases}>
              {() => (
                <AutoTable
                  caption="Assignments"
                  rows={caseRows.map((c) => ({
                    Reviewer: str(c.reviewerName ?? c.reviewerUserId).slice(0, 30),
                    Assigned: stamp(str(c.assignedAt ?? c.createdAt)),
                    Due: stamp(str(c.dueAt)),
                    Status: str(c.status),
                  }))}
                  empty="No reviewer has been assigned yet."
                />
              )}
            </Loaded>
          </Section>
          <Section title="Pick the fairest reviewer for me">
            <Loaded q={suggest}>
              {() => (
                <div className="space-y-2">
                  {str(sg.reviewerName ?? rec(sg.reviewer).fullName) ? (
                    <State tone="ok">
                      Suggested:{" "}
                      <strong>{str(sg.reviewerName ?? rec(sg.reviewer).fullName)}</strong>
                      {sg.openCases !== undefined && ` (${num(sg.openCases)} open cases)`}
                    </State>
                  ) : (
                    <State tone="warn">
                      {str(sg.message) || "No reviewer is free of conflicts right now."}
                    </State>
                  )}
                  <Go
                    busy={act.busy}
                    disabled={!str(sg.reviewerName ?? rec(sg.reviewer).fullName)}
                    onClick={() =>
                      void act.run(
                        P.postCasesAssignIndependent(appealId),
                        "POST",
                        undefined,
                        "The suggested reviewer was assigned.",
                      )
                    }
                  >
                    Assign the suggested reviewer
                  </Go>
                </div>
              )}
            </Loaded>
          </Section>
          <Section title="Who could review it">
            <Loaded q={cands}>
              {() => (
                <AutoTable
                  caption="Candidates"
                  rows={candRows.map((c) => ({
                    Name: str(c.fullName ?? c.name),
                    Role: str(c.role).replace(/_/g, " ").toLowerCase(),
                    "Open cases": num(c.openCases),
                    Conflict: asArr<unknown>(c.conflicts).length
                      ? asArr<unknown>(c.conflicts).join("; ")
                      : "None",
                  }))}
                  empty="No eligible reviewers."
                />
              )}
            </Loaded>
          </Section>
          <Panel title="Choose a reviewer myself">
            <PersonPicker
              labelText="Reviewer"
              value={who}
              onChange={(v) => {
                setWho(v);
                check.clear();
              }}
              people={dir.people}
              ok={dir.ok}
              roles={REVIEWER_ROLES}
            />
            <div className="flex flex-wrap gap-2">
              <Go
                quiet
                busy={check.busy}
                disabled={!who}
                onClick={() => void check.run(P.getCasesConflicts(appealId, who))}
              >
                Check for a conflict
              </Go>
              <Go
                busy={act.busy}
                disabled={!who}
                onClick={() =>
                  void act.run(
                    P.postCasesAssign(appealId),
                    "POST",
                    { reviewerUserId: who },
                    "Reviewer assigned.",
                  )
                }
              >
                Assign this person
              </Go>
            </div>
            {!who && <p className="text-xs text-ink/60">Choose a person first.</p>}
            {check.data &&
              (asArr<unknown>(rec(check.data).conflicts ?? rec(check.data).reasons).length ? (
                <State tone="danger">
                  Conflict:{" "}
                  {asArr<unknown>(rec(check.data).conflicts ?? rec(check.data).reasons).join("; ")}
                </State>
              ) : (
                <State tone="ok">No conflict found.</State>
              ))}
            {check.err && <State tone="danger">{check.err}</State>}
            {act.err && <State tone="danger">{act.err}</State>}
            {act.msg && (
              <p role="status" className="text-sm text-green-800">
                {act.msg}
              </p>
            )}
          </Panel>
        </>
      )}
    </div>
  );
}

export function OutcomePanel() {
  const [appealId, setAppealId] = useState("");
  const res = useResult<Rec>();
  return (
    <div className="space-y-4">
      <Banner>
        When an appeal is decided, tell the learner. The message states the outcome, the reason for
        it, and what they can do next if they disagree. Telling them twice is safe.
      </Banner>
      <AppealPick
        staff
        value={appealId}
        onChange={(v) => {
          setAppealId(v);
          res.clear();
        }}
        label="Which decided appeal?"
      />
      {appealId && (
        <TwoStep
          label="Tell the learner the outcome"
          sure="Yes, send the message"
          onYes={() => void res.run(P.postOutcomeNotify(appealId), "POST")}
        />
      )}
      {res.err && <State tone="danger">{res.err}</State>}
      {res.data && <ResultView data={res.data} caption="Message sent" />}
    </div>
  );
}

export function ConfidentialPanel() {
  const [n, setN] = useState(0);
  const list = useGet<unknown>(P.getConfidential, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const [appealId, setAppealId] = useState("");
  const [reason, setReason] = useState("");
  const rows = rowsOf(list.data, "items", "appeals");
  const problem = !appealId
    ? "Choose the appeal."
    : reason.trim().length < 10
      ? "Say why it is confidential (at least 10 letters)."
      : "";
  return (
    <div className="space-y-4">
      <Banner tone="warn">
        A confidential appeal hides its reason, decision and evidence from everyone except the
        learner, the reviewers and senior records staff. Use it for sensitive matters such as
        harassment or health.
      </Banner>
      <FormCard
        title="Mark an appeal confidential"
        submit="Make it confidential"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        danger
        disabled={!!problem}
        onSubmit={async () => {
          const ok = await act.run(
            P.postConfidential(appealId),
            "POST",
            { reason: reason.trim() },
            "The appeal is now confidential.",
          );
          if (ok) {
            setReason("");
            setAppealId("");
          }
        }}
      >
        {problem && <p className="text-xs text-ink/60">This is off because: {problem}</p>}
        <AppealPick staff value={appealId} onChange={setAppealId} />
        <Field
          label="Why is it confidential?"
          value={reason}
          onChange={setReason}
          area
          rows={2}
          max={500}
        />
      </FormCard>
      <Section title={`Confidential appeals (${rows.length})`}>
        <Loaded q={list}>
          {() =>
            rows.length === 0 ? (
              <Empty>No appeal is marked confidential.</Empty>
            ) : (
              <ul className="space-y-2">
                {rows.map((a) => (
                  <li
                    key={str(a.id)}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-3 text-sm"
                  >
                    <span>
                      {str(a.id).slice(0, 10)}{" "}
                      <span className="text-xs text-ink/60">
                        · {str(a.status)} · since {stamp(str(a.confidentialAt ?? a.createdAt))}
                      </span>
                    </span>
                    <TwoStep
                      label="Lift confidentiality"
                      sure="Yes, lift it"
                      onYes={() =>
                        void act.run(
                          P.postConfidentialLift(str(a.id)),
                          "POST",
                          undefined,
                          "No longer confidential.",
                        )
                      }
                    />
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Section>
    </div>
  );
}

export function AppealReportPanel() {
  const [period, setPeriod] = useState("");
  const res = useResult<Rec>();
  const periodOk = !period || /^\d{4}(-(0[1-9]|1[0-2]|Q[1-4]))?$/.test(period);
  const r = rec(res.data);
  const rows = asArr<Rec>(r.rows ?? r.table);
  return (
    <div className="space-y-4">
      <Banner>
        A summary of appeals for a year, a quarter or a month: how many, how they ended, and how
        long they took against the target.
      </Banner>
      <Field
        label="Period (optional)"
        value={period}
        onChange={setPeriod}
        placeholder="2026, 2026-Q2 or 2026-05"
        hint={periodOk ? "Leave empty for everything." : "Use 2026, 2026-Q2 or 2026-05."}
      />
      <Go
        busy={res.busy}
        disabled={!periodOk}
        onClick={() => void res.run(P.postReport, "POST", period ? { period } : {})}
      >
        Make the report
      </Go>
      {res.err && <State tone="danger">{res.err}</State>}
      {res.data &&
        (rows.length ? (
          <AutoTable caption="Appeals report" rows={rows} />
        ) : (
          <ResultView data={res.data} caption="Appeals report" />
        ))}
    </div>
  );
}

export function AppealRetentionPanel() {
  const plan = useGet<unknown>(P.getRetentionPlan);
  const res = useResult<Rec>();
  const [sure, setSure] = useState(false);
  const p = rec(plan.data);
  const count = num(p.eligible ?? p.count ?? asArr<unknown>(p.appeals).length);
  return (
    <div className="space-y-4">
      <Banner tone="warn">
        Decided appeals are kept for a set number of years. After that their text is replaced by a
        removal notice, but the fact of the appeal and its outcome stay. This cannot be undone.
      </Banner>
      <Loaded q={plan}>
        {() => (
          <div className="space-y-3">
            <Stats>
              <Stat label="Years kept" value={num(p.years, 0) || "—"} />
              <Stat label="Due for removal" value={count} tone={count ? "warn" : "ok"} />
              <Stat label="Cut-off date" value={str(p.cutoff) ? stamp(str(p.cutoff)) : "—"} />
            </Stats>
            <Check
              label="I have read the plan and I want the text of these appeals removed"
              checked={sure}
              onChange={setSure}
            />
            <Go
              danger
              busy={res.busy}
              disabled={!sure || count === 0}
              onClick={async () => {
                if (await confirmAction(`Remove the text of ${count} appeal(s) for good?`)) {
                  await res.run(P.postRetentionEnforce, "POST", { confirm: true });
                  plan.reload();
                  setSure(false);
                }
              }}
            >
              Remove them now
            </Go>
            {count === 0 && <p className="text-xs text-ink/60">Nothing is due for removal.</p>}
            {res.err && <State tone="danger">{res.err}</State>}
            {res.data && <ResultView data={res.data} caption="Removed" />}
          </div>
        )}
      </Loaded>
    </div>
  );
}

type Stage = Record<string, string>;
const DEFAULT: Stage[] = [
  { key: "filed", label: "Filed", slaDays: "1" },
  { key: "assigned", label: "Reviewer assigned", slaDays: "3" },
  { key: "review", label: "Under review", slaDays: "10" },
  { key: "decided", label: "Decided", slaDays: "2" },
];

export function WorkflowPanel() {
  const [n, setN] = useState(0);
  const active = useGet<unknown>(P.getWorkflow, [n]);
  const history = useGet<unknown>(P.getWorkflowHistory, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const [stages, setStages] = useState<Stage[]>(DEFAULT);
  const [note, setNote] = useState("");
  const a = rec(active.data);
  useEffect(() => {
    const s = asArr<Rec>(a.stages);
    if (s.length)
      setStages(
        s.map((x) => ({ key: str(x.key), label: str(x.label), slaDays: String(num(x.slaDays)) })),
      );
  }, [a.version, active.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const keys = stages.map((s) => (s.key ?? "").trim());
  const total = stages.reduce((t, s) => t + (whole(s.slaDays ?? "") ?? 0), 0);
  const problem =
    stages.length < 3 || stages.length > 10
      ? "Use 3 to 10 stages."
      : keys[0] !== "filed"
        ? "The first stage must have the key “filed”."
        : keys[keys.length - 1] !== "decided"
          ? "The last stage must have the key “decided”."
          : new Set(keys).size !== keys.length
            ? "Two stages share a key."
            : stages.some((s) => !/^[a-z_]{2,20}$/.test((s.key ?? "").trim()))
              ? "Keys use lowercase letters and underscores."
              : stages.some((s) => !(s.label ?? "").trim())
                ? "Every stage needs a name."
                : stages.some((s) => {
                      const d = whole(s.slaDays ?? "");
                      return d === null || d < 0 || d > 60;
                    })
                  ? "Days for each stage are a whole number from 0 to 60."
                  : note.trim().length < 5
                    ? "Say what you changed and why."
                    : "";
  const versions = rowsOf(history.data, "items", "versions");
  return (
    <div className="space-y-4">
      <Banner>
        The stages every appeal moves through, and the days allowed at each. Publishing a new
        version applies to new appeals; older versions can be restored.
      </Banner>
      <Loaded q={active}>
        {() => (
          <Tally
            items={[
              { k: "Version in use", v: num(a.version) || "default" },
              { k: "Total days allowed", v: total },
            ]}
          />
        )}
      </Loaded>
      <FormCard
        title="Publish the stages"
        submit="Publish this version"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem}
        onSubmit={() =>
          act.run(
            P.postWorkflow,
            "POST",
            {
              stages: stages.map((s) => ({
                key: s.key.trim(),
                label: s.label.trim(),
                slaDays: Number(s.slaDays),
              })),
              note: note.trim(),
            },
            "New version published.",
          )
        }
      >
        {problem && <p className="text-xs text-ink/60">Publishing is off because: {problem}</p>}
        <RowGrid
          label="Stages, in order"
          columns={[
            { key: "key", head: "Key", width: "w-28" },
            { key: "label", head: "Name shown", width: "w-1/3" },
            { key: "slaDays", head: "Days allowed", type: "number", width: "w-24" },
          ]}
          rows={stages}
          onChange={setStages}
          blank={{ key: "", label: "", slaDays: "3" }}
          max={10}
          addLabel="Add a stage"
        />
        <Field label="What changed and why" value={note} onChange={setNote} max={300} />
      </FormCard>
      <Section title="Earlier versions">
        <Loaded q={history}>
          {() =>
            versions.length === 0 ? (
              <Empty>No earlier versions.</Empty>
            ) : (
              <ul className="space-y-2">
                {versions.map((v) => (
                  <li
                    key={str(v.version)}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-3 text-sm"
                  >
                    <span>
                      Version {num(v.version)}
                      <span className="block text-xs text-ink/60">
                        {stamp(str(v.createdAt))} · {str(v.note)} ·{" "}
                        {asArr<unknown>(v.stages).length} stages
                      </span>
                    </span>
                    {num(v.version) !== num(a.version) && (
                      <TwoStep
                        label="Go back to this"
                        sure="Yes, restore"
                        onYes={() =>
                          void act.run(
                            P.postWorkflowRollback,
                            "POST",
                            { version: num(v.version) },
                            "Restored.",
                          )
                        }
                      />
                    )}
                    {bool(v.active) && <StatusPill status="active" />}
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Section>
    </div>
  );
}
