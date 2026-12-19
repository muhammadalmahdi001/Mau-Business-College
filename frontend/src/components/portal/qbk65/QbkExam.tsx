// A65 QBK — Running an exam: how a paper is spread over topics, changing the settings of an assessment, admit cards, who is sitting now, and exam-day incidents.
// Real routes (under /exams): GET /assessments/:id/distribution, PATCH /assessments/:id/settings, GET /assessments/:id/admit-cards, POST /assessments/:id/admit-cards/generate,
// GET /admit-cards/verify/:documentId, GET /sessions/:assessmentId, GET|POST /incidents, PATCH /incidents/:id.
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, StatusPill, TwoStep, stamp, BarList } from "../ui56";
import { Banner, Empty, asArr, bool, num, rec, str, usePolling, type Rec } from "../ui57";
import { Go, Panel, Tally } from "../ui59";
import { FormCard, Select } from "../ui60";
import { NumBox, Section, Stat, Stats, useResult, whole } from "../ui62";
import { AssessmentChoice } from "../grd64/grdShared";
import { Q } from "./qbkRoutes";

const rowsOf = (d: unknown, ...k: string[]): Rec[] =>
  Array.isArray(d) ? (d as Rec[]) : asArr<Rec>(d, ...k);
const toLocal = (v: unknown) => {
  const s = str(v);
  if (!s) return "";
  const d = new Date(s);
  const p = (x: number) => String(x).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

function Shares({ title, rows }: { title: string; rows: Rec[] }) {
  if (!rows.length) return null;
  return (
    <div>
      <h4 className="mb-1 text-sm font-medium">{title}</h4>
      <BarList
        items={rows.map((r) => ({
          label: str(r.key) || str(r.label),
          value: Math.round(
            num(r.share ?? r.percent ?? r.count) *
              (num(r.share) > 0 && num(r.share) <= 1 ? 100 : 1),
          ),
          suffix: num(r.share) > 0 && num(r.share) <= 1 ? "%" : "",
        }))}
      />
    </div>
  );
}

export function DistributionPanel() {
  const [id, setId] = useState("");
  const d = useGet<Rec>(id ? Q.getAssessmentsDistribution(id) : null, [id]);
  return (
    <div className="space-y-4">
      <Banner>
        Shows whether a paper covers the unit evenly: by topic, by learning outcome, by difficulty
        and by thinking level.
      </Banner>
      <AssessmentChoice value={id} onChange={setId} />
      {!id ? (
        <Empty>Choose an assessment.</Empty>
      ) : (
        <Loaded q={d}>
          {(x) => (
            <div className="space-y-4">
              <Tally
                items={[
                  { k: "Questions on the paper", v: num(x.questionCount) },
                  { k: "Built from a blueprint", v: x.blueprintId ? "Yes" : "No" },
                ]}
              />
              {num(x.questionCount) === 0 ? (
                <Empty>No questions are on this paper yet.</Empty>
              ) : (
                <div className="grid gap-4 md:grid-cols-2">
                  <Shares title="By topic" rows={asArr<Rec>(x.byTopic)} />
                  <Shares title="By learning outcome" rows={asArr<Rec>(x.byOutcome)} />
                  <Shares title="By difficulty" rows={asArr<Rec>(x.byDifficulty)} />
                  <Shares title="By thinking level" rows={asArr<Rec>(x.byLevel)} />
                </div>
              )}
              {asArr<Rec>(x.byOutcome).some((r) => str(r.key) === "(not mapped)") && (
                <Banner tone="warn">
                  Some questions are not linked to a learning outcome, so coverage of outcomes is
                  understated.
                </Banner>
              )}
            </div>
          )}
        </Loaded>
      )}
    </div>
  );
}

export function SettingsPanel() {
  const [id, setId] = useState("");
  const cal = useGet<unknown>(id ? "/exams/calendar" : null, [id]);
  const a = {
    data: rowsOf(cal.data).find((r) => str(r.id) === id) ?? {},
    err: cal.err,
    busy: cal.busy,
    reload: cal.reload,
  };
  return (
    <div className="space-y-4">
      <AssessmentChoice value={id} onChange={setId} />
      {!id ? (
        <Empty>Choose an assessment to change its settings.</Empty>
      ) : (
        <Loaded q={{ data: cal.data ? a.data : null, err: a.err, busy: a.busy, reload: a.reload }}>
          {(x) => <SettingsForm key={id} id={id} a={x} reload={a.reload} />}
        </Loaded>
      )}
    </div>
  );
}

function SettingsForm({ id, a, reload }: { id: string; a: Rec; reload: () => void }) {
  const act = useAction(reload);
  const [title, setTitle] = useState(str(a.title));
  const [marks, setMarks] = useState("");
  const [opens, setOpens] = useState(toLocal(a.opensAt));
  const [closes, setCloses] = useState(toLocal(a.closesAt));
  const [sched, setSched] = useState(toLocal(a.scheduledAt));
  const [mins, setMins] = useState(a.durationMinutes ? String(num(a.durationMinutes)) : "");
  const [tries, setTries] = useState(a.maxAttempts ? String(num(a.maxAttempts)) : "");
  const [pass, setPass] = useState(a.passMarkPercent ? String(num(a.passMarkPercent)) : "");
  const [ins, setIns] = useState(str(a.instructions));
  const [approval, setApproval] = useState("");
  const m = whole(marks);
  const problem =
    title.trim().length < 2
      ? "The title needs at least 2 letters."
      : marks && (m === null || m < 1)
        ? "Total marks must be a whole number above 0."
        : opens && closes && new Date(closes) <= new Date(opens)
          ? "It must close after it opens."
          : mins && (whole(mins) ?? 0) < 1
            ? "Time allowed must be a whole number of minutes."
            : pass && ((whole(pass) ?? 0) < 1 || (whole(pass) ?? 0) > 100)
              ? "Pass mark is between 1 and 100."
              : "";
  return (
    <FormCard
      title={`Settings: ${str(a.title)}`}
      note="Only the title, date and time allowed are shown from the calendar; leave a box empty to keep its current value. Some changes to a paper that is already open may need an approved change request; paste its reference in the last box if the server asks for it."
      submit="Save the settings"
      busy={act.busy}
      msg={act.msg}
      err={act.err}
      disabled={!!problem}
      onSubmit={() =>
        act.run(
          Q.patchAssessmentsSettings(id),
          "PATCH",
          {
            title: title.trim(),
            ...(marks ? { totalMarks: m } : {}),
            ...(sched ? { scheduledAt: new Date(sched).toISOString() } : {}),
            ...(opens ? { opensAt: new Date(opens).toISOString() } : {}),
            ...(closes ? { closesAt: new Date(closes).toISOString() } : {}),
            ...(mins ? { durationMinutes: whole(mins) } : {}),
            ...(tries ? { maxAttempts: whole(tries) } : {}),
            ...(pass ? { passMarkPercent: whole(pass) } : {}),
            ...(ins.trim() ? { instructions: ins.trim() } : {}),
            ...(approval.trim() ? { changeApprovalId: approval.trim() } : {}),
          },
          "Settings saved.",
        )
      }
    >
      {problem && <p className="text-xs text-ink/60">Saving is off because: {problem}</p>}
      <Field label="Title" value={title} onChange={setTitle} max={200} />
      <div className="grid gap-3 sm:grid-cols-3">
        <NumBox
          label="Total marks"
          value={marks}
          onChange={setMarks}
          min={1}
          max={1000}
          hint="Empty keeps the current total."
        />
        <NumBox
          label="Time allowed"
          value={mins}
          onChange={setMins}
          min={1}
          max={600}
          suffix="minutes"
          hint="Leave empty for no limit."
        />
        <NumBox
          label="Attempts allowed"
          value={tries}
          onChange={setTries}
          min={1}
          max={20}
          hint="Empty uses the college default."
        />
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Scheduled for" type="datetime-local" value={sched} onChange={setSched} />
        <Field label="Opens" type="datetime-local" value={opens} onChange={setOpens} />
        <Field label="Closes" type="datetime-local" value={closes} onChange={setCloses} />
      </div>
      <NumBox label="Pass mark" value={pass} onChange={setPass} min={1} max={100} suffix="%" />
      <Field
        label="Instructions for learners"
        value={ins}
        onChange={setIns}
        area
        rows={4}
        max={5000}
      />
      <Field
        label="Change request reference (only if asked)"
        value={approval}
        onChange={setApproval}
      />
    </FormCard>
  );
}

export function AdmitCardsPanel() {
  const [id, setId] = useState("");
  const [n, setN] = useState(0);
  const list = useGet<unknown>(id ? Q.getAssessmentsAdmitCards(id) : null, [id, n]);
  const gen = useResult<Rec>();
  const [code, setCode] = useState("");
  const [checked, setChecked] = useState("");
  const verify = useGet<Rec>(checked ? Q.getAdmitCardsVerify(checked) : null, [checked]);
  const rows = rowsOf(list.data, "items", "cards");
  return (
    <div className="space-y-4">
      <Banner>
        An admit card carries the learner’s own photo, a signed code and a QR code. It is for an
        invigilator to compare by eye; nothing here matches faces automatically. Learners with no
        photo on file are skipped.
      </Banner>
      <AssessmentChoice value={id} onChange={setId} />
      {id && (
        <>
          <Panel
            title="Issue cards"
            action={
              <Go
                busy={gen.busy}
                onClick={() =>
                  void gen
                    .run(Q.postAssessmentsAdmitCardsGenerate(id), "POST", {})
                    .then(() => setN((x) => x + 1))
                }
              >
                Issue to everyone enrolled
              </Go>
            }
          >
            {gen.err && (
              <p role="alert" className="text-sm text-red-700">
                {gen.err}
              </p>
            )}
            {gen.data && (
              <Tally
                items={[
                  { k: "Issued", v: num(gen.data.issued), tone: "ok" },
                  {
                    k: "Skipped: no photo",
                    v: num(gen.data.skippedNoPhoto),
                    tone: num(gen.data.skippedNoPhoto) ? "warn" : "neutral",
                  },
                  { k: "Enrolled", v: num(gen.data.totalEnrolled) },
                ]}
              />
            )}
          </Panel>
          <Section title={`Cards issued (${rows.length})`}>
            <Loaded q={list}>
              {() =>
                rows.length === 0 ? (
                  <Empty>No cards have been issued for this assessment.</Empty>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <caption className="sr-only">Admit cards</caption>
                      <thead>
                        <tr className="border-b border-line text-xs uppercase text-ink/60">
                          <th className="py-2 pr-3">Learner</th>
                          <th className="pr-3">Number</th>
                          <th className="pr-3">Issued</th>
                          <th>Code</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((r) => {
                          const s = rec(r.student);
                          return (
                            <tr key={str(r.id)} className="border-b border-line/60">
                              <td className="py-2 pr-3">{str(s.fullName)}</td>
                              <td className="pr-3">{str(s.studentNumber)}</td>
                              <td className="pr-3">{stamp(str(r.issuedAt))}</td>
                              <td>
                                <Go
                                  quiet
                                  onClick={() => {
                                    setCode(str(r.documentId));
                                    setChecked(str(r.documentId));
                                  }}
                                >
                                  Check
                                </Go>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )
              }
            </Loaded>
          </Section>
        </>
      )}
      <Panel
        title="Check a card"
        note="Type the code printed under the QR code. This is what an invigilator’s scan opens."
      >
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-[16rem] flex-1">
            <Field label="Card code" value={code} onChange={setCode} />
          </div>
          <Go disabled={code.trim().length < 6} onClick={() => setChecked(code.trim())}>
            Check it
          </Go>
        </div>
        {checked &&
          (verify.err ? (
            <Banner tone="danger" title="Not a valid card">
              {verify.err}
            </Banner>
          ) : (
            verify.data && (
              <Banner
                tone={bool(verify.data.valid) ? "ok" : "danger"}
                title={bool(verify.data.valid) ? "Genuine card" : "Not valid"}
              >
                {bool(verify.data.valid)
                  ? `${str(verify.data.studentName)} (${str(verify.data.studentNumber)}) · ${str(verify.data.assessmentTitle)} · issued ${stamp(str(verify.data.issuedAt))}`
                  : str(verify.data.message)}
              </Banner>
            )
          ))}
      </Panel>
    </div>
  );
}

const SESSION_NAME: Record<string, string> = {
  in_progress: "Sitting now",
  overdue: "Past the time limit",
  submitted: "Handed in",
  ended: "Ended",
};
export function SittingPanel() {
  const [id, setId] = useState("");
  const [live, setLive] = useState(true);
  const q = useGet<Rec>(id ? Q.getSessions(id) : null, [id]);
  usePolling(q.reload, 20000, !!id && live);
  return (
    <div className="space-y-4">
      <AssessmentChoice value={id} onChange={setId} />
      {!id ? (
        <Empty>Choose an assessment to see who is sitting it.</Empty>
      ) : (
        <Loaded q={q}>
          {(d) => {
            const s = rec(d.summary);
            const rows = asArr<Rec>(d.sessions);
            return (
              <div className="space-y-3">
                <Stats>
                  <Stat label="Started" value={num(s.total)} />
                  <Stat label="Sitting now" value={num(s.inProgress)} tone="ok" />
                  <Stat
                    label="Past the limit"
                    value={num(s.overdue)}
                    tone={num(s.overdue) ? "warn" : "neutral"}
                  />
                  <Stat label="Handed in" value={num(s.submitted)} />
                </Stats>
                <label className="flex min-h-[44px] items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={live}
                    onChange={(e) => setLive(e.target.checked)}
                  />{" "}
                  Refresh every 20 seconds
                </label>
                {rows.length === 0 ? (
                  <Empty>Nobody has opened the paper yet.</Empty>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <caption className="sr-only">Sittings</caption>
                      <thead>
                        <tr className="border-b border-line text-xs uppercase text-ink/60">
                          <th className="py-2 pr-3">Learner</th>
                          <th className="pr-3">Started</th>
                          <th className="pr-3">Must finish by</th>
                          <th className="pr-3">Status</th>
                          <th>Flags</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((r) => (
                          <tr key={str(r.sessionId)} className="border-b border-line/60">
                            <td className="py-2 pr-3">
                              {str(r.studentName)}{" "}
                              <span className="text-xs text-ink/55">{str(r.studentNumber)}</span>
                            </td>
                            <td className="pr-3">{stamp(str(r.startedAt))}</td>
                            <td className="pr-3">
                              {stamp(str(r.deadline))}
                              {num(r.extraMinutes) > 0 && (
                                <span className="ml-1 text-xs text-ink/60">
                                  (+{num(r.extraMinutes)} min)
                                </span>
                              )}
                            </td>
                            <td className="pr-3">
                              <StatusPill
                                status={SESSION_NAME[str(r.status)] ? str(r.status) : str(r.status)}
                              />
                            </td>
                            <td>
                              {num(r.securityFlags) > 0 ? (
                                <span className="font-medium text-red-700">
                                  {num(r.securityFlags)}
                                </span>
                              ) : (
                                "0"
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            );
          }}
        </Loaded>
      )}
    </div>
  );
}

export function IncidentsPanel({ canDecide }: { canDecide: boolean }) {
  const [n, setN] = useState(0);
  const act = useAction(() => setN((x) => x + 1));
  const list = useGet<unknown>(canDecide ? Q.getIncidents : null, [n]);
  const [assessmentId, setAssessmentId] = useState("");
  const [text, setText] = useState("");
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [filter, setFilter] = useState("open");
  const rows = rowsOf(list.data, "items").filter(
    (r) => filter === "all" || str(r.status) === filter,
  );
  const problem = !assessmentId
    ? "Choose the assessment."
    : text.trim().length < 5
      ? "Describe what happened (at least 5 letters)."
      : "";
  return (
    <div className="space-y-4">
      <FormCard
        title="Record an incident"
        submit="Record it"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem}
        onSubmit={async () => {
          if (
            await act.run(
              Q.postIncidents,
              "POST",
              { assessmentId, description: text.trim() },
              "Incident recorded.",
            )
          )
            setText("");
        }}
      >
        {problem && <p className="text-xs text-ink/60">Recording is off because: {problem}</p>}
        <AssessmentChoice
          value={assessmentId}
          onChange={setAssessmentId}
          label="Which assessment was it during?"
        />
        <Field label="What happened" value={text} onChange={setText} area rows={4} max={4000} />
      </FormCard>
      {canDecide && (
        <Section title="Incident log">
          <Select
            label="Show"
            value={filter}
            onChange={setFilter}
            options={[
              { id: "open", label: "Open" },
              { id: "investigating", label: "Being investigated" },
              { id: "resolved", label: "Resolved" },
              { id: "all", label: "All" },
            ]}
          />
          <Loaded q={list}>
            {() =>
              rows.length === 0 ? (
                <Empty>No incidents in this view.</Empty>
              ) : (
                <ul className="space-y-2">
                  {rows.map((r) => {
                    const id = str(r.id);
                    return (
                      <li key={id} className="rounded border border-line bg-white p-3 text-sm">
                        <div className="flex flex-wrap justify-between gap-2">
                          <span className="font-medium">
                            {str(rec(r.assessment).title) || "Assessment"}
                          </span>
                          <StatusPill status={str(r.status)} />
                        </div>
                        <p className="mt-1">{str(r.description)}</p>
                        <p className="text-xs text-ink/55">Recorded {stamp(str(r.createdAt))}</p>
                        {str(r.resolution) && (
                          <p className="mt-1 text-xs">
                            <b>Resolution:</b> {str(r.resolution)}
                          </p>
                        )}
                        {str(r.status) !== "resolved" && (
                          <div className="mt-2 space-y-2">
                            <Field
                              label="Note for the record"
                              value={notes[id] ?? ""}
                              onChange={(v) => setNotes({ ...notes, [id]: v })}
                              max={2000}
                            />
                            <div className="flex flex-wrap gap-2">
                              {str(r.status) === "open" && (
                                <Go
                                  quiet
                                  busy={act.busy}
                                  onClick={() =>
                                    void act.run(
                                      Q.patchIncidents(id),
                                      "PATCH",
                                      {
                                        status: "investigating",
                                        resolution: (notes[id] ?? "").trim() || undefined,
                                      },
                                      "Marked as being investigated.",
                                    )
                                  }
                                >
                                  Start investigating
                                </Go>
                              )}
                              <TwoStep
                                label="Resolve"
                                sure="Yes, resolved"
                                disabled={(notes[id] ?? "").trim().length < 3}
                                onYes={() =>
                                  void act.run(
                                    Q.patchIncidents(id),
                                    "PATCH",
                                    { status: "resolved", resolution: (notes[id] ?? "").trim() },
                                    "Incident resolved.",
                                  )
                                }
                              />
                            </div>
                            {(notes[id] ?? "").trim().length < 3 && (
                              <p className="text-xs text-ink/60">
                                Resolving needs a short note saying how it was settled.
                              </p>
                            )}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )
            }
          </Loaded>
        </Section>
      )}
    </div>
  );
}
