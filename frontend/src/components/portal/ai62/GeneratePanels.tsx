// A62 AI — making study material with AI help: flashcards, revision summaries, concept comparisons, worked examples, study notes and lesson drafts.
// Real routes (under /registry-ai46): POST /courses/:id/flashcards, GET /flashcard-runs, POST /courses/:id/revision-summaries, POST|GET /courses/:id/concept-comparisons,
// POST /courses/:id/worked-examples, POST|GET /courses/:id/study-notes, POST /courses/:id/lesson-drafts, POST /lesson-drafts/:id/create-lesson.
import { useState } from "react";
import { Loaded, useGet, when } from "../ui51";
import { Field } from "../ui56";
import { Banner, Segmented, asArr, clip, rec, str, type Rec } from "../ui57";
import { ItemList } from "../ui59";
import { FormCard, Select } from "../ui60";
import { AutoTable } from "../ui61";
import { NumBox, Section, useResult, whole } from "../ui62";
import { Generated, LessonTicks, type Scope } from "./parts";

const B = "/registry-ai46";

export function FlashcardsPanel({ s }: { s: Scope }) {
  const [topic, setTopic] = useState("");
  const [count, setCount] = useState("10");
  const [ids, setIds] = useState<string[]>([]);
  const r = useResult<unknown>();
  const runs = useGet<unknown>(`${B}/flashcard-runs`, [r.at]);
  const n = whole(count);
  return (
    <div className="space-y-4">
      <FormCard
        title="Make flashcards"
        note="Question-and-answer cards from the lessons, for learners to revise with."
        submit="Make the cards"
        busy={r.busy}
        err={r.err}
        disabled={n === null || n < 1 || n > 50}
        onSubmit={() =>
          void r.run(`${B}/courses/${s.courseId}/flashcards`, "POST", {
            count: n,
            ...(topic.trim() ? { topic: topic.trim() } : {}),
            ...(ids.length ? { lessonIds: ids } : {}),
          })
        }
      >
        <div className="flex flex-wrap gap-3">
          <NumBox label="How many cards" value={count} onChange={setCount} min={1} max={50} />
          <Field label="Topic (optional)" value={topic} onChange={setTopic} max={120} />
        </div>
        <LessonTicks outline={s.outline} value={ids} onChange={setIds} />
        {r.data !== null && <Generated data={r.data} />}
      </FormCard>
      <Section title="Recent runs" note="Everything made with this tool, so use can be reviewed.">
        <Loaded q={runs}>
          {() => (
            <AutoTable
              caption="Flashcard runs"
              rows={asArr<Rec>(runs.data).map((x) => ({ ...x, when: when(str(x.createdAt)) }))}
              only={["when", "course", "cards", "by"]}
              empty="Nothing made yet."
            />
          )}
        </Loaded>
      </Section>
    </div>
  );
}

export function SummariesPanel({ s }: { s: Scope }) {
  const [topic, setTopic] = useState("");
  const [bullets, setBullets] = useState("8");
  const [ids, setIds] = useState<string[]>([]);
  const r = useResult<unknown>();
  const n = whole(bullets);
  return (
    <FormCard
      title="Write a revision summary"
      note="Key points a learner should know before an exam."
      submit="Write the summary"
      busy={r.busy}
      err={r.err}
      disabled={n === null || n < 3 || n > 30}
      onSubmit={() =>
        void r.run(`${B}/courses/${s.courseId}/revision-summaries`, "POST", {
          bullets: n,
          ...(topic.trim() ? { topic: topic.trim() } : {}),
          ...(ids.length ? { lessonIds: ids } : {}),
        })
      }
    >
      <div className="flex flex-wrap gap-3">
        <NumBox label="Number of points" value={bullets} onChange={setBullets} min={3} max={30} />
        <Field label="Topic (optional)" value={topic} onChange={setTopic} max={120} />
      </div>
      <LessonTicks outline={s.outline} value={ids} onChange={setIds} />
      {r.data !== null && <Generated data={r.data} text={["summary", "text", "markdown"]} />}
    </FormCard>
  );
}

