// A65 EXD — Exam day. Real routes: GET /registry-exam-ops/timetable/mine, GET /registry-exam-ops/timetable/mine.ics, GET /registry-exam-ops/timetable,
// GET /registry-exam-ops/assessments/:id/eligibility/mine, POST /registry-exam-ops/assessments/:id/eligibility/roll,
// POST /registry-exam-ops/assessments/:id/registrations/sync, GET /registry-exam-ops/assessments/:id/registrations,
// GET|DELETE /registry-exam-ops/assessments/:id/sets, POST /registry-exam-ops/assessments/:id/sets/generate, POST /registry-exam-ops/assessments/:id/sets/:userId,
// GET|PUT /quiz-attempts/accessibility/mine, GET /quiz-attempts/:assessmentId/accessibility, GET /quiz-attempts/:assessmentId/diagnostic/mine.
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, StatusPill, TwoStep, downloadFrom, stamp } from "../ui56";
import { Banner, Empty, asArr, num, rec, str, type Rec } from "../ui57";
import { Go, Tally } from "../ui59";
import { FormCard } from "../ui60";
import { AutoTable, Choose1, FactList, useAssessmentOptions, useCourseList } from "../ui61";
import { Section } from "../ui62";
import { EO } from "./registry-exam-opsRoutes";
import { QZA } from "./quiz-attemptsRoutes";

const rowsOf = (d: unknown, ...k: string[]): Rec[] =>
  Array.isArray(d) ? (d as Rec[]) : asArr<Rec>(d, ...k);
const Status = ({ act }: { act: { msg: string; err: string } }) => (
  <>
    {act.msg && (
      <p role="status" className="text-sm text-green-800">
        {act.msg}
      </p>
    )}
    {act.err && (
      <p role="alert" className="text-sm text-red-700">
        {act.err}
      </p>
    )}
  </>
);

