// A62 AI — checking course material and learners with AI help: coverage, metadata, tags, duplicates, accessibility, quality, progress, evidence, adaptive learning and search gaps.
// Real routes (under /registry-ai46): POST|GET /courses/:id/coverage-analysis, POST|GET /courses/:id/resource-metadata (+/confirm), POST|GET /courses/:id/tag-suggestions,
// POST /courses/:id/duplicate-scan, GET /courses/:id/duplicates, POST /courses/:id/accessibility-review/:id2, GET /courses/:id/accessibility-review,
// POST|GET /courses/:id/quality-checks, GET /courses/:id/progress-facts/:id2, POST /courses/:id/progress-summaries/:id2, POST /courses/:id/analytics-explanations/:id2,
// POST|GET /students/:id/competencies/:id2/evidence-organisation, GET /courses/:id/adaptive-recommendations/uptake, GET /courses/:id/adaptive-questions/class,
// GET /courses/:id/alternative-explanations/styles, GET /courses/:id/search-gaps, POST /searches/:id/opened.
import { useState } from "react";
import { Loaded, useAction, useGet, when } from "../ui51";
import { Check, Field, Meter } from "../ui56";
import { Banner, Segmented, asArr, label as words, num, rec, str, type Rec } from "../ui57";
import { Go, ItemList } from "../ui59";
import { FormCard, Select } from "../ui60";
import { AutoTable } from "../ui61";
import { PersonPicker, useDirectory } from "../ui58";
import { NumBox, ResultView, Section, Stat, Stats, real, useResult } from "../ui62";
import { Generated, LessonTicks, type Scope } from "./parts";

const B = "/registry-ai46";

function Run({
  title,
  note,
  label,
  path,
  method = "POST",
  body,
  done,
}: {
  title: string;
  note: string;
  label: string;
  path: string;
  method?: string;
  body?: unknown;
  done?: (d: unknown) => React.ReactNode;
}) {
  const r = useResult<unknown>();
  return (
    <Section
      title={title}
      note={note}
      action={
        <Go busy={r.busy} onClick={() => void r.run(path, method, body)}>
          {label}
        </Go>
      }
    >
      {r.err && (
        <p role="alert" className="text-sm text-red-700">
          {r.err}
        </p>
      )}
      {r.data !== null && (done ? done(r.data) : <Generated data={r.data} />)}
    </Section>
  );
}

/* ---------- is the material good? ---------- */

export function CoveragePanel({ s }: { s: Scope }) {
  const hist = useGet<unknown>(`${B}/courses/${s.courseId}/coverage-analysis`, [s.courseId]);
  const r = useResult<unknown>();
  const d = rec(r.data);
  const gaps = asArr<unknown>(d.gaps ?? d.uncovered).map((x) =>
    typeof x === "string" ? x : str(rec(x).outcome ?? rec(x).text),
  );
  return (
    <div className="space-y-4">
      <Section
        title="Does the course teach what it promises?"
        note="Compares each learning outcome with the lessons and questions. Gaps are outcomes nothing teaches or tests."
        action={
          <Go
            busy={r.busy}
            onClick={() => void r.run(`${B}/courses/${s.courseId}/coverage-analysis`, "POST")}
          >
            Analyse the course
          </Go>
        }
      >
        {r.err && (
          <p role="alert" className="text-sm text-red-700">
            {r.err}
          </p>
        )}
        {r.data !== null && (
          <>
            <Stats>
              <Stat label="Outcomes" value={num(d.outcomes ?? d.total)} />
              <Stat label="Taught" value={num(d.taught ?? d.covered)} tone="ok" />
              <Stat label="Gaps" value={gaps.length} tone={gaps.length ? "warn" : "ok"} />
            </Stats>
            {gaps.length > 0 && (
              <Banner tone="warn" title="Outcomes with nothing behind them">
                <ul className="list-disc pl-5">
                  {gaps.map((g, i) => (
                    <li key={i}>{g}</li>
                  ))}
                </ul>
              </Banner>
            )}
            <Generated data={r.data} />
          </>
        )}
      </Section>
      <Section title="Earlier analyses">
        <Loaded q={hist}>
          {() => (
            <AutoTable
              caption="Coverage analyses"
              rows={asArr<Rec>(hist.data).map((x) => ({ ...x, when: when(str(x.createdAt)) }))}
              only={["when", "covered", "gaps", "by"]}
              empty="No analysis yet."
            />
          )}
        </Loaded>
      </Section>
    </div>
  );
}

