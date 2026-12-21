// A64 ASN — the office side of coursework: late-work requests waiting for a decision, withdrawn hand-ins, the mark export, and how long work is kept.
// Real routes (under /registry-assignments): GET /late-requests, POST /late-requests/:id/decide, GET /assignments/:id/withdrawals,
// GET /assignments/:id/export.csv, GET|PUT /retention, POST /retention/:id/run, GET /retention/:id/runs.
import { useMemo, useState } from "react";
import { confirmAction } from "../../../lib/confirmAction";
import { downloadFrom } from "../../../lib/api";
import { Loaded, useAction, useGet } from "../ui51";
import { Check, Field, StatusPill, stamp } from "../ui56";
import { Banner, Empty, Segmented, asArr, bool, num, rec, str, type Rec } from "../ui57";
import { nameOf, useDirectory } from "../ui58";
import { Go, Panel, Tally } from "../ui59";
import { FormCard, Select, State } from "../ui60";
import { AutoTable } from "../ui61";
import { NumBox, Section, Stat, Stats, useResult, whole } from "../ui62";
import { NeedAssignment, useBump, type StaffAssignment, type StaffPick } from "./asnShared";
import { A } from "./asnRoutes";

/* ---------- late-work requests ---------- */

type Status = "pending" | "approved" | "refused";