export function MyTimetablePanel() {
  const q = useGet<unknown>(EO.getTimetableMine);
  const rows = rowsOf(q.data, "exams", "items", "rows");
  const [err, setErr] = useState("");
  const assess = useAssessmentOptions();
  const [pick, setPick] = useState("");
  const elig = useGet<unknown>(pick ? EO.getAssessmentsEligibilityMine(pick) : null, [pick]);
  const e = rec(elig.data);
  return (
    <div className="space-y-4">
      {err && (
        <p role="alert" className="text-sm text-red-700">
          {err}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-medium">Your exams</h3>
        <Go
          quiet
          onClick={async () => {
            setErr("");
            try {
              await downloadFrom(EO.getTimetableMineIcs, "my-exams.ics");
            } catch (x) {
              setErr((x as Error).message || "The calendar file could not be made.");
            }
          }}
        >
          Add to my calendar (.ics)
        </Go>
      </div>
      <Loaded q={q}>
        {() =>
          rows.length === 0 ? (
            <Empty>You have no exam on your timetable yet.</Empty>
          ) : (
            <ul className="space-y-2">
              {rows.map((r, i) => (
                <li
                  key={str(r.assessmentId ?? r.id) || i}
                  className="rounded border border-line bg-white p-3 text-sm"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">{str(r.title ?? rec(r.assessment).title)}</span>
                    <span>{stamp(str(r.startsAt ?? r.scheduledAt))}</span>
                  </div>
                  <p className="text-xs text-ink/60">
                    {str(r.venue) || "Venue to be confirmed"}
                    {str(r.section) && ` · Section ${str(r.section)}`}
                  </p>
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
      <Section title="Can I sit this exam?">
        <Choose1
          label="Exam"
          value={pick}
          onChange={setPick}
          options={assess.options}
          none="Choose an exam…"
          wide
        />
        {pick && (
          <Loaded q={elig}>
            {() => (
              <div className="mt-2 space-y-2">
                <StatusPill status={e.eligible === false ? "Not eligible" : "Eligible"} />
                {rowsOf(e.reasons).length > 0 || Array.isArray(e.reasons) ? (
                  <ul className="list-disc pl-5 text-sm">
                    {asArr<unknown>(e.reasons).map((r, i) => (
                      <li key={i}>{typeof r === "string" ? r : str(rec(r).message)}</li>
                    ))}
                  </ul>
                ) : (
                  <FactList data={e} />
                )}
              </div>
            )}
          </Loaded>
        )}
      </Section>
    </div>
  );
}

export function StaffTimetablePanel() {
  const courses = useCourseList();
  const [course, setCourse] = useState("");
  const [venue, setVenue] = useState("");
  const qs = [
    course && `courseId=${course}`,
    venue.trim() && `venue=${encodeURIComponent(venue.trim())}`,
  ]
    .filter(Boolean)
    .join("&");
  const q = useGet<unknown>(`${EO.getTimetable}${qs ? `?${qs}` : ""}`, [qs]);
  const rows = rowsOf(q.data, "exams", "items", "rows");
  return (
    <div className="space-y-3">
      <div className="grid gap-2 sm:grid-cols-2">
        <Choose1
          label="Course"
          value={course}
          onChange={setCourse}
          options={courses.options}
          none="Every course"
        />
        <Field label="Venue" value={venue} onChange={setVenue} />
      </div>
      <Loaded q={q}>
        {() =>
          rows.length === 0 ? (
            <Empty>No exam is on the timetable for this choice.</Empty>
          ) : (
            <AutoTable rows={rows} caption="Exam timetable" skip={["id", "assessmentId"]} />
          )
        }
      </Loaded>
    </div>
  );
}

export function CandidateSetsPanel() {
  const assess = useAssessmentOptions();
  const [aid, setAid] = useState("");
  const [n, setN] = useState(0);
  const sets = useGet<unknown>(aid ? EO.getAssessmentsSets(aid) : null, [aid, n]);
  const regs = useGet<unknown>(aid ? EO.getAssessmentsRegistrations(aid) : null, [aid, n]);
  const act = useAction(() => setN((x) => x + 1));
  const [f, setF] = useState({ size: "", seed: "" });
  const [copy, setCopy] = useState({ from: "", to: "" });
  const setRows = rowsOf(sets.data, "sets", "items", "rows");
  const regRows = rowsOf(regs.data, "registrations", "rows", "items");
  const size = Number(f.size);
  const gBad =
    !Number.isInteger(size) || size < 1
      ? "Say how many questions each candidate gets (a whole number of at least 1)."
      : !f.seed.trim()
        ? "Type any word as the seed, so the draw can be repeated."
        : "";
  const idOf = (r: Rec) => str(r.studentUserId ?? r.userId ?? rec(r.student).userId);
  const nameOf = (r: Rec) => str(r.fullName ?? r.studentName ?? rec(r.student).fullName ?? idOf(r));
  const source = setRows.find((r) => idOf(r) === copy.from);
  const cBad = !copy.from
    ? "Choose the candidate whose set you want to copy."
    : !copy.to
      ? "Choose who receives it."
      : copy.from === copy.to
        ? "Choose two different candidates."
        : "";
  return (
    <div className="space-y-4">
      <Status act={act} />
      <Choose1
        label="Exam"
        value={aid}
        onChange={setAid}
        options={assess.options}
        none="Choose an exam…"
        wide
      />
      {aid && (
        <>
          <Section title="Who is registered">
            <div className="mb-2 flex flex-wrap gap-2">
              <TwoStep
                label="Bring registrations up to date"
                sure="Yes, update"
                onYes={() =>
                  void act.run(
                    EO.postAssessmentsRegistrationsSync(aid),
                    "POST",
                    {},
                    "Registrations updated.",
                  )
                }
              />
              <TwoStep
                label="Check everyone's eligibility"
                sure="Yes, check"
                onYes={() =>
                  void act.run(
                    EO.postAssessmentsEligibilityRoll(aid),
                    "POST",
                    {},
                    "Eligibility checked.",
                  )
                }
              />
            </div>
            <Loaded q={regs}>
              {() =>
                regRows.length === 0 ? (
                  <Empty>Nobody is registered for this exam yet.</Empty>
                ) : (
                  <AutoTable
                    rows={regRows}
                    caption="Registered candidates"
                    skip={["id", "studentId", "assessmentId"]}
                  />
                )
              }
            </Loaded>
          </Section>
          <Section title="Question sets">
            <Banner>
              A set gives each candidate their own mix of questions from the paper. Sets cannot
              change once candidates have submitted.
            </Banner>
            <Loaded q={sets}>
              {() =>
                setRows.length === 0 ? (
                  <Empty>No candidate has a personal set; everyone sees the whole paper.</Empty>
                ) : (
                  <ul className="space-y-1 text-sm">
                    {setRows.map((r, i) => (
                      <li
                        key={idOf(r) || i}
                        className="flex justify-between rounded border border-line bg-white p-2"
                      >
                        <span>{nameOf(r)}</span>
                        <span className="text-ink/60">
                          {asArr<unknown>(r.questionIds).length} questions
                        </span>
                      </li>
                    ))}
                  </ul>
                )
              }
            </Loaded>
            <FormCard
              title="Draw a set for every candidate"
              submit="Draw the sets"
              busy={act.busy}
              disabled={!!gBad}
              onSubmit={async () => {
                await act.run(
                  EO.postAssessmentsSetsGenerate(aid),
                  "POST",
                  { size, seed: f.seed.trim() },
                  "Sets drawn.",
                );
              }}
            >
              {gBad && (f.size || f.seed) && (
                <p className="text-xs text-ink/60">Drawing is off because: {gBad}</p>
              )}
              <Field
                label="Questions per candidate"
                type="number"
                value={f.size}
                onChange={(v) => setF({ ...f, size: v })}
              />
              <Field
                label="Seed"
                value={f.seed}
                onChange={(v) => setF({ ...f, seed: v })}
                hint="Using the same seed again gives the same sets."
                max={60}
              />
            </FormCard>
            {setRows.length > 0 && regRows.length > 0 && (
              <FormCard
                title="Give one candidate another's set"
                submit="Give the set"
                busy={act.busy}
                disabled={!!cBad}
                onSubmit={async () => {
                  if (
                    await act.run(
                      EO.postAssessmentsSets(aid, copy.to),
                      "POST",
                      { questionIds: asArr<string>(source?.questionIds) },
                      "Set given.",
                    )
                  )
                    setCopy({ from: "", to: "" });
                }}
              >
                {cBad && <p className="text-xs text-ink/60">Giving is off because: {cBad}</p>}
                <Choose1
                  label="Copy the set of"
                  value={copy.from}
                  onChange={(v) => setCopy({ ...copy, from: v })}
                  options={setRows.map((r) => ({ id: idOf(r), label: nameOf(r) }))}
                  none="Choose…"
                />
                <Choose1
                  label="Give it to"
                  value={copy.to}
                  onChange={(v) => setCopy({ ...copy, to: v })}
                  options={regRows
                    .map((r) => ({ id: idOf(r), label: nameOf(r) }))
                    .filter((o) => o.id)}
                  none="Choose…"
                />
              </FormCard>
            )}
            {setRows.length > 0 && (
              <TwoStep
                label="Remove all sets"
                sure="Yes, remove every set"
                danger
                onYes={() =>
                  void act.run(EO.deleteAssessmentsSets(aid), "DELETE", undefined, "Sets removed.")
                }
              />
            )}
          </Section>
        </>
      )}
    </div>
  );
}

const PREFS: [string, string, string][] = [
  ["reader", "Read questions aloud", "Questions are read by the screen reader."],
  ["largeText", "Large text", "Bigger type during quizzes."],
  ["reducedMotion", "Reduce movement", "No animations or transitions."],
  ["highContrast", "High contrast", "Stronger colours for easier reading."],
];
export function QuizComfortPanel() {
  const [n, setN] = useState(0);
  const q = useGet<unknown>(QZA.getAccessibilityMine, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const [edit, setEdit] = useState<Record<string, boolean> | null>(null);
  const assess = useAssessmentOptions();
  const [pick, setPick] = useState("");
  const sit = useGet<unknown>(pick ? QZA.getAccessibility(pick) : null, [pick]);
  const diag = useGet<unknown>(pick ? QZA.getDiagnosticMine(pick) : null, [pick]);
  const cur = rec(q.data);
  const val = (k: string) => (edit ? edit[k] : cur[k] === true);
  const dr = rowsOf(diag.data, "results", "rows", "items");
  return (
    <div className="space-y-5">
      <Status act={act} />
      <Section title="How quizzes should look for me">
        <Loaded q={q}>
          {() => (
            <div className="space-y-2">
              {PREFS.map(([k, label, hint]) => (
                <label key={k} className="flex items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={val(k)}
                    onChange={(e) =>
                      setEdit({
                        ...Object.fromEntries(PREFS.map(([x]) => [x, cur[x] === true])),
                        ...edit,
                        [k]: e.target.checked,
                      })
                    }
                  />
                  <span>
                    <span className="font-medium">{label}</span>
                    <span className="block text-xs text-ink/60">{hint}</span>
                  </span>
                </label>
              ))}
              {!edit && (
                <p className="text-xs text-ink/60">
                  Saving is off because nothing has been changed.
                </p>
              )}
              <div className="flex gap-2">
                <Go
                  busy={act.busy}
                  disabled={!edit}
                  onClick={async () => {
                    if (
                      await act.run(
                        QZA.putAccessibilityMine,
                        "PUT",
                        edit,
                        "Your quiz settings are saved.",
                      )
                    )
                      setEdit(null);
                  }}
                >
                  Save
                </Go>
                {edit && (
                  <Go quiet onClick={() => setEdit(null)}>
                    Undo changes
                  </Go>
                )}
              </div>
            </div>
          )}
        </Loaded>
      </Section>
      <Section title="For one particular quiz">
        <Choose1
          label="Quiz or exam"
          value={pick}
          onChange={setPick}
          options={assess.options}
          none="Choose one…"
          wide
        />
        {pick && (
          <div className="mt-2 space-y-3">
            <Loaded q={sit}>
              {() => {
                const s = rec(sit.data);
                return (
                  <Tally
                    items={[
                      {
                        k: "Time allowed",
                        v: num(s.durationMinutes) ? `${num(s.durationMinutes)} min` : "Standard",
                      },
                      {
                        k: "Extra time",
                        v: `${num(s.extraTimeMinutes ?? rec(s.accommodation).extraTimeMinutes)} min`,
                      },
                    ]}
                  />
                );
              }}
            </Loaded>
            <Loaded q={diag}>
              {() =>
                dr.length === 0 ? (
                  <Empty>No diagnostic result for this quiz.</Empty>
                ) : (
                  <AutoTable
                    rows={dr}
                    caption="My diagnostic results"
                    skip={["id", "assessmentId"]}
                  />
                )
              }
            </Loaded>
          </div>
        )}
      </Section>
    </div>
  );
}