export function MetadataPanel({ s }: { s: Scope }) {
  const [status, setStatus] = useState("proposed");
  const [n, setN] = useState(0);
  const q = useGet<unknown>(`${B}/courses/${s.courseId}/resource-metadata?status=${status}`, [
    s.courseId,
    status,
    n,
  ]);
  const [lesson, setLesson] = useState("");
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [edit, setEdit] = useState<Record<string, string>>({});
  const ex = useResult<unknown>();
  const act = useAction(() => setN((x) => x + 1));
  return (
    <div className="space-y-4">
      <FormCard
        title="Work out a lesson's details"
        note="Suggests subject, level, reading time and keywords from the text. You confirm or correct them."
        submit="Suggest details"
        busy={ex.busy}
        err={ex.err}
        disabled={!lesson && text.trim().length < 30}
        onSubmit={() =>
          void ex.run(`${B}/courses/${s.courseId}/resource-metadata`, "POST", {
            ...(lesson ? { lessonId: lesson } : {}),
            ...(text.trim() ? { text: text.trim() } : {}),
            ...(title.trim() ? { title: title.trim() } : {}),
          })
        }
      >
        <Select
          label="A lesson"
          value={lesson}
          onChange={setLesson}
          options={s.outline.lessons.map((l) => ({ id: l.id, label: l.title }))}
          none="Use pasted text instead"
        />
        {!lesson && (
          <>
            <Field label="Title" value={title} onChange={setTitle} max={200} />
            <Field label="Text" area rows={5} value={text} onChange={setText} max={50000} />
          </>
        )}
        {ex.data !== null && <Generated data={ex.data} />}
      </FormCard>
      <Section
        title="Details waiting for you"
        action={
          <Segmented
            name="Status"
            value={status}
            onChange={setStatus}
            options={[
              { id: "proposed", label: "Proposed" },
              { id: "confirmed", label: "Confirmed" },
            ]}
          />
        }
      >
        <Loaded q={q}>
          {() => (
            <ItemList
              rows={asArr<Rec>(q.data)}
              empty="Nothing here."
              title={(r) => str(r.lessonTitle ?? r.title)}
              status={(r) => str(r.status)}
              meta={(r) =>
                Object.entries(rec(r.metadata ?? r.fields))
                  .slice(0, 6)
                  .map(([k, v]) => ({ k: words(k), v: Array.isArray(v) ? v.join(", ") : str(v) }))
              }
              actions={(r) =>
                str(r.status) === "proposed" ? (
                  <span className="flex flex-wrap items-end gap-2">
                    <Field
                      label="Correct the subject (optional)"
                      value={edit[str(r.lessonId)] ?? ""}
                      onChange={(v) => setEdit({ ...edit, [str(r.lessonId)]: v })}
                      max={120}
                    />
                    <Go
                      busy={act.busy}
                      onClick={() =>
                        void act.run(
                          `${B}/courses/${s.courseId}/resource-metadata/confirm`,
                          "POST",
                          {
                            lessonId: str(r.lessonId),
                            ...(edit[str(r.lessonId)]
                              ? { edits: { subject: edit[str(r.lessonId)] } }
                              : {}),
                          },
                          "Details confirmed.",
                        )
                      }
                    >
                      Confirm
                    </Go>
                  </span>
                ) : null
              }
            />
          )}
        </Loaded>
        {act.msg && (
          <p role="status" className="text-sm text-forest">
            {act.msg}
          </p>
        )}
        {act.err && (
          <p role="alert" className="text-sm text-red-700">
            {act.err}
          </p>
        )}
      </Section>
    </div>
  );
}

