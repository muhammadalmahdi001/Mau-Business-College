// A64 SIM — simulation labs: opening a lab from a lesson and coming back, getting unstuck, reporting problems, lesson deadlines, evidence exports, access history, and running the lab connections.
// Real routes (under /registry-sim37): GET /my-labs, POST /lessons/:id/launch, POST /launches/:id/opened, POST /return, GET /launches/:id/destination, GET /open-visits, POST /launches/:id/recover,
// POST /failures, GET /failures/mine, GET /failures, POST /failures/:id/move, GET /units/:id/deadlines, POST /lessons/:id/deadline, POST /lessons/:id/extension, POST /deadline-reminders/send,
// POST /evidence, GET /evidence/:id/history, POST /evidence/verify, GET /access-log, GET /access-log/suspicious, GET /access-log/mine, GET|POST /labs, POST /labs/:id/health, POST /labs/:id/enabled,
// GET /alerts, POST /alerts/:id/ack, POST /alerts/sweep.
import { useEffect, useState } from "react";
import { dateTimeLocalToIso } from "../../../lib/api";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, StatusPill, TwoStep, stamp } from "../ui56";
import { Banner, Empty, Segmented, asArr, bool, num, rec, str, type Rec } from "../ui57";
import { Go, Panel, Tally } from "../ui59";
import { FormCard, Select, State } from "../ui60";
import { AutoTable, Choose1, useUnitOptions } from "../ui61";
import { ResultView, Section, useResult, whole } from "../ui62";
import { StudentFinder, type StudentRow } from "../enr64/enrShared";
import { M } from "./simRoutes";

const rowsOf = (d: unknown, ...k: string[]): Rec[] =>
  Array.isArray(d) ? (d as Rec[]) : asArr<Rec>(d, ...k);