export function LateQueuePanel({ pick }: { pick: StaffPick }) {
  const [status, setStatus] = useState<Status>("pending");
  const [tier, setTier] = useState("");
  const [thisOnly, setThisOnly] = useState(false);
  const [n, bump] = useBump();
  const dir = useDirectory();
  const act = useAction(bump);
  const [open, setOpen] = useState("");
  const [note, setNote] = useState("");

  const qs = new URLSearchParams();
  qs.set("status", status);
  if (tier) qs.set("tier", tier);
  if (thisOnly && pick.assignmentId) qs.set("assignmentId", pick.assignmentId);
  const q = useGet<unknown>(`${A.getLateRequests}?${qs.toString()}`, [n]);
  const rows = Array.isArray(q.data) ? (q.data as Rec[]) : asArr<Rec>(q.data, "items", "requests");

  const titleOf = (assignmentId: string) => {
    for (const c of pick.courses) {
      const f = c.assignments.find((x) => x.id === assignmentId);
      if (f) return `${c.title} — ${f.title}`;
    }
    return `Assignment ${assignmentId.slice(0, 6)}`;
  };

  async function decide(id: string, approve: boolean) {
    const ok = await act.run(
      A.postLateRequestsDecide(id),
      "POST",
      { approve, note: note.trim() || null },
      approve
        ? "Approved. The learner can hand in until the new time."
        : "Refused. The learner has been told.",
    );
    if (ok) {
      setOpen("");
      setNote("");
    }
  }

  return (
    <div className="space-y-4">
      <Banner>
        A learner who missed the deadline can ask for the work to be accepted. Up to a week late,
        the trainer decides; later than that the registrar decides. Approving gives the learner a
        short window to hand in.
      </Banner>
      <div className="flex flex-wrap items-end gap-4">
        <Segmented<Status>
          name="late-status"
          value={status}
          onChange={setStatus}
          options={[
            { id: "pending", label: "Waiting" },
            { id: "approved", label: "Approved" },
            { id: "refused", label: "Refused" },
          ]}
        />
        <Select
          label="Who decides"
          value={tier}
          onChange={setTier}
          none="Both"
          options={[
            { id: "TRAINER", label: "Trainer (up to 7 days late)" },
            { id: "REGISTRAR", label: "Registrar (more than 7 days late)" },
          ]}
        />
        <Check
          label={
            pick.assignment
              ? `Only “${pick.assignment.title}”`
              : "Only one assignment (choose it above)"
          }
          checked={thisOnly}
          disabled={!pick.assignment}
          onChange={setThisOnly}
        />
      </div>
      <Loaded q={q}>
        {() => (
          <div className="space-y-3">
            <Tally
              items={[
                { k: "Shown", v: rows.length },
                { k: "Filter", v: status },
              ]}
            />
            {act.err && (
              <State tone="danger">
                <span role="alert">{act.err}</span>
              </State>
            )}
            {act.msg && (
              <p role="status" className="text-sm text-green-800">
                {act.msg}
              </p>
            )}
            {rows.length === 0 ? (
              <Empty>No requests match.</Empty>
            ) : (
              <ul className="space-y-3">
                {rows.map((r) => {
                  const id = str(r.id);
                  const days = num(r.daysLate);
                  const decided = str(r.status) !== "pending";
                  return (
                    <li key={id} className="rounded border border-line bg-white p-3 text-sm">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="font-medium">
                            {nameOf(dir.people, str(r.studentUserId)) || "A learner"}
                          </p>
                          <p className="text-xs text-ink/60">
                            {titleOf(str(r.assignmentId))} · {days} day{days === 1 ? "" : "s"} late
                            · asked {stamp(str(r.createdAt))}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="rounded bg-sand px-2 py-0.5 text-xs">
                            {str(r.tier) === "REGISTRAR" ? "Registrar decides" : "Trainer decides"}
                          </span>
                          <StatusPill status={str(r.status)} />
                        </div>
                      </div>
                      <p className="mt-2">{str(r.reason)}</p>
                      {str(r.evidenceNote) && (
                        <p className="mt-1 text-xs text-ink/70">Evidence: {str(r.evidenceNote)}</p>
                      )}
                      {decided && (
                        <p className="mt-2 text-xs text-ink/70">
                          {str(r.decisionNote) && <>Decision note: {str(r.decisionNote)}. </>}
                          {str(r.grantedUntil) && (
                            <>Can hand in until {stamp(str(r.grantedUntil))}.</>
                          )}
                        </p>
                      )}
                      {!decided && (
                        <div className="mt-3">
                          {open === id ? (
                            <div className="space-y-2 border-t border-line pt-3">
                              <Field
                                label="Note to the learner (optional)"
                                value={note}
                                onChange={setNote}
                                area
                                rows={2}
                                max={500}
                                hint="Say why. A refusal is easier to accept with a reason."
                              />
                              <div className="flex flex-wrap gap-2">
                                <Go busy={act.busy} onClick={() => void decide(id, true)}>
                                  Approve
                                </Go>
                                <Go danger busy={act.busy} onClick={() => void decide(id, false)}>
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
                                setOpen(id);
                                setNote("");
                              }}
                            >
                              Decide
                            </Go>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </Loaded>
    </div>
  );
}

/* ---------- withdrawn hand-ins ---------- */

export function WithdrawalsPanel({ pick }: { pick: StaffPick }) {
  return (
    <div className="space-y-4">
      <Banner>
        A learner may take back a hand-in before it is marked. It goes back to a draft. This list
        shows who did, when and why, for the assignment you chose.
      </Banner>
      <NeedAssignment pick={pick}>{(a) => <WithdrawalList key={a.id} a={a} />}</NeedAssignment>
    </div>
  );
}

function WithdrawalList({ a }: { a: StaffAssignment }) {
  const q = useGet<unknown>(A.getAssignmentsWithdrawals(a.id), [a.id]);
  const dir = useDirectory();
  const rows = Array.isArray(q.data)
    ? (q.data as Rec[])
    : asArr<Rec>(q.data, "items", "withdrawals");
  return (
    <Loaded q={q}>
      {() => (
        <Panel title={`Withdrawn from “${a.title}” (${rows.length})`}>
          <AutoTable
            caption="Withdrawn hand-ins"
            rows={rows.map((r) => ({
              Learner: nameOf(dir.people, str(r.studentUserId)) || "—",
              Reason: str(r.reason),
              When: stamp(str(r.withdrawnAt ?? r.createdAt)),
            }))}
            empty="No one has withdrawn a hand-in."
          />
        </Panel>
      )}
    </Loaded>
  );
}

/* ---------- export ---------- */

export function ExportPanel({ pick }: { pick: StaffPick }) {
  return (
    <div className="space-y-4">
      <Banner>
        Download every hand-in of an assignment as a spreadsheet: who handed in, when, whether it
        was late, and the mark. Open it in Excel or Sheets.
      </Banner>
      <NeedAssignment pick={pick}>{(a) => <ExportButton key={a.id} a={a} />}</NeedAssignment>
    </div>
  );
}

function ExportButton({ a }: { a: StaffAssignment }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState("");
  return (
    <Panel
      title={`Marks for “${a.title}”`}
      note={`From ${a.courseTitle}. The file is made when you press the button, so it is always up to date.`}
    >
      <Go
        busy={busy}
        onClick={async () => {
          setBusy(true);
          setErr("");
          setDone("");
          try {
            await downloadFrom(
              A.getAssignmentsExportCsv(a.id),
              `${a.title.replace(/[^A-Za-z0-9]+/g, "-")}-marks.csv`,
            );
            setDone("Your download has started.");
          } catch (e) {
            setErr((e as Error).message || "The file could not be made.");
          } finally {
            setBusy(false);
          }
        }}
      >
        Download as a spreadsheet
      </Go>
      {err && (
        <p role="alert" className="text-sm text-red-700">
          {err}
        </p>
      )}
      {done && (
        <p role="status" className="text-sm text-green-800">
          {done}
        </p>
      )}
    </Panel>
  );
}

/* ---------- how long work is kept ---------- */

type Scope = "course" | "assignment";

export function RetentionPanel({ pick }: { pick: StaffPick }) {
  const [n, bump] = useBump();
  const q = useGet<unknown>(A.getRetention, [n]);
  const act = useAction(bump);
  const [scope, setScope] = useState<Scope>("course");
  const [months, setMonths] = useState("36");
  const [action, setAction] = useState("anonymise");
  const [hold, setHold] = useState(false);
  const [openRuns, setOpenRuns] = useState("");
  const preview = useResult<Rec>();
  const [previewFor, setPreviewFor] = useState("");
  const policies = Array.isArray(q.data)
    ? (q.data as Rec[])
    : asArr<Rec>(q.data, "items", "policies");
  const m = whole(months);
  const target = scope === "course" ? pick.courseId : pick.assignmentId;
  const problem = !target
    ? scope === "course"
      ? "Choose the course at the top of the page."
      : "Choose the assignment at the top of the page."
    : m === null || m < 12 || m > 240
      ? "Keep work between 12 months and 240 months (20 years)."
      : "";

  const nameFor = useMemo(
    () => (r: Rec) => {
      if (str(r.assignmentId)) {
        for (const c of pick.courses) {
          const f = c.assignments.find((x) => x.id === str(r.assignmentId));
          if (f) return `Assignment: ${f.title}`;
        }
        return "One assignment";
      }
      const c = pick.courses.find((x) => x.id === str(r.courseId));
      return c ? `Whole course: ${c.title}` : "One course";
    },
    [pick.courses],
  );

  return (
    <div className="space-y-4">
      <Banner tone="warn">
        Learner work cannot be kept forever. A policy says how long, and what happens after:
        “anonymise” removes names and keeps the marks; “delete files” removes the uploaded files.
        Always run a preview first. A legal hold stops any removal.
      </Banner>
      <FormCard
        title="Set a keeping rule"
        submit="Save the rule"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem}
        onSubmit={() =>
          act.run(
            A.putRetention,
            "PUT",
            {
              courseId: scope === "course" ? pick.courseId : null,
              assignmentId: scope === "assignment" ? pick.assignmentId : null,
              retainMonths: m,
              action,
              legalHold: hold,
            },
            "Rule saved.",
          )
        }
      >
        {problem && <p className="text-xs text-ink/60">Save is off because: {problem}</p>}
        <Segmented<Scope>
          name="retention-scope"
          value={scope}
          onChange={setScope}
          options={[
            { id: "course", label: `Whole course${pick.courseId ? "" : " (choose above)"}` },
            {
              id: "assignment",
              label: `One assignment${pick.assignmentId ? "" : " (choose above)"}`,
            },
          ]}
        />
        <p className="text-sm">
          Applies to:{" "}
          <strong>
            {scope === "course"
              ? (pick.courses.find((c) => c.id === pick.courseId)?.title ?? "no course chosen")
              : (pick.assignment?.title ?? "no assignment chosen")}
          </strong>
        </p>
        <NumBox
          label="Keep work for"
          value={months}
          onChange={setMonths}
          min={12}
          max={240}
          suffix="months"
        />
        <Select
          label="After that time"
          value={action}
          onChange={setAction}
          options={[
            { id: "anonymise", label: "Anonymise (remove names, keep marks)" },
            { id: "delete_files", label: "Delete uploaded files" },
          ]}
        />
        <Check
          label="Legal hold: do not remove anything"
          checked={hold}
          onChange={setHold}
          hint="Use this while a complaint, appeal or investigation is open."
        />
      </FormCard>

      <Section title="Rules in force">
        <Loaded q={q}>
          {() =>
            policies.length === 0 ? (
              <Empty>No keeping rules have been set.</Empty>
            ) : (
              <ul className="space-y-3">
                {policies.map((p) => {
                  const id = str(p.id);
                  const held = bool(p.legalHold);
                  return (
                    <li key={id} className="rounded border border-line bg-white p-3 text-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="font-medium">{nameFor(p)}</p>
                          <p className="text-xs text-ink/60">
                            Keep {num(p.retainMonths)} months, then{" "}
                            {str(p.action) === "delete_files" ? "delete files" : "anonymise"}
                            {held && " · LEGAL HOLD"}
                          </p>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <Go
                            quiet
                            busy={preview.busy && previewFor === id}
                            disabled={held}
                            onClick={async () => {
                              setPreviewFor(id);
                              await preview.run(A.postRetentionRun(id), "POST", { dryRun: true });
                            }}
                          >
                            Preview
                          </Go>
                          <Go
                            danger
                            disabled={
                              held ||
                              previewFor !== id ||
                              preview.data === null ||
                              rec(preview.data).dryRun === false
                            }
                            busy={preview.busy && previewFor === id}
                            onClick={async () => {
                              if (
                                await confirmAction("Remove this work for good? This cannot be undone.")
                              ) {
                                await preview.run(A.postRetentionRun(id), "POST", {
                                  dryRun: false,
                                });
                                bump();
                              }
                            }}
                          >
                            Apply now
                          </Go>
                          <Go quiet onClick={() => setOpenRuns(openRuns === id ? "" : id)}>
                            {openRuns === id ? "Hide history" : "History"}
                          </Go>
                        </div>
                      </div>
                      {held && (
                        <p className="mt-2 text-xs text-amber-800">
                          A legal hold is on, so nothing can be previewed or removed.
                        </p>
                      )}
                      {!held && previewFor !== id && (
                        <p className="mt-2 text-xs text-ink/60">
                          “Apply now” stays off until you have previewed this rule.
                        </p>
                      )}
                      {previewFor === id && preview.err && (
                        <p role="alert" className="mt-2 text-sm text-red-700">
                          {preview.err}
                        </p>
                      )}
                      {previewFor === id && preview.data !== null && (
                        <State tone={rec(preview.data).dryRun === false ? "ok" : "warn"}>
                          {rec(preview.data).dryRun === false
                            ? `Done: ${num(rec(preview.data).affected)} hand-in(s) were changed.`
                            : `Preview: ${num(rec(preview.data).affected)} hand-in(s) are past their time and would be changed.`}
                        </State>
                      )}
                      {openRuns === id && <RunHistory id={id} />}
                    </li>
                  );
                })}
              </ul>
            )
          }
        </Loaded>
      </Section>
      <Stats>
        <Stat label="Rules" value={policies.length} />
        <Stat
          label="On legal hold"
          value={policies.filter((p) => bool(p.legalHold)).length}
          tone={policies.some((p) => bool(p.legalHold)) ? "warn" : "ok"}
        />
      </Stats>
    </div>
  );
}

function RunHistory({ id }: { id: string }) {
  const q = useGet<unknown>(A.getRetentionRuns(id), [id]);
  const rows = Array.isArray(q.data) ? (q.data as Rec[]) : asArr<Rec>(q.data, "items", "runs");
  return (
    <div className="mt-3 border-t border-line pt-3">
      <Loaded q={q}>
        {() => (
          <AutoTable
            caption="Earlier runs"
            rows={rows.map((r) => ({
              When: stamp(str(r.ranAt)),
              Kind: bool(r.dryRun) ? "Preview" : "Applied",
              "Hand-ins": num(r.affected),
            }))}
            empty="This rule has never been run."
          />
        )}
      </Loaded>
    </div>
  );
}
