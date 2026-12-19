// A65 FDB — Feedback and quality office: asking all learners a question, exporting results, turning a finding into an improvement action, trainers’ reflections on feedback,
// signing off a course review, a learner’s whole experience, lesson alerts and the audit trail.
// Real routes (under /registry-fdb): POST /satisfaction, GET /question-types, GET /surveys/:id/export, POST /surveys/:id/actions, GET /surveys/:id/reflection-coverage,
// GET /reflections/linked, POST /reflections/:id/link, POST /reflections/:id/unlink, POST /course-reviews/:id/submit, GET /courses/:id/review-pack, GET /students/:id/experience-report,
// GET /lessons/:id/alerts, GET /audit-trail/entity/:id, GET /audit-trail/export.   Surveys are chosen from "my surveys" kept by the survey studio (local list a56-my-surveys).
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Check, Field, StatusPill, TwoStep, stamp, dayOnly, useLocalList, dateIso } from "../ui56";
import { Banner, Empty, Segmented, asArr, bool, clip, num, rec, str, type Rec } from "../ui57";
import { Go, Panel, Tally } from "../ui59";
import { FormCard, Select } from "../ui60";
import { Choose1, useCourseList } from "../ui61";
import { Section, useResult } from "../ui62";
import { PersonPicker, useDirectory } from "../ui58";
import { F } from "./fdbRoutes";

const rowsOf = (d: unknown, ...k: string[]): Rec[] =>
  Array.isArray(d) ? (d as Rec[]) : asArr<Rec>(d, ...k);
type Mine = { id: string; title: string };
function saveFile(name: string, text: string, type = "text/csv;charset=utf-8") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
export function SurveyChoice({
  value,
  onChange,
  label = "Which survey?",
}: {
  value: string;
  onChange: (id: string) => void;
  label?: string;
}) {
  const [list] = useLocalList<Mine>("a56-my-surveys");
  return (
    <Choose1
      label={label}
      value={value}
      onChange={onChange}
      options={list.map((s) => ({ id: s.id, label: s.title }))}
      none={list.length ? "Choose…" : "No surveys yet — create one in the survey studio"}
      wide
      hint="Shows the surveys you made on this device."
    />
  );
}