export function MyLabsPanel() {
  const labs = useGet<unknown>(M.getMyLabs);
  const visits = useGet<unknown>(M.getOpenVisits);
  const act = useAction(visits.reload);
  const launch = useResult<Rec>();
  const [which, setWhich] = useState("");
  const [err, setErr] = useState("");
  const rows = rowsOf(labs.data, "items", "lessons");
  const open = rowsOf(visits.data, "items", "visits");

  async function go(lessonId: string) {
    setWhich(lessonId);
    setErr("");
    const r = await launch.run(M.postLessonsLaunch(lessonId), "POST", {
      returnPath: window.location.pathname,
    });
    const url = str(rec(r).url ?? rec(r).redirectUrl ?? rec(r).destination);
    const id = str(rec(r).launchId ?? rec(r).id);
    if (!r) return;
    if (!/^https:\/\//.test(url)) return setErr("The lab did not give a safe address to open.");
    if (id) await apiMarkOpened(id);
    window.open(url, "_blank", "noopener");
  }
  async function apiMarkOpened(id: string) {
    await act.run(M.postLaunchesOpened(id), "POST");
  }
  return (
    <div className="space-y-4">
      <Banner>
        Labs are practice environments, such as a simulated company or a network. Open one from here
        and you are signed in automatically. When you finish, use the lab’s “Return to MAU Business College”
        button so your visit is recorded.
      </Banner>
      <Loaded q={labs}>
        {() =>
          rows.length === 0 ? (
            <Empty>None of your lessons uses a lab yet.</Empty>
          ) : (
            <ul className="space-y-2">
              {rows.map((l) => (
                <li
                  key={str(l.id ?? l.lessonId)}
                  className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-3 text-sm"
                >
                  <span>
                    <span className="font-medium">{str(l.title ?? l.lessonTitle)}</span>
                    <span className="block text-xs text-ink/60">
                      {str(l.labName ?? l.labCode)}
                      {str(l.dueAt) && ` · due ${stamp(str(l.dueAt))}`}
                    </span>
                  </span>
                  <Go
                    busy={launch.busy && which === str(l.id ?? l.lessonId)}
                    onClick={() => void go(str(l.id ?? l.lessonId))}
                  >
                    Open the lab
                  </Go>
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
      {(launch.err || err) && <State tone="danger">{launch.err || err}</State>}
      <Section
        title={`Labs I left open (${open.length})`}
        note="If a lab stopped working or you lost your place, recover the visit to get back in."
      >
        <Loaded q={visits}>
          {() =>
            open.length === 0 ? (
              <Empty>No visit is open.</Empty>
            ) : (
              <ul className="space-y-2">
                {open.map((v) => (
                  <li
                    key={str(v.id)}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-3 text-sm"
                  >
                    <span>
                      {str(v.lessonTitle ?? v.labName ?? "A lab visit")}
                      <span className="block text-xs text-ink/60">
                        Opened {stamp(str(v.openedAt ?? v.createdAt))}
                      </span>
                    </span>
                    <Go
                      quiet
                      busy={act.busy}
                      onClick={async () => {
                        const r = await launch.run(M.postLaunchesRecover(str(v.id)), "POST");
                        const url = str(rec(r).url ?? rec(r).destination);
                        if (/^https:\/\//.test(url)) window.open(url, "_blank", "noopener");
                      }}
                    >
                      Get back in
                    </Go>
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
        {act.err && <State tone="danger">{act.err}</State>}
      </Section>
    </div>
  );
}

/** Handles the return from a lab: the lab sends the learner back with ?state=... and the visit is closed here. */
export function LabReturn() {
  const state = new URLSearchParams(window.location.search).get("state") ?? "";
  const res = useResult<Rec>();
  useEffect(() => {
    if (state && !res.data && !res.busy && !res.err)
      void res.run(M.postReturn, "POST", { state: state.slice(0, 80), status: "exited" });
  }, [state]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!state) return null;
  return res.err ? (
    <State tone="danger">Your return from the lab could not be recorded: {res.err}</State>
  ) : res.data ? (
    <State tone="ok">Welcome back. Your lab visit has been recorded.</State>
  ) : (
    <State tone="neutral">Recording your return from the lab…</State>
  );
}

const CATS = [
  { id: "cannot_open", label: "I could not open the lab" },
  { id: "stuck", label: "I got stuck and could not go on" },
  { id: "lost_work", label: "My work was lost" },
  { id: "wrong_result", label: "The lab gave a wrong result" },
  { id: "slow", label: "It was too slow" },
  { id: "other", label: "Something else" },
];

export function ReportProblemPanel() {
  const [n, setN] = useState(0);
  const mine = useGet<unknown>(M.getFailuresMine, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const [cat, setCat] = useState("cannot_open");
  const [desc, setDesc] = useState("");
  const rows = rowsOf(mine.data, "items", "reports");
  const problem =
    desc.trim().length < 15
      ? "Describe what happened (at least a sentence)."
      : desc.length > 2000
        ? "Keep it under 2000 letters."
        : "";
  return (
    <div className="space-y-4">
      <Banner>
        Something went wrong in a lab? Tell us. If your work was lost because of a fault in the lab,
        you can be given more time.
      </Banner>
      <FormCard
        title="Report a problem"
        submit="Send the report"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem}
        onSubmit={async () => {
          const ok = await act.run(
            M.postFailures,
            "POST",
            { category: cat, description: desc.trim() },
            "Report sent.",
          );
          if (ok) setDesc("");
        }}
      >
        {problem && <p className="text-xs text-ink/60">Sending is off because: {problem}</p>}
        <Select label="What went wrong?" value={cat} onChange={setCat} options={CATS} />
        <Field
          label="Tell us what happened"
          value={desc}
          onChange={setDesc}
          area
          rows={5}
          max={2000}
        />
      </FormCard>
      <Section title="My reports">
        <Loaded q={mine}>
          {() => (
            <AutoTable
              caption="Reports"
              rows={rows.map((r) => ({
                Sent: stamp(str(r.createdAt)),
                Problem: CATS.find((c) => c.id === str(r.category))?.label ?? str(r.category),
                State: str(r.status),
                Answer: str(r.resolution),
              }))}
              empty="You have not reported anything."
            />
          )}
        </Loaded>
      </Section>
    </div>
  );
}

export function MyAccessPanel() {
  const q = useGet<unknown>(M.getAccessLogMine);
  const rows = rowsOf(q.data, "items", "entries");
  return (
    <div className="space-y-4">
      <Banner>
        Every time your lab work or evidence was looked at, it is written down. This is your copy of
        that record, so you can see who accessed what.
      </Banner>
      <Loaded q={q}>
        {() => (
          <AutoTable
            caption="Who looked at my lab work"
            rows={rows.map((r) => ({
              When: stamp(str(r.createdAt)),
              Who: str(r.actorName ?? r.userName ?? r.userId).slice(0, 30),
              What: str(r.action).replace(/_/g, " "),
            }))}
            empty="Nobody has looked at your lab work."
            max={4}
          />
        )}
      </Loaded>
    </div>
  );
}

export function LabDeadlinesPanel() {
  const units = useUnitOptions();
  const [unitId, setUnitId] = useState("");
  const [n, setN] = useState(0);
  const q = useGet<unknown>(unitId ? M.getUnitsDeadlines(unitId) : null, [unitId, n]);
  const act = useAction(() => setN((x) => x + 1));
  const rem = useResult<Rec>();
  const [open, setOpen] = useState("");
  const [mode, setMode] = useState<"deadline" | "extension">("deadline");
  const [opens, setOpens] = useState("");
  const [due, setDue] = useState("");
  const [late, setLate] = useState("");
  const [student, setStudent] = useState<StudentRow | null>(null);
  const [reason, setReason] = useState("");
  const rows = rowsOf(q.data, "items", "lessons", "deadlines");
  const t = (v: string) => (v ? new Date(v).getTime() : 0);
  const dProblem = !due
    ? "Give the due date."
    : opens && t(opens) >= t(due)
      ? "It must open before it is due."
      : late && t(late) <= t(due)
        ? "The late limit must be after the due date."
        : "";
  const eProblem = !student
    ? "Find the learner."
    : !due
      ? "Give the new due date."
      : t(due) <= Date.now()
        ? "The new date must be in the future."
        : reason.trim().length < 10
          ? "Give the reason (at least 10 letters)."
          : "";
  return (
    <div className="space-y-4">
      <Banner>
        Set when each lab lesson opens and is due, and how long after the due date work is still
        taken. Give one learner more time when they had a good reason; it is recorded.
      </Banner>
      <Choose1
        label="Unit"
        value={unitId}
        onChange={(v) => {
          setUnitId(v);
          setOpen("");
        }}
        options={units.options}
        none="Choose a unit…"
        wide
      />
      {unitId && (
        <Loaded q={q}>
          {() =>
            rows.length === 0 ? (
              <Empty>This unit has no lab lessons.</Empty>
            ) : (
              <ul className="space-y-2">
                {rows.map((l) => {
                  const id = str(l.lessonId ?? l.id);
                  return (
                    <li key={id} className="rounded border border-line bg-white p-3 text-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium">{str(l.title ?? l.lessonTitle)}</span>
                        <span className="text-xs text-ink/60">
                          {str(l.dueAt) ? `Due ${stamp(str(l.dueAt))}` : "No deadline"}
                        </span>
                      </div>
                      {open === id ? (
                        <div className="mt-2 space-y-2 border-t border-line pt-2">
                          {mode === "deadline" ? (
                            <>
                              <label className="block text-sm font-medium">
                                Opens (optional)
                                <input
                                  type="datetime-local"
                                  value={opens}
                                  onChange={(e) => setOpens(e.target.value)}
                                  className="mt-1 block min-h-[44px] w-full rounded border border-line px-2"
                                />
                              </label>
                              <label className="block text-sm font-medium">
                                Due
                                <input
                                  type="datetime-local"
                                  value={due}
                                  onChange={(e) => setDue(e.target.value)}
                                  className="mt-1 block min-h-[44px] w-full rounded border border-line px-2"
                                />
                              </label>
                              <label className="block text-sm font-medium">
                                Work still taken until (optional)
                                <input
                                  type="datetime-local"
                                  value={late}
                                  onChange={(e) => setLate(e.target.value)}
                                  className="mt-1 block min-h-[44px] w-full rounded border border-line px-2"
                                />
                              </label>
                              {dProblem && (
                                <p className="text-xs text-ink/60">
                                  Saving is off because: {dProblem}
                                </p>
                              )}
                              <div className="flex gap-2">
                                <Go
                                  busy={act.busy}
                                  disabled={!!dProblem}
                                  onClick={async () => {
                                    if (
                                      await act.run(
                                        M.postLessonsDeadline(id),
                                        "POST",
                                        {
                                          dueAt: dateTimeLocalToIso(due),
                                          ...(opens ? { opensAt: dateTimeLocalToIso(opens) } : {}),
                                          ...(late ? { lateUntil: dateTimeLocalToIso(late) } : {}),
                                        },
                                        "Deadline saved.",
                                      )
                                    )
                                      setOpen("");
                                  }}
                                >
                                  Save the deadline
                                </Go>
                                <Go quiet onClick={() => setOpen("")}>
                                  Cancel
                                </Go>
                              </div>
                            </>
                          ) : (
                            <>
                              <StudentFinder value={student} onChange={setStudent} />
                              <label className="block text-sm font-medium">
                                New due date
                                <input
                                  type="datetime-local"
                                  value={due}
                                  onChange={(e) => setDue(e.target.value)}
                                  className="mt-1 block min-h-[44px] w-full rounded border border-line px-2"
                                />
                              </label>
                              <Field
                                label="Reason"
                                value={reason}
                                onChange={setReason}
                                area
                                rows={2}
                                max={500}
                              />
                              {eProblem && (
                                <p className="text-xs text-ink/60">
                                  Saving is off because: {eProblem}
                                </p>
                              )}
                              <div className="flex gap-2">
                                <Go
                                  busy={act.busy}
                                  disabled={!!eProblem}
                                  onClick={async () => {
                                    if (
                                      await act.run(
                                        M.postLessonsExtension(id),
                                        "POST",
                                        {
                                          studentId: student?.id,
                                          newDueAt: dateTimeLocalToIso(due),
                                          reason: reason.trim(),
                                        },
                                        "Extension given.",
                                      )
                                    )
                                      setOpen("");
                                  }}
                                >
                                  Give the extension
                                </Go>
                                <Go quiet onClick={() => setOpen("")}>
                                  Cancel
                                </Go>
                              </div>
                            </>
                          )}
                        </div>
                      ) : (
                        <div className="mt-2 flex flex-wrap gap-2">
                          <Go
                            quiet
                            onClick={() => {
                              setOpen(id);
                              setMode("deadline");
                              setDue("");
                              setOpens("");
                              setLate("");
                            }}
                          >
                            Set the deadline
                          </Go>
                          <Go
                            quiet
                            onClick={() => {
                              setOpen(id);
                              setMode("extension");
                              setDue("");
                              setReason("");
                            }}
                          >
                            Extend for one learner
                          </Go>
                        </div>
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
      <Panel
        title="Send deadline reminders"
        note="Reminders go out by themselves; this sends them now. For ICT admins and super admins."
      >
        <Go quiet busy={rem.busy} onClick={() => void rem.run(M.postDeadlineRemindersSend, "POST")}>
          Send reminders now
        </Go>
        {rem.err && <State tone="danger">{rem.err}</State>}
        {rem.data && <ResultView data={rem.data} caption="Reminders sent" />}
      </Panel>
    </div>
  );
}

export function EvidencePackPanel() {
  const units = useUnitOptions();
  const [student, setStudent] = useState<StudentRow | null>(null);
  const [unitId, setUnitId] = useState("");
  const [format, setFormat] = useState("json");
  const exp = useResult<Rec>();
  const verify = useResult<Rec>();
  const [hash, setHash] = useState("");
  const [doc, setDoc] = useState("");
  const e = rec(exp.data);
  const history = useGet<unknown>(
    str(e.exportId ?? e.id) ? M.getEvidenceHistory(str(e.exportId ?? e.id)) : null,
    [e.exportId, e.id],
  );
  const hist = rowsOf(history.data, "items", "history");
  const hashOk = /^[0-9a-f]{64}$/i.test(hash.trim());
  let parsed: Record<string, unknown> | null = null;
  try {
    parsed = doc.trim() ? (JSON.parse(doc) as Record<string, unknown>) : null;
  } catch {
    parsed = null;
  }
  return (
    <div className="space-y-4">
      <Banner>
        Export a learner’s lab evidence for a unit, with a digital fingerprint (SHA-256). Anyone
        with the file and the fingerprint can check later that it was not changed. Every export is
        recorded.
      </Banner>
      <FormCard
        title="Export lab evidence"
        submit="Export it"
        busy={exp.busy}
        err={exp.err}
        disabled={!student || !unitId}
        onSubmit={() => exp.run(M.postEvidence, "POST", { studentId: student?.id, unitId, format })}
      >
        {(!student || !unitId) && (
          <p className="text-xs text-ink/60">Find the learner and choose the unit.</p>
        )}
        <StudentFinder value={student} onChange={setStudent} />
        <Choose1
          label="Unit"
          value={unitId}
          onChange={setUnitId}
          options={units.options}
          none="Choose a unit…"
          wide
        />
        <Select
          label="Format"
          value={format}
          onChange={setFormat}
          options={[
            { id: "json", label: "JSON (can be checked later)" },
            { id: "csv", label: "CSV (spreadsheet)" },
          ]}
        />
      </FormCard>
      {exp.data && (
        <Panel title="Exported">
          {str(e.sha256) && (
            <p className="break-all rounded bg-sand p-2 text-xs">Fingerprint: {str(e.sha256)}</p>
          )}
          <Go
            quiet
            onClick={() => {
              const blob = new Blob(
                [
                  typeof e.document === "string"
                    ? (e.document as string)
                    : JSON.stringify(e.document ?? e, null, 2),
                ],
                { type: format === "csv" ? "text/csv" : "application/json" },
              );
              const a = document.createElement("a");
              a.href = URL.createObjectURL(blob);
              a.download = `lab-evidence.${format}`;
              a.click();
              URL.revokeObjectURL(a.href);
            }}
          >
            Download the file
          </Go>
          <AutoTable
            caption="Earlier exports"
            rows={hist.map((h) => ({
              When: stamp(str(h.createdAt)),
              By: str(h.actorName ?? h.actorId).slice(0, 24),
              Format: str(h.format),
            }))}
            empty="This is the first export."
          />
        </Panel>
      )}
      <Panel
        title="Check that a file is genuine"
        note="Paste the JSON document and its fingerprint."
      >
        <Field label="The JSON document" value={doc} onChange={setDoc} area rows={5} />
        <Field
          label="Fingerprint (64 letters and digits)"
          value={hash}
          onChange={setHash}
          max={64}
        />
        {doc.trim() && !parsed && <p className="text-xs text-red-700">That is not valid JSON.</p>}
        <Go
          busy={verify.busy}
          disabled={!parsed || !hashOk}
          onClick={() =>
            void verify.run(M.postEvidenceVerify, "POST", {
              document: parsed,
              sha256: hash.trim().toLowerCase(),
            })
          }
        >
          Check it
        </Go>
        {verify.err && <State tone="danger">{verify.err}</State>}
        {verify.data && (
          <State tone={bool(rec(verify.data).valid ?? rec(verify.data).ok) ? "ok" : "danger"}>
            {bool(rec(verify.data).valid ?? rec(verify.data).ok)
              ? "The file matches its fingerprint. It has not been changed."
              : "The file does NOT match. It has been changed or the fingerprint is wrong."}
          </State>
        )}
      </Panel>
    </div>
  );
}

export function LabAccessPanel() {
  const [days, setDays] = useState("30");
  const [action, setAction] = useState("");
  const d = whole(days);
  const q = useGet<unknown>(
    `${M.getAccessLog}?days=${d && d > 0 && d <= 365 ? d : 30}${action ? `&action=${encodeURIComponent(action)}` : ""}`,
    [days, action],
  );
  const sus = useGet<unknown>(M.getAccessLogSuspicious);
  const rows = rowsOf(q.data, "items", "entries");
  const sr = rowsOf(sus.data, "items", "suspicious");
  return (
    <div className="space-y-4">
      <Banner>
        Who looked at lab work and evidence. “Suspicious” lists people who opened an unusual amount,
        which may mean they were browsing where they had no need.
      </Banner>
      <Section title={`Unusual access (${sr.length})`}>
        <Loaded q={sus}>
          {() => (
            <AutoTable
              caption="Unusual access"
              rows={sr.map((r) => ({
                Person: str(r.userName ?? r.userId).slice(0, 30),
                Opened: num(r.count),
                Learners: num(r.distinctStudents ?? r.students),
                Period: str(r.window ?? ""),
              }))}
              empty="Nothing unusual was found."
            />
          )}
        </Loaded>
      </Section>
      <Section title="Access log">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            label="Look back (days)"
            value={days}
            onChange={(v) => setDays(v.replace(/[^0-9]/g, ""))}
          />
          <Field
            label="Only this kind of action"
            value={action}
            onChange={setAction}
            placeholder="e.g. evidence_export"
          />
        </div>
        <Loaded q={q}>
          {() => (
            <AutoTable
              caption="Access log"
              rows={rows.map((r) => ({
                When: stamp(str(r.createdAt)),
                Who: str(r.actorName ?? r.userName ?? r.userId).slice(0, 28),
                Learner: str(r.studentName ?? r.studentId).slice(0, 24),
                Action: str(r.action).replace(/_/g, " "),
              }))}
              empty="Nothing in this period."
              max={4}
            />
          )}
        </Loaded>
      </Section>
    </div>
  );
}

type Q = "open" | "triaged" | "resolved";

export function ProblemQueuePanel() {
  const [status, setStatus] = useState<Q>("open");
  const [n, setN] = useState(0);
  const q = useGet<unknown>(`${M.getFailures}?status=${status}`, [status, n]);
  const act = useAction(() => setN((x) => x + 1));
  const [open, setOpen] = useState("");
  const [res, setRes] = useState("");
  const rows = rowsOf(q.data, "items", "reports");
  return (
    <div className="space-y-4">
      <Banner>
        Problems learners reported in labs. Triage them, and when one is solved say what was done,
        so the learner knows.
      </Banner>
      <Segmented<Q>
        name="sim-q"
        value={status}
        onChange={setStatus}
        options={[
          { id: "open", label: "New" },
          { id: "triaged", label: "Being looked at" },
          { id: "resolved", label: "Solved" },
        ]}
      />
      <Loaded q={q}>
        {() =>
          rows.length === 0 ? (
            <Empty>Nothing here.</Empty>
          ) : (
            <ul className="space-y-2">
              {rows.map((r) => (
                <li key={str(r.id)} className="rounded border border-line bg-white p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">
                      {CATS.find((c) => c.id === str(r.category))?.label ?? str(r.category)}
                    </span>
                    <StatusPill status={str(r.status)} />
                  </div>
                  <p className="text-xs text-ink/60">
                    {str(r.studentName)} · {stamp(str(r.createdAt))}
                  </p>
                  <p>{str(r.description)}</p>
                  {str(r.status) !== "resolved" &&
                    (open === str(r.id) ? (
                      <div className="mt-2 space-y-2 border-t border-line pt-2">
                        <Field
                          label="What was done? (needed to mark it solved)"
                          value={res}
                          onChange={setRes}
                          area
                          rows={2}
                          max={500}
                        />
                        <div className="flex flex-wrap gap-2">
                          {str(r.status) === "open" && (
                            <Go
                              quiet
                              busy={act.busy}
                              onClick={async () => {
                                if (
                                  await act.run(
                                    M.postFailuresMove(str(r.id)),
                                    "POST",
                                    { to: "triaged" },
                                    "Moved to being looked at.",
                                  )
                                )
                                  setOpen("");
                              }}
                            >
                              Start looking at it
                            </Go>
                          )}
                          <Go
                            busy={act.busy}
                            disabled={res.trim().length < 5}
                            onClick={async () => {
                              if (
                                await act.run(
                                  M.postFailuresMove(str(r.id)),
                                  "POST",
                                  { to: "resolved", resolution: res.trim() },
                                  "Marked solved.",
                                )
                              )
                                setOpen("");
                            }}
                          >
                            Mark as solved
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
                          setRes("");
                        }}
                      >
                        Deal with it
                      </Go>
                    ))}
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
      {act.err && <State tone="danger">{act.err}</State>}
    </div>
  );
}

const FAMILIES = [
  { id: "business", label: "Business" },
  { id: "ict", label: "ICT" },
  { id: "accounting", label: "Accounting" },
  { id: "other", label: "Other" },
];

export function LabConnectionsPanel() {
  const [n, setN] = useState(0);
  const labs = useGet<unknown>(M.getLabs, [n]);
  const alerts = useGet<unknown>(`${M.getAlerts}?status=open`, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const health = useResult<Rec>();
  const sweep = useResult<Rec>();
  const [healthFor, setHealthFor] = useState("");
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [family, setFamily] = useState("business");
  const [baseEnv, setBaseEnv] = useState("");
  const [ssoEnv, setSsoEnv] = useState("");
  const rows = rowsOf(labs.data, "items", "labs");
  const al = rowsOf(alerts.data, "items", "alerts");
  const envOk = (v: string) => /^[A-Z][A-Z0-9_]{2,60}$/.test(v);
  const problem = !/^[a-z][a-z0-9-]{2,20}$/.test(code)
    ? "Code: lowercase letters, digits and hyphens, e.g. ict-lab."
    : name.trim().length < 3
      ? "Give the lab a name."
      : !envOk(baseEnv)
        ? "The address setting name is capital letters, digits and underscores."
        : !envOk(ssoEnv)
          ? "The secret setting name is capital letters, digits and underscores."
          : "";
  return (
    <div className="space-y-4">
      <Banner tone="warn">
        A lab connection points at settings held on the server: the lab’s web address and its
        sign-in secret. You name the settings here; you never type the address or the secret itself.
      </Banner>
      <FormCard
        title="Register a lab"
        submit="Register"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem}
        onSubmit={async () => {
          const ok = await act.run(
            M.postLabs,
            "POST",
            { code, name: name.trim(), family, baseUrlEnv: baseEnv, ssoSecretEnv: ssoEnv },
            "Lab registered.",
          );
          if (ok) {
            setCode("");
            setName("");
            setBaseEnv("");
            setSsoEnv("");
          }
        }}
      >
        {problem && <p className="text-xs text-ink/60">Registering is off because: {problem}</p>}
        <Field label="Code" value={code} onChange={(v) => setCode(v.toLowerCase())} />
        <Field label="Name" value={name} onChange={setName} max={80} />
        <Select label="Kind of lab" value={family} onChange={setFamily} options={FAMILIES} />
        <Field
          label="Server setting that holds the lab’s address"
          value={baseEnv}
          onChange={(v) => setBaseEnv(v.toUpperCase())}
          placeholder="ICT_LAB_BASE_URL"
        />
        <Field
          label="Server setting that holds the sign-in secret"
          value={ssoEnv}
          onChange={(v) => setSsoEnv(v.toUpperCase())}
          placeholder="ICT_LAB_SSO_SECRET"
        />
      </FormCard>
      <Section title="Labs">
        <Loaded q={labs}>
          {() =>
            rows.length === 0 ? (
              <Empty>No lab is registered.</Empty>
            ) : (
              <ul className="space-y-2">
                {rows.map((l) => (
                  <li key={str(l.id)} className="rounded border border-line bg-white p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium">
                        {str(l.name)} <span className="text-xs text-ink/60">({str(l.code)})</span>
                      </span>
                      <StatusPill status={bool(l.enabled) ? "active" : "off"} />
                    </div>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <Go
                        quiet
                        busy={health.busy && healthFor === str(l.id)}
                        onClick={async () => {
                          setHealthFor(str(l.id));
                          await health.run(M.postLabsHealth(str(l.id)), "POST");
                        }}
                      >
                        Check it works
                      </Go>
                      <Go
                        quiet
                        busy={act.busy}
                        onClick={() =>
                          void act.run(
                            M.postLabsEnabled(str(l.id)),
                            "POST",
                            { enabled: !bool(l.enabled) },
                            bool(l.enabled) ? "Switched off." : "Switched on.",
                          )
                        }
                      >
                        {bool(l.enabled) ? "Switch off" : "Switch on"}
                      </Go>
                    </div>
                    {healthFor === str(l.id) && health.data && (
                      <State
                        tone={bool(rec(health.data).ok ?? rec(health.data).healthy) ? "ok" : "warn"}
                      >
                        {bool(rec(health.data).ok ?? rec(health.data).healthy)
                          ? "The lab answered."
                          : str(rec(health.data).message) || "The lab did not answer properly."}
                      </State>
                    )}
                    {healthFor === str(l.id) && health.err && (
                      <State tone="danger">{health.err}</State>
                    )}
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Section>
      <Section title={`Alerts (${al.length})`}>
        <Loaded q={alerts}>
          {() =>
            al.length === 0 ? (
              <Empty>No open alerts.</Empty>
            ) : (
              <ul className="space-y-2">
                {al.map((a) => (
                  <li
                    key={str(a.id)}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-3 text-sm"
                  >
                    <span>
                      {str(a.message ?? a.kind).slice(0, 120)}
                      <span className="block text-xs text-ink/60">{stamp(str(a.createdAt))}</span>
                    </span>
                    <Go
                      quiet
                      busy={act.busy}
                      onClick={() =>
                        void act.run(M.postAlertsAck(str(a.id)), "POST", undefined, "Acknowledged.")
                      }
                    >
                      Acknowledge
                    </Go>
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
        <TwoStep
          label="Look for new problems now"
          sure="Yes, run the check"
          onYes={async () => {
            await sweep.run(M.postAlertsSweep, "POST");
            setN((x) => x + 1);
          }}
        />
        {sweep.err && <State tone="danger">{sweep.err}</State>}
        {sweep.data && <ResultView data={sweep.data} caption="Check result" />}
      </Section>
      <Tally
        items={[
          { k: "Labs", v: rows.length },
          { k: "Open alerts", v: al.length, tone: al.length ? "warn" : "ok" },
        ]}
      />
    </div>
  );
}