export function TagsPanel({ s }: { s: Scope }) {
  const [status, setStatus] = useState("proposed");
  const q = useGet<unknown>(`${B}/courses/${s.courseId}/tag-suggestions?status=${status}`, [
    s.courseId,
    status,
  ]);
  const [lesson, setLesson] = useState("");
  const r = useResult<unknown>();
  return (
    <div className="space-y-4">
      <FormCard
        title="Suggest tags"
        note="Keywords that help learners find a lesson or question."
        submit="Suggest tags"
        busy={r.busy}
        err={r.err}
        onSubmit={() =>
          void r.run(
            `${B}/courses/${s.courseId}/tag-suggestions`,
            "POST",
            lesson ? { lessonId: lesson } : {},
          )
        }
      >
        <Select
          label="For a lesson (leave empty for several)"
          value={lesson}
          onChange={setLesson}
          options={s.outline.lessons.map((l) => ({ id: l.id, label: l.title }))}
          none="Let the system choose"
        />
        {r.data !== null && <Generated data={r.data} />}
      </FormCard>
      <Section
        title="Suggested tags"
        action={
          <Segmented
            name="Status"
            value={status}
            onChange={setStatus}
            options={[
              { id: "proposed", label: "Proposed" },
              { id: "accepted", label: "Accepted" },
              { id: "rejected", label: "Rejected" },
            ]}
          />
        }
      >
        <Loaded q={q}>
          {() => (
            <AutoTable
              caption="Tags"
              rows={asArr<Rec>(q.data).map((x) => ({
                ...x,
                tags: asArr<string>(x.tags).join(", "),
              }))}
              only={["lessonTitle", "tags", "status"]}
              empty="Nothing here."
            />
          )}
        </Loaded>
      </Section>
    </div>
  );
}

export function DuplicatesPanel({ s }: { s: Scope }) {
  const [status, setStatus] = useState("open");
  const q = useGet<unknown>(`${B}/courses/${s.courseId}/duplicates?status=${status}`, [
    s.courseId,
    status,
  ]);
  const [near, setNear] = useState("0.85");
  const [qs, setQs] = useState(true);
  const r = useResult<unknown>();
  const nr = real(near);
  return (
    <div className="space-y-4">
      <FormCard
        title="Look for repeated material"
        note="Finds lessons or questions that say almost the same thing. Higher closeness finds fewer, more certain matches."
        submit="Scan"
        busy={r.busy}
        err={r.err}
        disabled={nr === null || nr < 0.5 || nr > 1}
        onSubmit={() =>
          void r.run(`${B}/courses/${s.courseId}/duplicate-scan`, "POST", {
            near: nr,
            includeQuestions: qs,
          })
        }
      >
        <NumBox
          label="Closeness (0.5 to 1)"
          value={near}
          onChange={setNear}
          min={0.5}
          max={1}
          step={0.05}
        />
        <Check label="Include exam questions" checked={qs} onChange={setQs} />
        {r.data !== null && <ResultView data={r.data} caption="Scan" />}
      </FormCard>
      <Section
        title="Matches"
        action={
          <Segmented
            name="Status"
            value={status}
            onChange={setStatus}
            options={[
              { id: "open", label: "Open" },
              { id: "resolved", label: "Resolved" },
            ]}
          />
        }
      >
        <Loaded q={q}>
          {() => (
            <ItemList
              rows={asArr<Rec>(q.data)}
              empty="No repeated material found."
              title={(x) => `${str(x.aTitle ?? x.a)} and ${str(x.bTitle ?? x.b)}`}
              meta={(x) => [
                {
                  k: "Closeness",
                  v: x.similarity !== undefined ? `${Math.round(num(x.similarity) * 100)}%` : "",
                },
                { k: "Kind", v: words(str(x.kind)) },
              ]}
            />
          )}
        </Loaded>
      </Section>
    </div>
  );
}

