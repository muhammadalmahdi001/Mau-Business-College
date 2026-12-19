// A56 — the trainer's survey studio: write a survey (or start from a template), run it, read the results, and see what learners
// said about each lesson and about the trainer's own course.
// Real routes (under /registry-fdb): POST /surveys, GET /templates, POST /templates/:id/clone, DELETE /templates/:id, GET /question-types,
// GET /lessons/:id/feedback, GET /courses/:id/trainer-feedback, GET /courses/:id/comment-access; per-survey routes live in SurveyWorkbench.
// There is no "list my surveys" route, so the surveys a person creates or opens here are remembered in this browser.
// Replaces generated forms for FDB009 survey builder, FDB010 templates, FDB011 scheduling, FDB013 reminders, FDB014 export, FDB016 trainer and lesson results.
import { useMemo, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { Badge, PortalSection } from "../../components/portal/Primitives";
import { EmptyState } from "../../components/portal/StateViews";
import RelatedTools from "../../components/portal/RelatedTools";
import SurveyWorkbench, {
  QUESTION_TYPES,
  QuestionEditor,
  blankQuestion,
  questionProblem,
  toApiQuestion,
  type DraftQuestion,
} from "../../components/portal/SurveyWorkbench";
import { Results as SurveyResultsData } from "../../components/portal/SurveyResults";
import { Loaded, Notice, TabPanel, Tabs, useAction, useGet } from "../../components/portal/ui51";
import {
  Card,
  Check,
  CourseSelect,
  Field,
  Figure,
  FigureRow,
  SubHead,
  TwoStep,
  dayOnly,
  useCall,
  useLocalList,
  useTrainerCourseOptions,
} from "../../components/portal/ui56";
import { Pick } from "../../components/portal/ui52";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

const B = "/registry-fdb";
type Mine = { id: string; title: string; status: string; kind: string };
type Template = {
  id: string;
  title: string;
  kind: string;
  anonymous: boolean;
  questions: number;
  createdAt: string;
};
type CourseOutline = {
  course: { id: string; title: string };
  modules: { id: string; title: string; lessons: { id: string; title: string }[] }[];
};

const KINDS = [
  { id: "course", label: "About a course" },
  { id: "lesson", label: "About a lesson" },
  { id: "satisfaction", label: "General satisfaction" },
  { id: "assessment", label: "About an assessment" },
  { id: "resource", label: "About a resource" },
  { id: "custom", label: "Something else" },
];
const TABS = [
  { id: "mine", label: "My surveys" },
  { id: "new", label: "Write a survey" },
  { id: "templates", label: "Templates" },
  { id: "course", label: "What learners said" },
];

/* ---------- write a survey ---------- */
function NewSurvey({ onCreated }: { onCreated: (s: Mine) => void }) {
  const { options } = useTrainerCourseOptions();
  const [kind, setKind] = useState("course");
  const [title, setTitle] = useState("");
  const [desc, setDesc] = useState("");
  const [courseId, setCourseId] = useState("");
  const [anon, setAnon] = useState(true);
  const [min, setMin] = useState("5");
  const [qs, setQs] = useState<DraftQuestion[]>([
    { type: "likert", prompt: "", options: ["", ""], required: true },
  ]);
  const act = useCall<Mine>();
  const [saved, setSaved] = useState("");
  const minNum = Number(min);
  const problems = useMemo(() => {
    const p: string[] = [];
    if (title.trim().length < 3) p.push("Give the survey a title.");
    if (!Number.isInteger(minNum) || minNum < 1 || minNum > 100)
      p.push("The minimum number of answers must be from 1 to 100.");
    if (anon && minNum < 3)
      p.push("An anonymous survey needs at least 3 answers before results show.");
    if (!qs.length) p.push("Add at least one question.");
    qs.forEach((q, i) => {
      const m = questionProblem(q);
      if (m) p.push(`Question ${i + 1}: ${m}`);
    });
    return p;
  }, [title, minNum, anon, qs]);
  const quick = (type: string, prompt: string, opts?: string[]) =>
    setQs((x) => [
      ...x.filter((q) => q.prompt.trim()),
      { type, prompt, options: opts ?? ["", ""], required: true },
    ]);
  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (problems.length) return;
        const body = {
          kind,
          title: title.trim(),
          description: desc.trim() || null,
          courseId: courseId || null,
          targetType: courseId ? "course" : null,
          targetId: courseId || null,
          anonymous: anon,
          minResponses: minNum,
          questions: qs.map(toApiQuestion),
        };
        const made = await act.call(`${B}/surveys`, "POST", body);
        if (made?.id) {
          setSaved(`Draft “${made.title}” saved. It is closed until you open it.`);
          onCreated({
            id: made.id,
            title: made.title,
            status: made.status ?? "draft",
            kind: made.kind ?? kind,
          });
          setTitle("");
          setDesc("");
          setQs([blankQuestion()]);
        }
      }}
    >
      <div className="grid gap-3 md:grid-cols-2">
        <Field label="Title" value={title} onChange={setTitle} max={200} required />
        <Pick
          label="What is it about?"
          value={kind}
          onChange={(v) => setKind(v || "course")}
          options={KINDS}
          none="Choose…"
        />
      </div>
      <Field
        label="A line for learners"
        area
        rows={2}
        value={desc}
        onChange={setDesc}
        max={1000}
        hint="Why you are asking and what you will do with the answers."
      />
      <div className="grid gap-3 md:grid-cols-3">
        <CourseSelect
          options={options}
          value={courseId}
          onChange={setCourseId}
          label="Course (optional)"
        />
        <Field
          label="Show results after this many answers"
          type="number"
          value={min}
          onChange={setMin}
          hint="Protects small groups."
        />
        <div className="pt-6">
          <Check
            label="Anonymous"
            hint="Nobody can see who answered what."
            checked={anon}
            onChange={setAnon}
          />
        </div>
      </div>
      <SubHead
        title="Questions"
        hint={`Up to 40. ${QUESTION_TYPES.length} kinds of answer are available.`}
      />
      <div className="flex flex-wrap gap-2 text-xs">
        <span className="py-1 text-ink/60">Quick add:</span>
        <button
          type="button"
          className="border border-line px-2 py-1 hover:border-navy"
          onClick={() => quick("likert", "The material was clear and easy to follow.")}
        >
          Clear material
        </button>
        <button
          type="button"
          className="border border-line px-2 py-1 hover:border-navy"
          onClick={() => quick("likert", "The pace of the course suits me.")}
        >
          Pace
        </button>
        <button
          type="button"
          className="border border-line px-2 py-1 hover:border-navy"
          onClick={() => quick("nps", "How likely are you to recommend this course to a friend?")}
        >
          Would recommend
        </button>
        <button
          type="button"
          className="border border-line px-2 py-1 hover:border-navy"
          onClick={() => quick("text", "What one thing should we change?")}
        >
          One change
        </button>
        <button
          type="button"
          className="border border-line px-2 py-1 hover:border-navy"
          onClick={() =>
            quick("single", "How do you mostly study for this course?", [
              "On my phone",
              "On a computer",
              "On paper",
              "In a group",
            ])
          }
        >
          How you study
        </button>
      </div>
      <div className="space-y-3">
        {qs.map((q, i) => (
          <QuestionEditor
            key={i}
            index={i}
            q={q}
            onChange={(n) => setQs(qs.map((x, j) => (j === i ? n : x)))}
            onRemove={qs.length > 1 ? () => setQs(qs.filter((_, j) => j !== i)) : undefined}
          />
        ))}
        {qs.length < 40 && (
          <button
            type="button"
            className="btn-secondary"
            onClick={() => setQs([...qs, blankQuestion()])}
          >
            Add another question
          </button>
        )}
      </div>
      {problems.length > 0 && (title || qs.some((q) => q.prompt)) && (
        <ul className="list-disc pl-5 text-xs text-red-700" role="status">
          {problems.slice(0, 4).map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
      <Notice msg={saved} err={act.err} />
      <div className="flex items-center gap-3">
        <button
          className="btn-primary disabled:opacity-50"
          disabled={act.busy || problems.length > 0}
        >
          {act.busy ? "Saving…" : "Save as a draft"}
        </button>
        <span className="text-xs text-ink/60">It stays closed until you open it.</span>
      </div>
    </form>
  );
}

/* ---------- my surveys ---------- */
function MySurveys({
  list,
  open,
  setOpen,
  remove,
}: {
  list: Mine[];
  open: string;
  setOpen: (id: string) => void;
  remove: (id: string) => void;
}) {
  const current = list.find((s) => s.id === open);
  if (!list.length)
    return (
      <EmptyState
        title="No surveys yet"
        hint="Write a survey or start from a template. Surveys you create here are listed on this page."
      />
    );
  return (
    <div className="grid gap-4 lg:grid-cols-[18rem_1fr]">
      <ul className="space-y-1" aria-label="My surveys">
        {list.map((s) => (
          <li
            key={s.id}
            className={`border p-2 ${open === s.id ? "border-navy bg-navy/5" : "border-line bg-white"}`}
          >
            <button
              type="button"
              className="block w-full text-left"
              aria-current={open === s.id}
              onClick={() => setOpen(s.id)}
            >
              <span className="block text-sm font-medium">{s.title}</span>
              <span className="text-xs text-ink/60">{s.kind}</span>
            </button>
            <div className="mt-1 text-xs">
              <TwoStep
                label="Remove from this list"
                sure="Yes, remove"
                onYes={() => remove(s.id)}
              />
            </div>
          </li>
        ))}
      </ul>
      <div>
        {current ? (
          <SurveyWorkbench
            key={current.id}
            id={current.id}
            title={current.title}
            status={current.status}
            onChanged={() => undefined}
          />
        ) : (
          <EmptyState
            title="Choose a survey"
            hint="Pick one on the left to edit it, open it or read its results."
          />
        )}
      </div>
    </div>
  );
}

/* ---------- templates ---------- */
function Templates({ onCloned }: { onCloned: (s: Mine) => void }) {
  const q = useGet<Template[]>(`${B}/templates`);
  const { options } = useTrainerCourseOptions();
  const [courseId, setCourseId] = useState("");
  const [title, setTitle] = useState("");
  const [active, setActive] = useState<string | null>(null);
  const act = useAction(q.reload);
  const clone = useCall<Mine>();
  const [madeMsg, setMadeMsg] = useState("");
  return (
    <Loaded q={q}>
      {(rows) =>
        rows.length === 0 ? (
          <EmptyState
            title="No templates yet"
            hint="On a survey's “Open, close & remind” tab, choose “Save as template”."
          />
        ) : (
          <div className="space-y-2">
            <Notice msg={madeMsg || act.msg} err={clone.err || act.err} />
            <ul className="space-y-2">
              {rows.map((t) => (
                <li key={t.id} className="border border-line bg-white p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-medium">{t.title}</p>
                      <p className="text-xs text-ink/60">
                        {t.kind} · {t.questions} questions · saved {dayOnly(t.createdAt)}{" "}
                        {t.anonymous && <Badge tone="ok">Anonymous</Badge>}
                      </p>
                    </div>
                    <div className="flex gap-3 text-sm">
                      <button
                        type="button"
                        className="text-navy underline"
                        onClick={() => setActive(active === t.id ? null : t.id)}
                      >
                        {active === t.id ? "Close" : "Use this template"}
                      </button>
                      <TwoStep
                        danger
                        label="Delete"
                        sure="Yes, delete"
                        onYes={() =>
                          void act.run(
                            `${B}/templates/${t.id}`,
                            "DELETE",
                            undefined,
                            "Template deleted.",
                          )
                        }
                      />
                    </div>
                  </div>
                  {active === t.id && (
                    <form
                      className="mt-3 grid gap-3 border-t border-line pt-3 md:grid-cols-[1fr_14rem_auto] md:items-end"
                      onSubmit={async (e) => {
                        e.preventDefault();
                        const out = await clone.call(`${B}/templates/${t.id}/clone`, "POST", {
                          title: title.trim() || undefined,
                          courseId: courseId || null,
                          targetType: courseId ? "course" : null,
                          targetId: courseId || null,
                        });
                        if (out?.id) {
                          setActive(null);
                          setTitle("");
                          setMadeMsg("A new draft was made from the template.");
                          onCloned({
                            id: out.id,
                            title: out.title,
                            status: out.status ?? "draft",
                            kind: out.kind ?? t.kind,
                          });
                        }
                      }}
                    >
                      <Field
                        label="Title for the new survey"
                        value={title}
                        onChange={setTitle}
                        max={200}
                        placeholder={t.title}
                      />
                      <CourseSelect
                        options={options}
                        value={courseId}
                        onChange={setCourseId}
                        label="Course (optional)"
                      />
                      <button className="btn-primary disabled:opacity-50" disabled={clone.busy}>
                        Make a draft
                      </button>
                    </form>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )
      }
    </Loaded>
  );
}

/* ---------- what learners said about a course ---------- */
type CourseSummary = {
  trainer?: string;
  responses: number;
  note?: string | null;
  questions: SurveyResultsData["questions"];
  visibility?: string;
};
function CourseFeedback() {
  const { options } = useTrainerCourseOptions();
  const [courseId, setCourseId] = useState("");
  const [lessonId, setLessonId] = useState("");
  const outline = useGet<CourseOutline>(courseId ? `/content/course/${courseId}/outline` : null, [
    courseId,
  ]);
  const trainer = useGet<CourseSummary>(
    courseId ? `${B}/courses/${courseId}/trainer-feedback` : null,
    [courseId],
  );
  const access = useGet<{ mayReadComments: boolean; reason: string | null }>(
    courseId ? `${B}/courses/${courseId}/comment-access` : null,
    [courseId],
  );
  const lesson = useGet<CourseSummary>(lessonId ? `${B}/lessons/${lessonId}/feedback` : null, [
    lessonId,
  ]);
  const lessons = (outline.data?.modules ?? []).flatMap((m) =>
    m.lessons.map((l) => ({ id: l.id, label: `${m.title} · ${l.title}` })),
  );
  return (
    <div className="space-y-4">
      <div className="grid max-w-3xl gap-3 sm:grid-cols-2">
        <CourseSelect
          options={options}
          value={courseId}
          onChange={(v) => {
            setCourseId(v);
            setLessonId("");
          }}
        />
        <Pick
          label="Lesson"
          value={lessonId}
          onChange={setLessonId}
          options={lessons}
          none="Choose a lesson…"
        />
      </div>
      {!courseId ? (
        <EmptyState title="Choose a course" />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card title="Feedback about you as the trainer">
            <Loaded q={trainer}>
              {(t) => (
                <div className="space-y-2 text-sm">
                  <FigureRow>
                    <Figure label="Responses" value={t.responses} />
                  </FigureRow>
                  {t.note && <p className="text-ink/70">{t.note}</p>}
                  {(t.questions ?? []).map((x) => (
                    <div key={x.questionId} className="border-t border-line pt-2">
                      <p className="font-medium">{x.prompt}</p>
                      {x.suppressed ? (
                        <p className="text-xs text-ink/60">Hidden until more learners answer.</p>
                      ) : (
                        <p className="text-ink/80">
                          {typeof x.average === "number"
                            ? `Average ${x.average} of 5 (${x.favourablePct ?? 0}% favourable)`
                            : typeof x.score === "number"
                              ? `Net promoter score ${x.score}`
                              : x.comments?.length
                                ? `${x.comments.length} comments`
                                : `${x.n} answers`}
                        </p>
                      )}
                      {(x.comments ?? []).slice(0, 5).map((c, i) => (
                        <p
                          key={i}
                          className="mt-1 border-l-2 border-navy/40 bg-cream/60 px-2 py-1 text-xs"
                        >
                          {c}
                        </p>
                      ))}
                    </div>
                  ))}
                </div>
              )}
            </Loaded>
            <Loaded q={access}>
              {(a) => (
                <p className="mt-2 text-xs text-ink/60">
                  {a.mayReadComments
                    ? "You may read written comments on this course."
                    : (a.reason ?? "Written comments are not available to you yet.")}
                </p>
              )}
            </Loaded>
          </Card>
          <Card title="Feedback about the chosen lesson">
            {!lessonId ? (
              <p className="text-sm text-ink/70">Choose a lesson to see what learners said.</p>
            ) : (
              <Loaded q={lesson}>
                {(t) => (
                  <div className="space-y-2 text-sm">
                    <FigureRow>
                      <Figure label="Responses" value={t.responses} />
                    </FigureRow>
                    {t.note && <p className="text-ink/70">{t.note}</p>}
                    {(t.questions ?? []).map((x) => (
                      <div key={x.questionId} className="border-t border-line pt-2">
                        <p className="font-medium">{x.prompt}</p>
                        {x.suppressed ? (
                          <p className="text-xs text-ink/60">Hidden until more learners answer.</p>
                        ) : (
                          <p className="text-ink/80">
                            {typeof x.average === "number"
                              ? `Average ${x.average} of 5`
                              : x.comments?.length
                                ? `${x.comments.length} comments`
                                : `${x.n} answers`}
                          </p>
                        )}
                        {(x.comments ?? []).slice(0, 5).map((c, i) => (
                          <p
                            key={i}
                            className="mt-1 border-l-2 border-navy/40 bg-cream/60 px-2 py-1 text-xs"
                          >
                            {c}
                          </p>
                        ))}
                      </div>
                    ))}
                  </div>
                )}
              </Loaded>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}

export default function TrainerSurveyStudio() {
  const userName = useCurrentUserName();
  const [tab, setTab] = useState("mine");
  const [list, setList] = useLocalList<Mine>("a56-my-surveys");
  const [open, setOpen] = useState("");
  const add = (s: Mine) => {
    setList([s, ...list.filter((x) => x.id !== s.id)]);
    setOpen(s.id);
    setTab("mine");
  };
  const [manual, setManual] = useState("");
  return (
    <PortalShell role="Trainer portal" links={links} userName={userName}>
      <h1 className="font-display text-2xl">Survey studio</h1>
      <p className="mt-1 max-w-2xl text-sm text-ink/70">
        Ask your learners what is working. Write a survey, open it for a set time, remind people who
        have not answered, and read the results without ever seeing who said what.
      </p>
      <div className="mt-4">
        <PortalSection title="Surveys">
          <Tabs tabs={TABS} value={tab} onChange={setTab} label="Survey studio sections" />
          <div className="mt-4">
            <TabPanel id={tab}>
              {tab === "mine" && (
                <>
                  <MySurveys
                    list={list}
                    open={open}
                    setOpen={setOpen}
                    remove={(id) => {
                      setList(list.filter((s) => s.id !== id));
                      if (open === id) setOpen("");
                    }}
                  />
                  <Card title="Add a survey you were given">
                    <form
                      className="flex flex-wrap items-end gap-3"
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (manual.trim()) {
                          add({
                            id: manual.trim(),
                            title: `Survey ${manual.trim().slice(0, 8)}`,
                            status: "draft",
                            kind: "shared",
                          });
                          setManual("");
                        }
                      }}
                    >
                      <div className="min-w-[16rem] flex-1">
                        <Field
                          label="Survey code"
                          value={manual}
                          onChange={setManual}
                          hint="Paste the code from the quality office to manage a survey they started for you."
                        />
                      </div>
                      <button className="btn-secondary">Add</button>
                    </form>
                  </Card>
                </>
              )}
              {tab === "new" && <NewSurvey onCreated={add} />}
              {tab === "templates" && <Templates onCloned={add} />}
              {tab === "course" && <CourseFeedback />}
            </TabPanel>
          </div>
        </PortalSection>
      </div>
      <RelatedTools area="trainerFeedback" />
    </PortalShell>
  );
}
