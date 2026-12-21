// A64 GRD — changing or checking marks: overrides that a second person approves, spreadsheet import, a consistency check, and reviewing marks just below a pass.
// Real routes (under /grade-ops): GET|POST /overrides, POST /overrides/:id/decide, GET /imports, POST /imports/preview, POST /imports/:id/commit,
// GET /reconcile/assessment/:id, GET /reconcile/course/:id, GET /borderline/:assessmentId, POST /borderline/:submissionId/review.
import { useState } from "react";
import { confirmAction } from "../../../lib/confirmAction";
import { Loaded, useAction, useGet } from "../ui51";
import { Check, Field, StatusPill, stamp } from "../ui56";
import { Banner, Empty, Segmented, asArr, num, rec, str, type Rec } from "../ui57";
import { Go, Panel, Tally } from "../ui59";
import { FormCard, Select, State } from "../ui60";
import { AutoTable, Choose1, useCourseList } from "../ui61";
import { NumBox, Section, Stat, Stats, useResult } from "../ui62";
import { G } from "./grdRoutes";
import { AssessmentChoice, SubmissionChoice, rowsOf, useSubmissions } from "./grdShared";

type Stage = "pending" | "approved" | "refused";

export function OverridesPanel() {
  const [status, setStatus] = useState<Stage>("pending");
  const [n, setN] = useState(0);
  const list = useGet<unknown>(`${G.getOverrides}?status=${status}`, [status, n]);
  const act = useAction(() => setN((x) => x + 1));
  const [aid, setAid] = useState("");
  const [sid, setSid] = useState("");
  const subs = useSubmissions(aid);
  const [score, setScore] = useState("");
  const [reason, setReason] = useState("");
  const [open, setOpen] = useState("");
  const [note, setNote] = useState("");
  const current = subs.rows.find((r) => r.id === sid);
  const s = Number(score);
  const problem = !sid
    ? "Choose the hand-in."
    : score === "" || !Number.isFinite(s) || s < 0
      ? "Type the new mark."
      : current?.score !== null && current?.score !== undefined && s === current.score
        ? "That is the mark already."
        : reason.trim().length < 10
          ? "Give a reason (at least 10 letters)."
          : reason.length > 1000
            ? "Keep it under 1000 letters."
            : "";
  const rows = rowsOf(list.data, "items", "overrides");
  return (
    <div className="space-y-4">
      <Banner>
        Once marks are final, changing one needs two people: one asks, and a different person with
        the right role approves. Both are recorded. You cannot approve your own request.
      </Banner>
      <FormCard
        title="Ask to change a mark"
        submit="Ask for approval"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem}
        onSubmit={async () => {
          const ok = await act.run(
            G.postOverrides,
            "POST",
            { submissionId: sid, newScore: s, reason: reason.trim() },
            "Requested. Someone else must approve it.",
          );
          if (ok) {
            setScore("");
            setReason("");
          }
        }}
      >
        {problem && <p className="text-xs text-ink/60">Asking is off because: {problem}</p>}
        <AssessmentChoice
          value={aid}
          onChange={(v) => {
            setAid(v);
            setSid("");
          }}
        />
        {aid && <SubmissionChoice assessmentId={aid} value={sid} onChange={setSid} />}
        <NumBox
          label="New mark"
          value={score}
          onChange={setScore}
          min={0}
          step={0.5}
          hint={current?.score != null ? `The current mark is ${current.score}.` : undefined}
        />
        <Field
          label="Why should it change?"
          value={reason}
          onChange={setReason}
          area
          rows={3}
          max={1000}
        />
      </FormCard>
      <Segmented<Stage>
        name="ovr-status"
        value={status}
        onChange={setStatus}
        options={[
          { id: "pending", label: "Waiting" },
          { id: "approved", label: "Approved" },
          { id: "refused", label: "Refused" },
        ]}
      />
      <Loaded q={list}>
        {() =>
          rows.length === 0 ? (
            <Empty>No override requests here.</Empty>
          ) : (
            <ul className="space-y-2">
              {rows.map((r) => (
                <li key={str(r.id)} className="rounded border border-line bg-white p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">
                      {str(r.studentName)}{" "}
                      <span className="text-xs text-ink/60">{str(r.assessmentTitle)}</span>
                    </span>
                    <StatusPill status={str(r.status)} />
                  </div>
                  <p>
                    Mark {num(r.oldScore)} → <strong>{num(r.newScore)}</strong> · asked by{" "}
                    {str(r.requestedByName ?? r.requestedById).slice(0, 30)} ·{" "}
                    {stamp(str(r.createdAt))}
                  </p>
                  <p className="text-ink/80">{str(r.reason)}</p>
                  {str(r.decisionNote) && (
                    <p className="text-xs text-ink/70">Decision: {str(r.decisionNote)}</p>
                  )}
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
                                  G.postOverridesDecide(str(r.id)),
                                  "POST",
                                  { approve: true, note: note.trim() || null },
                                  "Approved. The mark is changed.",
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
                                  G.postOverridesDecide(str(r.id)),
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
    </div>
  );
}

type Preview = { id?: string; ok?: Rec[]; errors?: Rec[]; total?: number };

export function ImportPanel() {
  const [aid, setAid] = useState("");
  const [csv, setCsv] = useState("");
  const [fileName, setFileName] = useState("");
  const [n, setN] = useState(0);
  const list = useGet<unknown>(aid ? `${G.getImports}?assessmentId=${aid}` : G.getImports, [
    aid,
    n,
  ]);
  const prev = useResult<Preview>();
  const commit = useResult<Rec>();
  const [partial, setPartial] = useState(false);
  const p = rec(prev.data);
  const ok = asArr<Rec>(p.ok ?? p.rows);
  const errors = asArr<Rec>(p.errors);
  const importId = str(p.id ?? p.importId);
  const imports = rowsOf(list.data, "items", "imports");

  async function pick(f: File | undefined) {
    if (!f) return;
    prev.clear();
    commit.clear();
    if (f.size > 400_000) {
      setCsv("");
      setFileName(`${f.name} (too large)`);
      return;
    }
    setFileName(f.name);
    setCsv(await f.text());
  }

  const tooBig = csv.length > 400_000;
  return (
    <div className="space-y-4">
      <Banner>
        Bring marks in from a spreadsheet saved as CSV. The first row needs “student number” and
        “score” columns, and may have “feedback”. Nothing is saved until you have looked at the
        preview and confirmed. Up to 2000 rows.
      </Banner>
      <AssessmentChoice
        value={aid}
        onChange={(v) => {
          setAid(v);
          prev.clear();
          commit.clear();
        }}
      />
      {aid && (
        <Panel title="1. Choose the file">
          <label className="block text-sm font-medium">
            CSV file
            <input
              type="file"
              accept=".csv,text/csv"
              className="mt-1 block min-h-[44px] w-full text-sm"
              onChange={(e) => void pick(e.target.files?.[0])}
            />
          </label>
          {fileName && (
            <p className="text-xs text-ink/70">
              {fileName} · {csv.split(/\r?\n/).filter((l) => l.trim()).length - 1} rows
            </p>
          )}
          {tooBig && <State tone="danger">The file is too large (limit 400,000 letters).</State>}
          <Go
            busy={prev.busy}
            disabled={csv.length < 3 || tooBig}
            onClick={() => void prev.run(G.postImportsPreview, "POST", { assessmentId: aid, csv })}
          >
            Check the file
          </Go>
          {csv.length < 3 && <p className="text-xs text-ink/60">Choose a file first.</p>}
          {prev.err && <State tone="danger">{prev.err}</State>}
        </Panel>
      )}
      {prev.data && (
        <Panel title="2. Check what will happen">
          <Tally
            items={[
              { k: "Ready to save", v: ok.length, tone: "ok" },
              { k: "Problems", v: errors.length, tone: errors.length ? "danger" : "ok" },
            ]}
          />
          {errors.length > 0 && (
            <AutoTable
              caption="Rows with problems"
              rows={errors.map((e) => ({
                Line: num(e.line),
                Student: str(e.studentNumber),
                Problem: str(e.message),
              }))}
              max={4}
            />
          )}
          {ok.length > 0 && (
            <AutoTable
              caption="Rows that will be saved"
              rows={ok
                .slice(0, 25)
                .map((r) => ({
                  Line: num(r.line),
                  Student: str(r.studentNumber),
                  Score: r.score === null ? "" : num(r.score),
                  Feedback: str(r.feedback).slice(0, 60),
                }))}
              max={4}
            />
          )}
          {errors.length > 0 && (
            <Check
              label="Save the good rows anyway and skip the ones with problems"
              checked={partial}
              onChange={setPartial}
            />
          )}
          <Go
            busy={commit.busy}
            disabled={!importId || ok.length === 0 || (errors.length > 0 && !partial)}
            onClick={async () => {
              if (await confirmAction(`Save ${ok.length} mark(s)?`)) {
                const r = await commit.run(G.postImportsCommit(importId), "POST", {
                  allowPartial: partial,
                });
                if (r) setN((x) => x + 1);
              }
            }}
          >
            Save these marks
          </Go>
          {errors.length > 0 && !partial && (
            <p className="text-xs text-ink/60">
              Fix the file and check it again, or tick the box above to skip the problem rows.
            </p>
          )}
          {commit.err && <State tone="danger">{commit.err}</State>}
          {commit.data && (
            <State tone="ok">
              Saved {num(rec(commit.data).committed ?? rec(commit.data).saved)} mark(s).
            </State>
          )}
        </Panel>
      )}
      <Section title="Earlier imports">
        <Loaded q={list}>
          {() => (
            <AutoTable
              caption="Imports"
              rows={imports.map((i) => ({
                When: stamp(str(i.createdAt)),
                Rows: num(i.rowCount ?? i.total),
                Saved: num(i.committed),
                State: str(i.status),
              }))}
              empty="No imports yet."
            />
          )}
        </Loaded>
      </Section>
    </div>
  );
}

type Scope = "assessment" | "course";

export function ReconcilePanel() {
  const [scope, setScope] = useState<Scope>("assessment");
  const [aid, setAid] = useState("");
  const courses = useCourseList();
  const [cid, setCid] = useState("");
  const a = useGet<unknown>(scope === "assessment" && aid ? G.getReconcileAssessment(aid) : null, [
    scope,
    aid,
  ]);
  const c = useGet<unknown>(scope === "course" && cid ? G.getReconcileCourse(cid) : null, [
    scope,
    cid,
  ]);
  const ar = rec(a.data);
  const cr = rec(c.data);
  const issues = asArr<Rec>(ar.issues);
  const per = asArr<Rec>(cr.assessments);
  return (
    <div className="space-y-4">
      <Banner>
        Checks that the marks add up: each score matches its question marks, nothing is over the
        total, and nobody is marked twice. Run it before approving results.
      </Banner>
      <Segmented<Scope>
        name="rec-scope"
        value={scope}
        onChange={setScope}
        options={[
          { id: "assessment", label: "One assessment" },
          { id: "course", label: "A whole course" },
        ]}
      />
      {scope === "assessment" ? (
        <AssessmentChoice value={aid} onChange={setAid} />
      ) : (
        <Choose1
          label="Course"
          value={cid}
          onChange={setCid}
          options={courses.options}
          none="Choose a course…"
          wide
        />
      )}
      {scope === "assessment" && aid && (
        <Loaded q={a}>
          {() => (
            <div className="space-y-3">
              <Stats>
                <Stat label="Hand-ins checked" value={num(ar.checked)} />
                <Stat
                  label="Problems"
                  value={issues.length}
                  tone={issues.length ? "danger" : "ok"}
                />
              </Stats>
              {issues.length ? (
                <AutoTable
                  caption="Problems found"
                  rows={issues.map((i) => ({
                    Learner: str(i.studentName ?? i.studentNumber ?? i.submissionId).slice(0, 30),
                    Problem: str(i.message ?? i.issue),
                  }))}
                />
              ) : (
                <State tone="ok">Every mark adds up.</State>
              )}
            </div>
          )}
        </Loaded>
      )}
      {scope === "course" && cid && (
        <Loaded q={c}>
          {() => (
            <div className="space-y-3">
              <Stats>
                <Stat label="Assessments" value={per.length} />
                <Stat
                  label="Problems in total"
                  value={num(cr.totalIssues)}
                  tone={num(cr.totalIssues) ? "danger" : "ok"}
                />
              </Stats>
              <AutoTable
                caption="By assessment"
                rows={per.map((x) => ({
                  Assessment: str(x.title),
                  Checked: num(x.checked),
                  Problems: asArr<unknown>(x.issues).length,
                }))}
              />
            </div>
          )}
        </Loaded>
      )}
    </div>
  );
}

export function BorderlinePanel() {
  const [aid, setAid] = useState("");
  const [n, setN] = useState(0);
  const q = useGet<unknown>(aid ? G.getBorderline(aid) : null, [aid, n]);
  const act = useAction(() => setN((x) => x + 1));
  const [open, setOpen] = useState("");
  const [decision, setDecision] = useState("keep");
  const [score, setScore] = useState("");
  const [note, setNote] = useState("");
  const rows = rowsOf(q.data, "items", "candidates");
  const cur = rows.find((r) => str(r.submissionId ?? r.id) === open);
  const passMark = num(cur?.passMark ?? cur?.passMarks);
  const s = Number(score);
  const problem =
    note.trim().length < 10
      ? "Record the reason (at least 10 letters)."
      : decision === "raise"
        ? score === "" || !Number.isFinite(s)
          ? "Give the raised mark."
          : s <= num(cur?.score)
            ? "A raised mark must be higher than the current one."
            : passMark && s > passMark
              ? `A raise can only reach the pass mark (${passMark}).`
              : ""
        : "";
  return (
    <div className="space-y-4">
      <Banner>
        Marks within 2% of the pass mark deserve a second look. You may keep the mark, or raise it,
        but only up as far as the pass mark. Results must not yet be approved to raise a mark. Each
        decision needs a written reason.
      </Banner>
      <AssessmentChoice
        value={aid}
        onChange={(v) => {
          setAid(v);
          setOpen("");
        }}
      />
      {aid && (
        <Loaded q={q}>
          {() =>
            rows.length === 0 ? (
              <Empty>No mark is close to the pass mark.</Empty>
            ) : (
              <ul className="space-y-2">
                {rows.map((r) => {
                  const id = str(r.submissionId ?? r.id);
                  return (
                    <li key={id} className="rounded border border-line bg-white p-3 text-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium">
                          {str(r.studentName)}{" "}
                          <span className="text-xs text-ink/60">{str(r.studentNumber)}</span>
                        </span>
                        <span>
                          Mark {num(r.score)} of {num(r.totalMarks)}
                          {r.passMark !== undefined && ` · pass at ${num(r.passMark)}`}
                        </span>
                      </div>
                      {str(r.reviewedDecision) && (
                        <p className="text-xs text-ink/70">
                          Already reviewed: {str(r.reviewedDecision)}
                        </p>
                      )}
                      {open === id ? (
                        <div className="mt-2 space-y-2 border-t border-line pt-2">
                          <Select
                            label="Decision"
                            value={decision}
                            onChange={setDecision}
                            options={[
                              { id: "keep", label: "Keep the mark" },
                              { id: "raise", label: "Raise the mark" },
                            ]}
                          />
                          {decision === "raise" && (
                            <NumBox
                              label="Raised mark"
                              value={score}
                              onChange={setScore}
                              min={0}
                              step={0.5}
                              suffix={passMark ? `up to ${passMark}` : undefined}
                            />
                          )}
                          <Field
                            label="Reason"
                            value={note}
                            onChange={setNote}
                            area
                            rows={2}
                            max={1000}
                          />
                          {problem && (
                            <p className="text-xs text-ink/60">Saving is off because: {problem}</p>
                          )}
                          <div className="flex gap-2">
                            <Go
                              busy={act.busy}
                              disabled={!!problem}
                              onClick={async () => {
                                if (
                                  await act.run(
                                    G.postBorderlineReview(id),
                                    "POST",
                                    {
                                      decision,
                                      newScore: decision === "raise" ? s : null,
                                      note: note.trim(),
                                    },
                                    "Decision recorded.",
                                  )
                                ) {
                                  setOpen("");
                                  setNote("");
                                  setScore("");
                                }
                              }}
                            >
                              Save the decision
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
                            setDecision("keep");
                            setScore("");
                            setNote("");
                          }}
                        >
                          Review
                        </Go>
                      )}
                    </li>
                  );
                })}
              </ul>
            )
          }
        </Loaded>
      )}
      {act.err && <State tone="danger">{act.err}</State>}
      {act.msg && (
        <p role="status" className="text-sm text-green-800">
          {act.msg}
        </p>
      )}
    </div>
  );
}