export function ComparisonsPanel({ s }: { s: Scope }) {
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const [ids, setIds] = useState<string[]>([]);
  const r = useResult<unknown>();
  const pub = useGet<unknown>(`${B}/courses/${s.courseId}/concept-comparisons`, [s.courseId, r.at]);
  return (
    <div className="space-y-4">
      <FormCard
        title="Compare two ideas"
        note="A side-by-side comparison of two concepts learners often confuse."
        submit="Compare them"
        busy={r.busy}
        err={r.err}
        disabled={!a.trim() || !b.trim() || a.trim().toLowerCase() === b.trim().toLowerCase()}
        onSubmit={() =>
          void r.run(`${B}/courses/${s.courseId}/concept-comparisons`, "POST", {
            a: a.trim(),
            b: b.trim(),
            ...(ids.length ? { lessonIds: ids } : {}),
          })
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="First idea" value={a} onChange={setA} max={100} />
          <Field label="Second idea" value={b} onChange={setB} max={100} />
        </div>
        {a && a.trim().toLowerCase() === b.trim().toLowerCase() && (
          <p className="text-xs text-red-700">The two ideas must be different.</p>
        )}
        <LessonTicks outline={s.outline} value={ids} onChange={setIds} />
        {r.data !== null && <Generated data={r.data} text={["comparison", "text"]} />}
      </FormCard>
      <Section title="Published comparisons">
        <Loaded q={pub}>
          {() => (
            <ItemList
              rows={asArr<Rec>(pub.data)}
              empty="No comparison has been published."
              title={(x) => `${str(x.a)} and ${str(x.b)}`}
              body={(x) => <p>{clip(str(x.summary ?? x.text), 300)}</p>}
            />
          )}
        </Loaded>
      </Section>
    </div>
  );
}

export function WorkedExamplesPanel({ s }: { s: Scope }) {
  const [topic, setTopic] = useState("");
  const [level, setLevel] = useState("intermediate");
  const [ids, setIds] = useState<string[]>([]);
  const r = useResult<unknown>();
  return (
    <FormCard
      title="Write a worked example"
      note="A problem with each step explained, at the level you choose."
      submit="Write the example"
      busy={r.busy}
      err={r.err}
      disabled={topic.trim().length < 3}
      onSubmit={() =>
        void r.run(`${B}/courses/${s.courseId}/worked-examples`, "POST", {
          topic: topic.trim(),
          level,
          ...(ids.length ? { lessonIds: ids } : {}),
        })
      }
    >
      <Field label="Topic" value={topic} onChange={setTopic} max={200} />
      <Segmented
        name="Level"
        value={level}
        onChange={setLevel}
        options={[
          { id: "beginner", label: "Beginner" },
          { id: "intermediate", label: "Intermediate" },
          { id: "advanced", label: "Advanced" },
        ]}
      />
      <LessonTicks outline={s.outline} value={ids} onChange={setIds} />
      {r.data !== null && <Generated data={r.data} text={["example", "text", "markdown"]} />}
    </FormCard>
  );
}

export function StudyNotesPanel({ s }: { s: Scope }) {
  const [ids, setIds] = useState<string[]>([]);
  const r = useResult<unknown>();
  const pub = useGet<unknown>(`${B}/courses/${s.courseId}/study-notes`, [s.courseId, r.at]);
  return (
    <div className="space-y-4">
      <FormCard
        title="Write study notes"
        note="Condensed notes from the lessons you choose (1 to 30)."
        submit="Write the notes"
        busy={r.busy}
        err={r.err}
        disabled={!ids.length}
        onSubmit={() =>
          void r.run(`${B}/courses/${s.courseId}/study-notes`, "POST", { lessonIds: ids })
        }
      >
        <LessonTicks outline={s.outline} value={ids} onChange={setIds} max={30} />
        {!ids.length && <p className="text-xs text-ink/60">Choose at least one lesson.</p>}
        {r.data !== null && <Generated data={r.data} text={["notes", "text", "markdown"]} />}
      </FormCard>
      <Section title="Published notes">
        <Loaded q={pub}>
          {() => (
            <ItemList
              rows={asArr<Rec>(pub.data)}
              empty="No notes are published."
              title={(x) => str(x.title ?? x.lessonTitle)}
              body={(x) => <p>{clip(str(x.body ?? x.text), 300)}</p>}
            />
          )}
        </Loaded>
      </Section>
    </div>
  );
}

export function LessonDraftPanel({ s }: { s: Scope }) {
  const [topic, setTopic] = useState("");
  const [mins, setMins] = useState("30");
  const [ids, setIds] = useState<string[]>([]);
  const [mod, setMod] = useState("");
  const r = useResult<unknown>();
  const made = useResult<unknown>();
  const m = whole(mins);
  const draftId = str(rec(r.data).id ?? rec(r.data).draftId);
  return (
    <div className="space-y-4">
      <FormCard
        title="Draft a lesson"
        note="A first draft of a lesson on a topic, sized for the time you give it. You turn it into a real lesson only after reading it."
        submit="Draft the lesson"
        busy={r.busy}
        err={r.err}
        disabled={topic.trim().length < 3 || m === null || m < 5 || m > 240}
        onSubmit={() =>
          void r.run(`${B}/courses/${s.courseId}/lesson-drafts`, "POST", {
            topic: topic.trim(),
            minutes: m,
            ...(ids.length ? { lessonIds: ids } : {}),
          })
        }
      >
        <div className="flex flex-wrap gap-3">
          <Field label="Topic" value={topic} onChange={setTopic} max={200} />
          <NumBox
            label="Lesson length"
            value={mins}
            onChange={setMins}
            min={5}
            max={240}
            suffix="minutes"
          />
        </div>
        <LessonTicks outline={s.outline} value={ids} onChange={setIds} />
        {r.data !== null && (
          <Generated data={r.data} text={["body", "draft", "text", "markdown"]} />
        )}
      </FormCard>
      {draftId && (
        <FormCard
          title="Make it a lesson"
          note="Adds the draft to a module as an unpublished lesson that you can keep editing."
          submit="Create the lesson"
          busy={made.busy}
          err={made.err}
          disabled={!mod}
          onSubmit={() =>
            void made.run(`${B}/lesson-drafts/${draftId}/create-lesson`, "POST", { moduleId: mod })
          }
        >
          <Select
            label="Into module"
            value={mod}
            onChange={setMod}
            options={s.outline.modules.map((x) => ({ id: x.id, label: x.title }))}
            none="Choose a module"
          />
          {made.data !== null && (
            <Banner tone="ok" title="The lesson was created">
              Find it in the authoring studio, still unpublished.
            </Banner>
          )}
        </FormCard>
      )}
    </div>
  );
}