const ROLE_LABEL: Record<string, string> = {
  STUDENT: "Learners",
  TRAINER: "Trainers",
  DEPARTMENT_HEAD: "Heads of department",
  PROGRAMME_COORDINATOR: "Programme coordinators",
  ALUMNUS: "Alumni",
  COUNSELLOR: "Counsellors",
  LIBRARIAN: "Librarians",
};
export function SatisfactionPanel() {
  const guide = useGet<unknown>(F.getQuestionTypes);
  const courses = useCourseList();
  const act = useAction();
  const [kind, setKind] = useState<"roles" | "course">("roles");
  const [roles, setRoles] = useState<string[]>(["STUDENT"]);
  const [courseId, setCourseId] = useState("");
  const [title, setTitle] = useState("");
  const [desc, setDesc] = useState("");
  const [opens, setOpens] = useState("");
  const [closes, setCloses] = useState("");
  const [anon, setAnon] = useState(true);
  const [min, setMin] = useState("5");
  const [every, setEvery] = useState("0");
  const [qs, setQs] = useState<
    { type: string; prompt: string; options: string; required: boolean }[]
  >([]);
  const types = rowsOf(guide.data, "types", "items");
  const problem =
    kind === "roles" && roles.length === 0
      ? "Choose at least one group."
      : kind === "course" && !courseId
        ? "Choose the course."
        : closes && opens && new Date(closes) <= new Date(opens)
          ? "It must close after it opens."
          : qs.some((q) => q.prompt.trim().length < 3)
            ? "Every added question needs its wording."
            : "";
  const toggle = (r: string) =>
    setRoles(roles.includes(r) ? roles.filter((x) => x !== r) : [...roles, r]);
  return (
    <div className="space-y-4">
      <Banner>
        Use this to ask a whole group the college’s standard satisfaction questions. Leave the
        question list empty to use the standard set, or add your own.
      </Banner>
      <FormCard
        title="New satisfaction survey"
        submit="Create the survey"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!problem}
        onSubmit={() =>
          act.run(
            F.postSatisfaction,
            "POST",
            {
              title: title.trim() || undefined,
              description: desc.trim() || undefined,
              audience: kind === "roles" ? { kind: "roles", roles } : { kind: "course", courseId },
              opensAt: opens ? new Date(opens).toISOString() : null,
              closesAt: closes ? new Date(closes).toISOString() : null,
              anonymous: anon,
              minResponses: Number(min) || 5,
              reminderEveryDays: Number(every) || undefined,
              questions: qs.length
                ? qs.map((q) => ({
                    type: q.type,
                    prompt: q.prompt.trim(),
                    options: q.options
                      .split("\n")
                      .map((o) => o.trim())
                      .filter(Boolean),
                    required: q.required,
                  }))
                : undefined,
            },
            "Survey created. Find it in the survey studio to publish it.",
          )
        }
      >
        {problem && <p className="text-xs text-ink/60">Creating is off because: {problem}</p>}
        <Field label="Title (optional)" value={title} onChange={setTitle} max={200} />
        <Field
          label="Why you are asking (optional)"
          value={desc}
          onChange={setDesc}
          area
          rows={2}
          max={1000}
        />
        <Segmented
          name="aud-kind"
          value={kind}
          onChange={setKind}
          options={[
            { id: "roles", label: "Groups of people" },
            { id: "course", label: "One course" },
          ]}
        />
        {kind === "roles" ? (
          <fieldset className="grid gap-1 sm:grid-cols-2">
            <legend className="text-sm font-medium">Who should answer?</legend>
            {Object.entries(ROLE_LABEL).map(([r, l]) => (
              <Check key={r} label={l} checked={roles.includes(r)} onChange={() => toggle(r)} />
            ))}
          </fieldset>
        ) : (
          <Choose1
            label="Course"
            value={courseId}
            onChange={setCourseId}
            options={courses.options}
            none="Choose…"
            wide
          />
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Opens" type="datetime-local" value={opens} onChange={setOpens} />
          <Field label="Closes" type="datetime-local" value={closes} onChange={setCloses} />
        </div>
        <Check label="Answers are anonymous" checked={anon} onChange={setAnon} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            label="Show results only after this many answers"
            type="number"
            value={min}
            onChange={setMin}
          />
          <Field
            label="Remind people every (days, 0 = never)"
            type="number"
            value={every}
            onChange={setEvery}
          />
        </div>
        <Section title={`Your own questions (${qs.length})`}>
          {qs.map((q, i) => (
            <div key={i} className="space-y-2 rounded border border-line bg-white p-3">
              <div className="grid gap-2 sm:grid-cols-[12rem_1fr]">
                <Select
                  label="Type"
                  value={q.type}
                  onChange={(v) => setQs(qs.map((x, k) => (k === i ? { ...x, type: v } : x)))}
                  options={(types.length
                    ? types
                    : [
                        { type: "likert", label: "Agree / disagree" },
                        { type: "rating", label: "Rating 1–5" },
                        { type: "yes_no", label: "Yes or no" },
                        { type: "text", label: "Written answer" },
                        { type: "single", label: "Choose one" },
                      ]
                  ).map((t) => ({
                    id: str(t.type ?? t.id),
                    label: str(t.label ?? t.name ?? t.type),
                  }))}
                />
                <Field
                  label="Question"
                  value={q.prompt}
                  onChange={(v) => setQs(qs.map((x, k) => (k === i ? { ...x, prompt: v } : x)))}
                  max={300}
                />
              </div>
              {(q.type === "single" || q.type === "multi") && (
                <Field
                  label="Choices (one per line)"
                  value={q.options}
                  onChange={(v) => setQs(qs.map((x, k) => (k === i ? { ...x, options: v } : x)))}
                  area
                  rows={3}
                />
              )}
              <div className="flex flex-wrap gap-3">
                <Check
                  label="Must be answered"
                  checked={q.required}
                  onChange={(v) => setQs(qs.map((x, k) => (k === i ? { ...x, required: v } : x)))}
                />
                <Go quiet onClick={() => setQs(qs.filter((_, k) => k !== i))}>
                  Remove
                </Go>
              </div>
            </div>
          ))}
          <Go
            quiet
            onClick={() =>
              setQs([...qs, { type: "likert", prompt: "", options: "", required: false }])
            }
          >
            Add a question
          </Go>
        </Section>
      </FormCard>
    </div>
  );
}

export function ExportAndActionPanel() {
  const [id, setId] = useState("");
  const [n, setN] = useState(0);
  const [exp, setExp] = useState<{ err: string; busy: boolean }>({ err: "", busy: false });
  const act = useAction(() => setN((x) => x + 1));
  const dir = useDirectory();
  const [finding, setFinding] = useState("");
  const [title, setTitle] = useState("");
  const [owner, setOwner] = useState("");
  const [due, setDue] = useState("");
  const [qid, setQid] = useState("");
  const prev = useGet<Rec>(id ? `/registry-fdb/surveys/${id}/preview` : null, [id]);
  const cov = useGet<Rec>(id ? F.getSurveysReflectionCoverage(id) : null, [id, n]);
  const questions = asArr<Rec>(rec(prev.data).questions);
  async function download() {
    setExp({ err: "", busy: true });
    try {
      const r = await (await import("../../../lib/api")).apiFetch<Rec>(F.getSurveysExport(id));
      saveFile(str(r.filename) || "survey.csv", str(r.csv));
      setExp({ err: "", busy: false });
    } catch (e) {
      setExp({ err: e instanceof Error ? e.message : "The export failed.", busy: false });
    }
  }
  const problem = !id
    ? "Choose the survey."
    : finding.trim().length < 10
      ? "Describe the finding (at least 10 letters)."
      : title.trim().length < 3
        ? "Give the action a title."
        : !owner
          ? "Choose who owns it."
          : "";
  return (
    <div className="space-y-4">
      <SurveyChoice value={id} onChange={setId} />
      {id && (
        <>
          <Panel
            title="Export the answers"
            note="A file with every answer. It is refused until enough people have answered, so nobody can be picked out."
          >
            <Go busy={exp.busy} onClick={() => void download()}>
              Download as CSV
            </Go>
            {exp.err && <Banner tone="warn">{exp.err}</Banner>}
          </Panel>
          <Panel title="Have trainers reflected on it?">
            <Loaded q={cov}>
              {(d) => (
                <Tally
                  items={[
                    {
                      k: "Reflections linked",
                      v: num(d.reflectionsLinked),
                      tone: bool(d.reflectedOn) ? "ok" : "warn",
                    },
                    {
                      k: "Status",
                      v: bool(d.reflectedOn) ? "Reflected on" : "No one has reflected yet",
                    },
                  ]}
                />
              )}
            </Loaded>
          </Panel>
          <FormCard
            title="Turn a finding into an improvement action"
            submit="Create the action"
            busy={act.busy}
            msg={act.msg}
            err={act.err}
            disabled={!!problem}
            onSubmit={async () => {
              if (
                await act.run(
                  F.postSurveysActions(id),
                  "POST",
                  {
                    finding: finding.trim(),
                    title: title.trim(),
                    ownerUserId: owner,
                    dueDate: due ? dateIso(due) : null,
                    questionId: qid || null,
                  },
                  "Action created and given an owner.",
                )
              ) {
                setFinding("");
                setTitle("");
              }
            }}
          >
            {problem && <p className="text-xs text-ink/60">Creating is off because: {problem}</p>}
            {questions.length > 0 && (
              <Select
                label="Which question does it come from? (optional)"
                value={qid}
                onChange={setQid}
                none="The survey as a whole"
                options={questions.map((q) => ({ id: str(q.id), label: clip(str(q.prompt), 80) }))}
              />
            )}
            <Field
              label="What the feedback showed"
              value={finding}
              onChange={setFinding}
              area
              rows={3}
              max={1000}
            />
            <Field label="Action to take" value={title} onChange={setTitle} max={300} />
            <PersonPicker
              labelText="Owner"
              value={owner}
              onChange={setOwner}
              people={dir.people}
              ok={dir.ok}
              roles={["TRAINER", "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR", "QA_OFFICER"]}
            />
            <Field label="Due" type="date" value={due} onChange={setDue} />
          </FormCard>
        </>
      )}
    </div>
  );
}

export function ReflectionLinksPanel() {
  const [n, setN] = useState(0);
  const mine = useGet<unknown>(F.getReflectionsLinked, [n]);
  const refl = useGet<unknown>("/registry-trn/reflections", [n]);
  const act = useAction(() => setN((x) => x + 1));
  const [rid, setRid] = useState("");
  const [sid, setSid] = useState("");
  const [finding, setFinding] = useState("");
  const rows = rowsOf(mine.data, "items");
  const options = rowsOf(refl.data, "items", "reflections").map((r) => ({
    id: str(r.id),
    label: `${dayOnly(str(r.createdAt))} · ${clip(str(r.body), 70)}`,
  }));
  const problem = !rid
    ? "Choose your reflection."
    : !sid
      ? "Choose the survey."
      : finding.trim().length < 10
        ? "Describe the finding (at least 10 letters)."
        : "";
  return (
    <div className="space-y-4">
      <Banner>
        Link a reflection you wrote to the feedback it responds to. Quality staff see only that it
        was done, never your words.
      </Banner>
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
      <Section title="Your linked reflections">
        <Loaded q={mine}>
          {() =>
            rows.length === 0 ? (
              <Empty>Nothing linked yet.</Empty>
            ) : (
              <ul className="space-y-2">
                {rows.map((r) => (
                  <li key={str(r.id)} className="rounded border border-line bg-white p-3 text-sm">
                    <p>{clip(str(r.body), 160)}</p>
                    <ul className="mt-1 space-y-1">
                      {asArr<Rec>(r.findings).map((f, i) => (
                        <li
                          key={i}
                          className="flex flex-wrap items-center justify-between gap-2 text-xs"
                        >
                          <span>
                            <b>{str(f.survey)}</b>: {str(f.finding)}
                          </span>
                          <TwoStep
                            label="Unlink"
                            sure="Yes, unlink"
                            onYes={() =>
                              void act.run(
                                F.postReflectionsUnlink(str(r.id)),
                                "POST",
                                { surveyId: str(f.surveyId) },
                                "Unlinked.",
                              )
                            }
                          />
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Section>
      <FormCard
        title="Link a reflection to a finding"
        submit="Link it"
        busy={act.busy}
        disabled={!!problem}
        onSubmit={async () => {
          if (
            await act.run(
              F.postReflectionsLink(rid),
              "POST",
              { surveyId: sid, finding: finding.trim() },
              "Linked.",
            )
          )
            setFinding("");
        }}
      >
        {problem && <p className="text-xs text-ink/60">Linking is off because: {problem}</p>}
        <Choose1
          label="Your reflection"
          value={rid}
          onChange={setRid}
          options={options}
          none={refl.busy ? "Loading…" : options.length ? "Choose…" : "You have no reflections yet"}
          wide
        />
        <SurveyChoice value={sid} onChange={setSid} />
        <Field
          label="The finding it responds to"
          value={finding}
          onChange={setFinding}
          area
          rows={3}
          max={1000}
        />
      </FormCard>
    </div>
  );
}

const CHECKS = [
  { id: "outcomes_covered", label: "Every learning outcome is covered" },
  { id: "content_current", label: "Content is up to date" },
  { id: "assessments_aligned", label: "Assessments match the outcomes" },
  { id: "learner_feedback_acted_on", label: "Learner feedback has been acted on" },
  { id: "accessible_and_inclusive", label: "Accessible and inclusive" },
];
export function CourseReviewPanel() {
  const courses = useCourseList();
  const [cid, setCid] = useState("");
  const [n, setN] = useState(0);
  const pack = useGet<Rec>(cid ? F.getCoursesReviewPack(cid) : null, [cid, n]);
  const act = useAction(() => setN((x) => x + 1));
  const [ticks, setTicks] = useState<Record<string, boolean>>({});
  const [note, setNote] = useState("");
  return (
    <div className="space-y-4">
      <Choose1
        label="Course under review"
        value={cid}
        onChange={setCid}
        options={courses.options}
        none="Choose a course…"
        wide
      />
      {cid && (
        <Loaded q={pack}>
          {(d) => {
            const last = rec(d.lastReview);
            const rid = str(last.id);
            const open = rid && ["assigned", "in_review"].includes(str(last.status));
            return (
              <div className="space-y-4">
                <Tally
                  items={[
                    {
                      k: "Lessons past review",
                      v: num(d.lessonsPastReview),
                      tone: num(d.lessonsPastReview) ? "warn" : "ok",
                    },
                    {
                      k: "Lessons never reviewed",
                      v: num(d.lessonsWithoutReview),
                      tone: num(d.lessonsWithoutReview) ? "warn" : "ok",
                    },
                    { k: "Open actions", v: num(d.openActions) },
                    {
                      k: "Learner rating",
                      v: rec(d.rating).shown
                        ? `${num(rec(d.rating).average)} (${num(rec(d.rating).responses)})`
                        : "Too few answers",
                    },
                  ]}
                />
                {asArr<unknown>(d.flags).length > 0 && (
                  <Banner tone="warn" title="Things the reviewer should know">
                    {asArr<unknown>(d.flags).map(String).join(" · ")}
                  </Banner>
                )}
                {!open ? (
                  <Empty>
                    No review is waiting for a decision on this course. Ask quality to assign one.
                  </Empty>
                ) : (
                  <FormCard
                    title="Your review"
                    submit="Submit the review"
                    busy={act.busy}
                    msg={act.msg}
                    err={act.err}
                    disabled={note.trim().length < 5}
                    onSubmit={() =>
                      act.run(
                        F.postCourseReviewsSubmit(rid),
                        "POST",
                        {
                          checklist: Object.fromEntries(CHECKS.map((c) => [c.id, !!ticks[c.id]])),
                          note: note.trim(),
                        },
                        "Review submitted.",
                      )
                    }
                  >
                    <p className="text-sm">
                      Tick what is true. Ticking everything approves the course; anything left
                      unticked asks for changes.
                    </p>
                    {CHECKS.map((c) => (
                      <Check
                        key={c.id}
                        label={c.label}
                        checked={!!ticks[c.id]}
                        onChange={(v) => setTicks({ ...ticks, [c.id]: v })}
                      />
                    ))}
                    <Field
                      label="Comments for the course team"
                      value={note}
                      onChange={setNote}
                      area
                      rows={4}
                      max={2000}
                    />
                    {note.trim().length < 5 && (
                      <p className="text-xs text-ink/60">
                        Submitting is off until you write a comment.
                      </p>
                    )}
                  </FormCard>
                )}
              </div>
            );
          }}
        </Loaded>
      )}
    </div>
  );
}

export function ExperienceReportPanel() {
  const dir = useDirectory();
  const [s, setS] = useState("");
  const r = useGet<Rec>(s ? F.getStudentsExperienceReport(s) : null, [s]);
  return (
    <div className="space-y-4">
      <Banner tone="warn">
        Opening a learner’s experience report is recorded. Only student-support staff, the registrar
        and the principal may do it.
      </Banner>
      <PersonPicker
        labelText="Learner"
        value={s}
        onChange={setS}
        people={dir.people}
        ok={dir.ok}
        roles={["STUDENT"]}
      />
      {s && (
        <Loaded q={r}>
          {(d) => (
            <div className="space-y-3">
              <Tally
                items={Object.entries(d)
                  .filter(([, v]) => typeof v === "number" || typeof v === "string")
                  .slice(0, 8)
                  .map(([k, v]) => ({
                    k: k.replace(/([A-Z])/g, " $1").toLowerCase(),
                    v: String(v),
                  }))}
              />
              {Object.entries(d)
                .filter(([, v]) => Array.isArray(v) && (v as unknown[]).length)
                .map(([k, v]) => (
                  <Panel
                    key={k}
                    title={k.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase())}
                  >
                    <ul className="space-y-1 text-sm">
                      {(v as Rec[]).slice(0, 10).map((x, i) => (
                        <li key={i} className="rounded border border-line bg-white p-2">
                          {typeof x === "object"
                            ? Object.values(x)
                                .filter((y) => typeof y !== "object")
                                .map(String)
                                .join(" · ")
                            : String(x)}
                        </li>
                      ))}
                    </ul>
                  </Panel>
                ))}
            </div>
          )}
        </Loaded>
      )}
    </div>
  );
}

export function TrailPanel() {
  const [type, setType] = useState("Survey");
  const [id, setId] = useState("");
  const [asked, setAsked] = useState("");
  const q = useGet<unknown>(
    asked ? `${F.getAuditTrailEntity(asked)}?entityType=${encodeURIComponent(type)}` : null,
    [asked, type],
  );
  const rows = rowsOf(rec(q.data).entries ?? q.data, "entries", "items");
  const out = useResult<Rec>();
  const [prefix, setPrefix] = useState("");
  return (
    <div className="space-y-4">
      <Panel
        title="History of one thing"
        note="Everything done to a survey, lesson or action, oldest last."
      >
        <div className="grid items-end gap-3 sm:grid-cols-[12rem_1fr_auto]">
          <Select
            label="Kind"
            value={type}
            onChange={setType}
            options={[
              { id: "Survey", label: "Survey" },
              { id: "Lesson", label: "Lesson" },
              { id: "Course", label: "Course" },
              { id: "CourseImprovementAction", label: "Improvement action" },
            ]}
          />
          <Field
            label="Its reference"
            value={id}
            onChange={setId}
            hint="Copy it from the survey studio or the page that links here."
          />
          <Go disabled={id.trim().length < 6} onClick={() => setAsked(id.trim())}>
            Show history
          </Go>
        </div>
        {asked && (
          <Loaded q={q}>
            {() =>
              rows.length === 0 ? (
                <Empty>No recorded events.</Empty>
              ) : (
                <ol className="space-y-1 text-sm">
                  {rows.map((e, i) => (
                    <li key={i} className="rounded border border-line bg-white p-2">
                      <span className="text-xs text-ink/60">{stamp(str(e.when))}</span>{" "}
                      <b>{str(e.what).replace(/_/g, " ").toLowerCase()}</b> by{" "}
                      {str(rec(e.who).email) || "system"}
                    </li>
                  ))}
                </ol>
              )
            }
          </Loaded>
        )}
      </Panel>
      <Panel title="Download the trail as a file" note="Up to 500 of the latest events.">
        <Field
          label="Only events starting with (optional)"
          value={prefix}
          onChange={setPrefix}
          placeholder="e.g. SURVEY"
        />
        <Go
          busy={out.busy}
          onClick={() =>
            void out
              .run(
                `${F.getAuditTrailExport}${prefix.trim() ? `?prefix=${encodeURIComponent(prefix.trim())}` : ""}`,
                "GET",
              )
              .then((r) => r && saveFile(str(r.filename) || "trail.csv", str(r.csv)))
          }
        >
          Download CSV
        </Go>
        {out.err && <Banner tone="warn">{out.err}</Banner>}
        {out.data && <p className="text-xs text-ink/65">{num(out.data.rows)} rows saved.</p>}
      </Panel>
    </div>
  );
}

export function LessonAlertsPanel() {
  const [id, setId] = useState("");
  const [asked, setAsked] = useState("");
  const q = useGet<unknown>(asked ? F.getLessonsAlerts(asked) : null, [asked]);
  const rows = rowsOf(q.data);
  return (
    <div className="space-y-3">
      <Banner>
        Each time a lesson is flagged as out of date, the alert is kept here, newest first.
      </Banner>
      <div className="grid items-end gap-3 sm:grid-cols-[1fr_auto]">
        <Field label="Lesson reference" value={id} onChange={setId} />
        <Go disabled={id.trim().length < 6} onClick={() => setAsked(id.trim())}>
          Show alerts
        </Go>
      </div>
      {asked && (
        <Loaded q={q}>
          {() =>
            rows.length === 0 ? (
              <Empty>No alerts for this lesson.</Empty>
            ) : (
              <ul className="space-y-1 text-sm">
                {rows.map((a, i) => (
                  <li key={str(a.id) || i} className="rounded border border-line bg-white p-2">
                    {stamp(str(a.alertedAt))}{" "}
                    <StatusPill status={str(a.reason) || str(a.kind) || "alert"} /> {str(a.message)}
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      )}
    </div>
  );
}