export function AccessibilityReviewPanel({ s }: { s: Scope }) {
  const q = useGet<unknown>(`${B}/courses/${s.courseId}/accessibility-review`, [s.courseId]);
  const [lesson, setLesson] = useState("");
  const r = useResult<unknown>();
  return (
    <div className="space-y-4">
      <FormCard
        title="Check a lesson for accessibility"
        note="Looks for images without descriptions, unclear links, wall-of-text paragraphs and missing captions."
        submit="Review the lesson"
        busy={r.busy}
        err={r.err}
        disabled={!lesson}
        onSubmit={() =>
          void r.run(`${B}/courses/${s.courseId}/accessibility-review/${lesson}`, "POST")
        }
      >
        <Select
          label="Lesson"
          value={lesson}
          onChange={setLesson}
          options={s.outline.lessons.map((l) => ({ id: l.id, label: l.title }))}
          none="Choose a lesson"
        />
        {r.data !== null && <Generated data={r.data} />}
      </FormCard>
      <Section title="Open accessibility findings in this course">
        <Loaded q={q}>
          {() => (
            <ItemList
              rows={asArr<Rec>(rec(q.data).findings ?? q.data)}
              empty="No open findings."
              title={(x) => str(x.issue ?? x.message)}
              status={(x) => str(x.severity)}
              tone={(x) => (/high|serious/.test(str(x.severity)) ? "danger" : undefined)}
              meta={(x) => [
                { k: "Lesson", v: str(x.lessonTitle) },
                { k: "Fix", v: str(x.suggestion) },
              ]}
            />
          )}
        </Loaded>
      </Section>
    </div>
  );
}

export function QualityChecksPanel({ s }: { s: Scope }) {
  const [sev, setSev] = useState("");
  const q = useGet<unknown>(`${B}/courses/${s.courseId}/quality-checks?severity=${sev}`, [
    s.courseId,
    sev,
  ]);
  const [ids, setIds] = useState<string[]>([]);
  const [qs, setQs] = useState(false);
  const r = useResult<unknown>();
  return (
    <div className="space-y-4">
      <FormCard
        title="Check quality"
        note="Finds unclear wording, missing examples, and questions with no clear right answer."
        submit="Check them"
        busy={r.busy}
        err={r.err}
        onSubmit={() =>
          void r.run(`${B}/courses/${s.courseId}/quality-checks`, "POST", {
            ...(ids.length ? { lessonIds: ids } : {}),
            questions: qs,
          })
        }
      >
        <LessonTicks outline={s.outline} value={ids} onChange={setIds} />
        <Check label="Also check exam questions" checked={qs} onChange={setQs} />
        {r.data !== null && <ResultView data={r.data} caption="Checks" />}
      </FormCard>
      <Section
        title="Open findings"
        action={
          <Segmented
            name="Seriousness"
            value={sev}
            onChange={setSev}
            options={[
              { id: "", label: "All" },
              { id: "low", label: "Low" },
              { id: "medium", label: "Medium" },
              { id: "high", label: "High" },
            ]}
          />
        }
      >
        <Loaded q={q}>
          {() => (
            <ItemList
              rows={asArr<Rec>(rec(q.data).findings ?? q.data)}
              empty="No open findings."
              title={(x) => str(x.issue ?? x.message)}
              status={(x) => str(x.severity)}
              meta={(x) => [
                { k: "Where", v: str(x.lessonTitle ?? x.questionId) },
                { k: "Suggestion", v: str(x.suggestion) },
              ]}
            />
          )}
        </Loaded>
      </Section>
    </div>
  );
}

/* ---------- learners ---------- */

