// A56 — the learner's feedback centre: surveys waiting for an answer, feedback on a lesson, feedback on a course's trainer,
// and a short report on how the learner's own experience is going.
// Real routes (under /registry-fdb): GET /surveys/mine, GET /surveys/:id/form, POST /surveys/:id/respond,
// GET /lessons/:id/form, POST /lessons/:id/feedback, GET /courses/:id/trainer-form, POST /courses/:id/trainer-feedback, GET /experience-report.
// Course detail (lesson list) comes from GET /courses/:id.
// Replaces generated forms for FDB002 lesson feedback, FDB003 trainer feedback, FDB005 satisfaction surveys and FDB019 the learning-experience report.
import { useMemo, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { Badge, PortalSection } from "../../components/portal/Primitives";
import { EmptyState } from "../../components/portal/StateViews";
import RelatedTools from "../../components/portal/RelatedTools";
import SurveyForm, { type SurveyQuestion } from "../../components/portal/SurveyForm";
import { Loaded, Notice, TabPanel, Tabs, useAction, useGet } from "../../components/portal/ui51";
import {
  BarList,
  Card,
  CourseSelect,
  Figure,
  FigureRow,
  Meter,
  SubHead,
  dayOnly,
  plural,
  useMyCourseOptions,
} from "../../components/portal/ui56";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

const B = "/registry-fdb";

type PendingSurvey = {
  id: string;
  title: string;
  description?: string | null;
  closesAt?: string | null;
  anonymous?: boolean;
  answered?: boolean;
};
type MySurveys = { pending: PendingSurvey[]; answered: number };
type SurveyFormData = {
  id: string;
  title: string;
  description?: string | null;
  anonymous?: boolean;
  closesAt?: string | null;
  questions: SurveyQuestion[];
};
type LessonForm = {
  surveyId: string;
  lesson: { id: string; title: string };
  questions: SurveyQuestion[];
  answered: boolean;
};
type TrainerForm = {
  surveyId: string;
  trainer: { id: string; name: string };
  course: { id: string; title: string };
  questions: SurveyQuestion[];
  anonymous: boolean;
  answered: boolean;
};
type Experience = {
  averageRating: number | null;
  surveysAnswered: number;
  surveysOpen: number;
  ratings: { label: string; value: number }[];
  goals: { total: number; achieved: number };
  selfAssessment: { average: number | null; n: number };
  reflections: number;
  notes: string[];
};
type CourseDetail = {
  id: string;
  title: string;
  modules?: { id: string; title: string; lessons?: { id: string; title: string }[] }[];
};

const TABS = [
  { id: "inbox", label: "Surveys for you" },
  { id: "lessons", label: "Rate a lesson" },
  { id: "trainer", label: "Rate a trainer" },
  { id: "me", label: "My experience" },
];

/* ---------- surveys waiting ---------- */
function SurveyAnswer({
  id,
  onDone,
  onBack,
}: {
  id: string;
  onDone: () => void;
  onBack: () => void;
}) {
  const q = useGet<SurveyFormData>(`${B}/surveys/${id}/form`, [id]);
  const act = useAction(onDone);
  const [sent, setSent] = useState(false);
  return (
    <Loaded q={q}>
      {(f) => (
        <div className="space-y-3">
          <button type="button" className="text-sm text-navy underline" onClick={onBack}>
            ← Back to the list
          </button>
          <div>
            <h3 className="font-display text-lg">{f.title}</h3>
            {f.description && <p className="mt-1 text-sm text-ink/70">{f.description}</p>}
            <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-ink/60">
              {f.anonymous ? (
                <Badge tone="ok">Anonymous</Badge>
              ) : (
                <Badge tone="neutral">Your name is kept with your answers</Badge>
              )}
              {f.closesAt && <span>Closes {dayOnly(f.closesAt)}</span>}
            </p>
          </div>
          {sent ? (
            <Card tone="ok" title="Thank you">
              <p className="text-sm">
                Your answers were sent. Your trainer and the quality office use them to improve the
                course.
              </p>
              <button type="button" className="mt-2 text-sm text-navy underline" onClick={onBack}>
                Back to the list
              </button>
            </Card>
          ) : (
            <SurveyForm
              questions={f.questions}
              busy={act.busy}
              err={act.err}
              intro={
                f.anonymous
                  ? "This survey is anonymous: nobody can see which answers are yours."
                  : undefined
              }
              onSubmit={async (answers) => {
                const ok = await act.run(
                  `${B}/surveys/${id}/respond`,
                  "POST",
                  { answers },
                  "Sent.",
                );
                if (ok) setSent(true);
              }}
            />
          )}
        </div>
      )}
    </Loaded>
  );
}

function Inbox() {
  const q = useGet<MySurveys>(`${B}/surveys/mine`);
  const [open, setOpen] = useState<string | null>(null);
  if (open) return <SurveyAnswer id={open} onBack={() => setOpen(null)} onDone={q.reload} />;
  return (
    <Loaded q={q}>
      {(d) => (
        <div className="space-y-4">
          <FigureRow>
            <Figure
              label="Waiting for you"
              value={d.pending.length}
              tone={d.pending.length ? "warn" : "ok"}
            />
            <Figure label="Already answered" value={d.answered} />
          </FigureRow>
          {d.pending.length === 0 ? (
            <EmptyState
              title="Nothing to answer right now"
              hint="When your college opens a survey for you it appears here, and you get a reminder."
            />
          ) : (
            <ul className="space-y-2">
              {d.pending.map((s) => (
                <li
                  key={s.id}
                  className="flex flex-wrap items-center justify-between gap-3 border border-line bg-white p-3"
                >
                  <div>
                    <p className="font-medium">{s.title}</p>
                    {s.description && <p className="text-sm text-ink/70">{s.description}</p>}
                    <p className="mt-1 flex flex-wrap gap-2 text-xs text-ink/60">
                      {s.anonymous && <Badge tone="ok">Anonymous</Badge>}
                      {s.closesAt && <span>Closes {dayOnly(s.closesAt)}</span>}
                    </p>
                  </div>
                  <button type="button" className="btn-primary" onClick={() => setOpen(s.id)}>
                    Answer
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Loaded>
  );
}

/* ---------- lesson feedback ---------- */
function LessonFeedback({ courseId }: { courseId: string }) {
  const course = useGet<CourseDetail>(`/courses/${courseId}`, [courseId]);
  const [lessonId, setLessonId] = useState("");
  const lessons = useMemo(
    () =>
      (course.data?.modules ?? []).flatMap((m) =>
        (m.lessons ?? []).map((l) => ({ id: l.id, title: l.title, module: m.title })),
      ),
    [course.data],
  );
  return (
    <Loaded q={course}>
      {() =>
        lessons.length === 0 ? (
          <EmptyState
            title="No lessons to rate yet"
            hint="Lessons appear here when your trainer publishes them."
          />
        ) : (
          <div className="grid gap-4 md:grid-cols-[18rem_1fr]">
            <nav
              aria-label="Lessons"
              className="max-h-[32rem] space-y-3 overflow-auto border border-line bg-white p-3"
            >
              {Array.from(new Set(lessons.map((l) => l.module))).map((m) => (
                <div key={m}>
                  <p className="text-xs font-medium uppercase tracking-wide text-ink/55">{m}</p>
                  <ul className="mt-1 space-y-1">
                    {lessons
                      .filter((l) => l.module === m)
                      .map((l) => (
                        <li key={l.id}>
                          <button
                            type="button"
                            onClick={() => setLessonId(l.id)}
                            aria-current={lessonId === l.id}
                            className={`w-full px-2 py-1 text-left text-sm ${lessonId === l.id ? "bg-navy text-white" : "hover:bg-cream"}`}
                          >
                            {l.title}
                          </button>
                        </li>
                      ))}
                  </ul>
                </div>
              ))}
            </nav>
            <div>
              {lessonId ? (
                <LessonSurvey key={lessonId} lessonId={lessonId} />
              ) : (
                <EmptyState
                  title="Choose a lesson"
                  hint="Pick a lesson on the left to tell us how it went."
                />
              )}
            </div>
          </div>
        )
      }
    </Loaded>
  );
}

function LessonSurvey({ lessonId }: { lessonId: string }) {
  const q = useGet<LessonForm>(`${B}/lessons/${lessonId}/form`, [lessonId]);
  const act = useAction(q.reload);
  return (
    <Loaded q={q}>
      {(f) => (
        <div className="space-y-3">
          <h3 className="font-display text-lg">{f.lesson.title}</h3>
          {f.answered ? (
            <Card tone="ok" title="You have already given feedback on this lesson">
              <p className="text-sm">
                Thank you. You can only answer once for each lesson, so your trainer sees honest
                numbers.
              </p>
            </Card>
          ) : (
            <SurveyForm
              questions={f.questions}
              busy={act.busy}
              err={act.err}
              onSubmit={(answers) =>
                act
                  .run(`${B}/lessons/${lessonId}/feedback`, "POST", { answers }, "Thank you.")
                  .then(() => undefined)
              }
            />
          )}
          <Notice msg={act.msg} />
        </div>
      )}
    </Loaded>
  );
}

/* ---------- trainer feedback ---------- */
function TrainerFeedback({ courseId }: { courseId: string }) {
  const q = useGet<TrainerForm>(`${B}/courses/${courseId}/trainer-form`, [courseId]);
  const act = useAction(q.reload);
  return (
    <Loaded q={q}>
      {(f) => (
        <div className="max-w-2xl space-y-3">
          <div>
            <h3 className="font-display text-lg">Feedback for {f.trainer.name}</h3>
            <p className="text-sm text-ink/70">{f.course.title}</p>
            {f.anonymous && (
              <p className="mt-1 text-xs text-ink/60">
                This feedback is anonymous. Your trainer sees only totals, and only once enough
                learners have answered.
              </p>
            )}
          </div>
          {f.answered ? (
            <Card tone="ok" title="You have already answered for this trainer">
              <p className="text-sm">Thank you for your feedback.</p>
            </Card>
          ) : (
            <SurveyForm
              questions={f.questions}
              busy={act.busy}
              err={act.err}
              onSubmit={(answers) =>
                act
                  .run(
                    `${B}/courses/${courseId}/trainer-feedback`,
                    "POST",
                    { answers },
                    "Thank you.",
                  )
                  .then(() => undefined)
              }
            />
          )}
          <Notice msg={act.msg} />
        </div>
      )}
    </Loaded>
  );
}

/* ---------- my experience ---------- */
function MyExperience() {
  const q = useGet<Experience>(`${B}/experience-report`);
  return (
    <Loaded q={q}>
      {(r) => {
        const byLabel = new Map<string, number[]>();
        r.ratings.forEach((x) => byLabel.set(x.label, [...(byLabel.get(x.label) ?? []), x.value]));
        const rows = Array.from(byLabel.entries()).map(([label, vs]) => ({
          label,
          value: Math.round((vs.reduce((a, b) => a + b, 0) / vs.length) * 10) / 10,
        }));
        return (
          <div className="space-y-4">
            <FigureRow>
              <Figure
                label="Average rating you gave"
                value={r.averageRating ?? "—"}
                hint="Out of 5"
              />
              <Figure label="Surveys answered" value={r.surveysAnswered} />
              <Figure
                label="Surveys waiting"
                value={r.surveysOpen}
                tone={r.surveysOpen ? "warn" : "ok"}
              />
              <Figure
                label="Reflections written"
                value={r.reflections}
                tone={r.reflections ? "ok" : "warn"}
              />
            </FigureRow>
            <div className="grid gap-4 md:grid-cols-2">
              <Card title="Your learning goals">
                <p className="text-sm">
                  {r.goals.achieved} of {plural(r.goals.total, "goal")} achieved
                </p>
                <div className="mt-2">
                  <Meter
                    value={r.goals.achieved}
                    max={Math.max(1, r.goals.total)}
                    label="Goals achieved"
                  />
                </div>
              </Card>
              <Card title="How confident you feel">
                {r.selfAssessment.average === null ? (
                  <p className="text-sm text-ink/70">You have not rated your own confidence yet.</p>
                ) : (
                  <>
                    <p className="text-sm">
                      Average {r.selfAssessment.average} out of 5, from{" "}
                      {plural(r.selfAssessment.n, "self-rating")}
                    </p>
                    <div className="mt-2">
                      <Meter
                        value={r.selfAssessment.average}
                        max={5}
                        label="Self-rated confidence"
                        tone={r.selfAssessment.average < 2.5 ? "warn" : "ok"}
                      />
                    </div>
                  </>
                )}
              </Card>
            </div>
            <Card title="What you rated, on average">
              <BarList items={rows} total={5} empty="You have not rated anything yet." />
            </Card>
            {r.notes.length > 0 && (
              <Card title="Things worth a look" tone="warn">
                <ul className="list-disc space-y-1 pl-5 text-sm">
                  {r.notes.map((n) => (
                    <li key={n}>{n}</li>
                  ))}
                </ul>
              </Card>
            )}
          </div>
        );
      }}
    </Loaded>
  );
}

export default function StudentFeedbackCentre() {
  const userName = useCurrentUserName();
  const [tab, setTab] = useState("inbox");
  const [courseId, setCourseId] = useState("");
  const { options } = useMyCourseOptions();
  const needsCourse = tab === "lessons" || tab === "trainer";
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <h1 className="font-display text-2xl">Feedback centre</h1>
      <p className="mt-1 max-w-2xl text-sm text-ink/70">
        Tell your college what is working and what is not. Answer surveys, rate a lesson or your
        trainer, and see how your own learning experience is going.
      </p>
      <div className="mt-4">
        <PortalSection title="Feedback">
          <Tabs tabs={TABS} value={tab} onChange={setTab} label="Feedback sections" />
          <div className="mt-4">
            <TabPanel id={tab}>
              {needsCourse && (
                <div className="max-w-sm">
                  <SubHead title="Which course?" />
                  <CourseSelect options={options} value={courseId} onChange={setCourseId} />
                </div>
              )}
              {tab === "inbox" && <Inbox />}
              {tab === "lessons" &&
                (courseId ? (
                  <LessonFeedback key={courseId} courseId={courseId} />
                ) : (
                  <EmptyState title="Choose a course" />
                ))}
              {tab === "trainer" &&
                (courseId ? (
                  <TrainerFeedback key={courseId} courseId={courseId} />
                ) : (
                  <EmptyState title="Choose a course" />
                ))}
              {tab === "me" && <MyExperience />}
            </TabPanel>
          </div>
        </PortalSection>
      </div>
      <RelatedTools area="studentFeedback" />
    </PortalShell>
  );
}