export function LearnerInsightPanel({ s }: { s: Scope }) {
  const dir = useDirectory();
  const [who, setWho] = useState("");
  const [ai, setAi] = useState(false);
  const facts = useGet<unknown>(who ? `${B}/courses/${s.courseId}/progress-facts/${who}` : null, [
    s.courseId,
    who,
  ]);
  const [comp, setComp] = useState("");
  const hist = useGet<unknown>(
    who && comp.trim()
      ? `${B}/students/${who}/competencies/${comp.trim()}/evidence-organisation`
      : null,
    [who, comp],
  );
  return (
    <div className="space-y-4">
      <PersonPicker
        labelText="Learner"
        value={who}
        onChange={setWho}
        people={dir.people}
        ok={dir.ok}
        roles={["STUDENT"]}
      />
      {!who && <p className="text-sm text-ink/60">Choose a learner to begin.</p>}
      {who && (
        <>
          <Section
            title="The facts about their progress"
            note="Plain numbers from the system. Summaries below are built only from these."
          >
            <Loaded q={facts}>{(d) => <ResultView data={d} caption="Progress" />}</Loaded>
          </Section>
          <Check
            label="Use AI to word the summaries (otherwise a template is used)"
            checked={ai}
            onChange={setAi}
          />
          <Run
            title="Summarise their progress"
            note="A short paragraph a trainer can use in a conversation. Every sentence comes from the facts above."
            label="Write the summary"
            path={`${B}/courses/${s.courseId}/progress-summaries/${who}`}
            body={{ useAi: ai }}
          />
          <Run
            title="Explain their analytics in words"
            note="Turns charts and numbers into a few sentences, with what to try next."
            label="Explain"
            path={`${B}/courses/${s.courseId}/analytics-explanations/${who}`}
            body={{ useAi: ai }}
          />
          <Section
            title="Organise a competency's evidence"
            note="Sorts a learner's evidence by outcome so the assessor can read it in order."
          >
            <Field
              label="Competency code"
              value={comp}
              onChange={setComp}
              max={40}
              hint="From the competency list."
            />
            <Run
              title="Organise it"
              note=""
              label="Organise the evidence"
              path={`${B}/students/${who}/competencies/${comp.trim()}/evidence-organisation`}
              done={(d) => <Generated data={d} />}
            />
            {comp.trim() && (
              <Loaded q={hist}>
                {() => (
                  <ItemList
                    rows={asArr<Rec>(hist.data)}
                    empty="Not organised before."
                    title={(x) => when(str(x.createdAt))}
                    meta={(x) => [{ k: "By", v: str(x.by) }]}
                  />
                )}
              </Loaded>
            )}
          </Section>
        </>
      )}
    </div>
  );
}

export function ClassInsightPanel({ s }: { s: Scope }) {
  const up = useGet<unknown>(`${B}/courses/${s.courseId}/adaptive-recommendations/uptake`, [
    s.courseId,
  ]);
  const cls = useGet<unknown>(`${B}/courses/${s.courseId}/adaptive-questions/class`, [s.courseId]);
  const styles = useGet<unknown>(`${B}/courses/${s.courseId}/alternative-explanations/styles`, [
    s.courseId,
  ]);
  const [days, setDays] = useState("30");
  const gaps = useGet<unknown>(`${B}/courses/${s.courseId}/search-gaps?days=${days}`, [
    s.courseId,
    days,
  ]);
  const u = rec(up.data);
  return (
    <div className="space-y-4">
      <Section title="Do learners take the recommendations?">
        <Loaded q={up}>
          {() => (
            <>
              <Stats>
                <Stat label="Offered" value={num(u.offered)} />
                <Stat label="Accepted" value={num(u.accepted)} tone="ok" />
                <Stat label="Dismissed" value={num(u.dismissed)} />
              </Stats>
              {num(u.offered) > 0 && (
                <Meter label="Share accepted" value={num(u.accepted)} max={num(u.offered)} />
              )}
              <ResultView data={up.data} skip={["offered", "accepted", "dismissed"]} />
            </>
          )}
        </Loaded>
      </Section>
      <Section title="How the class does on adaptive questions">
        <Loaded q={cls}>{(d) => <ResultView data={d} caption="Class" max={6} />}</Loaded>
      </Section>
      <Section
        title="Which ways of explaining help most"
        note="When a learner asks for a different explanation, which style leads to a correct answer next time."
      >
        <Loaded q={styles}>{(d) => <ResultView data={d} caption="Styles" />}</Loaded>
      </Section>
      <Section
        title="What learners searched for and did not find"
        action={
          <Segmented
            name="Period"
            value={days}
            onChange={setDays}
            options={[
              { id: "7", label: "A week" },
              { id: "30", label: "A month" },
              { id: "90", label: "3 months" },
            ]}
          />
        }
      >
        <Loaded q={gaps}>
          {() => (
            <ItemList
              rows={asArr<Rec>(rec(gaps.data).gaps ?? gaps.data)}
              empty="Every search found something."
              title={(x) => str(x.query ?? x.text)}
              meta={(x) => [
                { k: "Times", v: String(num(x.count)) },
                { k: "Last", v: when(str(x.lastAt)) },
              ]}
            />
          )}
        </Loaded>
      </Section>
      <Banner tone="neutral">
        A search gap is a good prompt for a new lesson, a glossary term or a clearer title.
      </Banner>
    </div>
  );
}
