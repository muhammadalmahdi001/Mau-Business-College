import { useState } from "react";
import { api } from "../../api/client";
import { useAction, useAsync } from "../../lib/hooks";
import { fmtNum, titleCase } from "../../lib/format";
import { LANGUAGES, LEVELS } from "../../lib/labels";
import { useSession } from "../../state/session";
import { useToast } from "../../state/toast";
import {
  Alert,
  AsyncView,
  Badge,
  Button,
  Card,
  Check,
  CopyButton,
  Details,
  Empty,
  KV,
  Segmented,
  Select,
  Stat,
  Table,
  TagInput,
  TextArea,
  TextInput,
} from "../../ui/kit";
import { Prose } from "../../ui/Prose";
import { ResultView } from "../../ui/ResultView";

const lang = LANGUAGES.map(([v, l]) => ({ value: v, label: l }));
const lvl = LEVELS.map(([v, l]) => ({ value: v, label: l }));
const NEEDS = [
  { value: "dyslexia", label: "Dyslexia-friendly text" },
  { value: "low_vision", label: "Low vision" },
  { value: "screen_reader", label: "Screen reader" },
  { value: "adhd", label: "Short, focused chunks" },
  { value: "plain_language", label: "Plain language" },
];

export function StudyTools() {
  const [part, setPart] = useState("explain");
  return (
    <div className="col gap-lg">
      <Segmented
        value={part}
        onChange={setPart}
        options={[
          { value: "explain", label: "Explain" },
          { value: "steps", label: "Solve step by step" },
          { value: "simplify", label: "Simplify text" },
          { value: "terms", label: "Key terms" },
          { value: "ask", label: "Ask the college" },
          { value: "lang", label: "Language" },
          { value: "access", label: "Accessibility" },
        ]}
      />
      {part === "explain" && <Explain />}
      {part === "steps" && <Steps />}
      {part === "simplify" && <Simplify />}
      {part === "terms" && <Terms />}
      {part === "ask" && <AskCollege />}
      {part === "lang" && <LanguageTools />}
      {part === "access" && <Accessibility />}
    </div>
  );
}

function useCourses() {
  return useAsync(() => api.get<any[]>("/edu/courses"), []);
}

function Explain() {
  const courses = useCourses();
  const [topic, setTopic] = useState("");
  const [course, setCourse] = useState("");
  const [style, setStyle] = useState("");
  const [level, setLevel] = useState("");
  const [l, setL] = useState("");
  const [res, setRes] = useState<any>(null);
  const toast = useToast();
  const prefs = useAction(
    async () => {
      await api.put("/edu/me/preferences", {
        style: style || undefined,
        level: level || undefined,
        language: l || undefined,
      });
      toast.ok("Saved as your usual way of learning");
    },
    { onError: toast.fail },
  );
  const run = useAction(
    async () =>
      setRes(
        await api.post("/edu/explain", {
          topic,
          course_id: course || undefined,
          style: style || undefined,
          level: level || undefined,
          language: l || undefined,
        }),
      ),
    { onError: toast.fail },
  );
  return (
    <div className="split">
      <Card title="Explain a topic" sub="Explained at your level, in your style, with an example you can relate to.">
        <div className="col gap">
          <TextInput
            label="Topic"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            placeholder="Opportunity cost"
          />
          <Select
            label="From a course"
            placeholder="Not tied to a course"
            value={course}
            onChange={setCourse}
            options={(courses.data || []).map((c) => ({ value: c.id, label: c.title }))}
          />
          <Select
            label="Style"
            placeholder="My usual style"
            value={style}
            onChange={setStyle}
            options={[
              { value: "example_first", label: "Start with an example" },
              { value: "analogy", label: "Use an analogy" },
              { value: "step_by_step", label: "Step by step" },
              { value: "big_picture", label: "Big picture first" },
              { value: "visual", label: "Describe it visually" },
            ]}
          />
          <div className="grid g2">
            <Select label="Level" placeholder="Automatic" value={level} onChange={setLevel} options={lvl} />
            <Select label="Language" placeholder="English" value={l} onChange={setL} options={lang} />
          </div>
          <div className="row gap-sm">
            <Button variant="primary" loading={run.busy} disabled={topic.trim().length < 2} onClick={() => run.run()}>
              Explain
            </Button>
            <Button variant="ghost" loading={prefs.busy} onClick={() => prefs.run()}>
              Remember my choices
            </Button>
          </div>
        </div>
      </Card>
      <Card title="Explanation">
        {!res ? (
          <Empty title="Nothing yet">Type a topic and press Explain.</Empty>
        ) : (
          <div className="col gap">
            <Prose text={res.explanation} />
            {res.analogy && (
              <Alert kind="info" title="Think of it like this">
                <Prose text={res.analogy} />
              </Alert>
            )}
            {!!res.key_terms?.length && (
              <div className="row wrap gap-sm">
                {res.key_terms.map((t: string) => (
                  <Badge key={t}>{t}</Badge>
                ))}
              </div>
            )}
            {!!res.check_questions?.length && (
              <Details summary="Test yourself">
                <ol>
                  {res.check_questions.map((q: any, i: number) => (
                    <li key={i}>{q.question || q}</li>
                  ))}
                </ol>
              </Details>
            )}
            {!!res.common_mistakes?.length && (
              <Details summary="Mistakes to avoid">
                <ul>
                  {res.common_mistakes.map((m: any, i: number) => (
                    <li key={i}>{typeof m === "string" ? m : m.description}</li>
                  ))}
                </ul>
              </Details>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}

function Steps() {
  const courses = useCourses();
  const [problem, setProblem] = useState("");
  const [course, setCourse] = useState("");
  const [level, setLevel] = useState("");
  const [res, setRes] = useState<any>(null);
  const toast = useToast();
  const run = useAction(
    async () =>
      setRes(
        await api.post("/edu/explain/steps", { problem, course_id: course || undefined, level: level || undefined }),
      ),
    { onError: toast.fail },
  );
  return (
    <div className="col gap-lg">
      <Card
        title="Work through a problem"
        sub="Type any exercise. Calculations are double-checked by the platform's own calculator."
      >
        <div className="col gap">
          <TextArea
            label="The problem"
            tall
            value={problem}
            onChange={(e) => setProblem(e.target.value)}
            placeholder="Fixed costs are KES 120,000, price per unit is KES 50 and variable cost per unit is KES 30. What is the break-even quantity?"
          />
          <div className="grid g2">
            <Select
              label="Course"
              placeholder="Not tied to a course"
              value={course}
              onChange={setCourse}
              options={(courses.data || []).map((c) => ({ value: c.id, label: c.title }))}
            />
            <Select label="Level" placeholder="Automatic" value={level} onChange={setLevel} options={lvl} />
          </div>
          <div>
            <Button variant="primary" loading={run.busy} disabled={problem.trim().length < 5} onClick={() => run.run()}>
              Show the steps
            </Button>
          </div>
        </div>
      </Card>
      {res && (
        <Card
          title={res.title}
          actions={
            res.verification?.status === "verified" ? (
              <Badge kind="ok" dot>
                Answer verified
              </Badge>
            ) : res.verification?.status === "mismatch_replaced_with_platform_value" ? (
              <Badge kind="warn">Corrected by the calculator</Badge>
            ) : undefined
          }
        >
          {!!res.prerequisites?.length && (
            <div className="mb">
              <div className="field-label">You need to know</div>
              <div className="row wrap gap-sm mt-sm">
                {res.prerequisites.map((p: string) => (
                  <Badge key={p}>{p}</Badge>
                ))}
              </div>
            </div>
          )}
          <div className="col gap">
            {(res.steps || []).map((s: any) => (
              <div key={s.n} className="row" style={{ alignItems: "flex-start" }}>
                <span className="step-no">{s.n}</span>
                <div>
                  <b>{s.title || s.action}</b>
                  <div>
                    <Prose text={s.explanation || s.detail || s.work || ""} />
                  </div>
                </div>
              </div>
            ))}
          </div>
          <Alert kind="ok" title="Answer">
            <Prose text={res.final_answer || ""} />
          </Alert>
          {!!res.pitfalls?.length && (
            <Details summary="Common slips">
              <ul>
                {res.pitfalls.map((p: string, i: number) => (
                  <li key={i}>{p}</li>
                ))}
              </ul>
            </Details>
          )}
        </Card>
      )}
    </div>
  );
}

function Simplify() {
  const [text, setText] = useState("");
  const [grade, setGrade] = useState(8);
  const [res, setRes] = useState<any>(null);
  const toast = useToast();
  const run = useAction(async () => setRes(await api.post("/edu/simplify", { text, target_grade: grade })), {
    onError: toast.fail,
  });
  return (
    <div className="col gap-lg">
      <Card
        title="Make difficult text easier"
        sub="Paste a passage. The meaning stays; the words and sentences get simpler."
      >
        <div className="col gap">
          <TextArea
            tall
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Paste at least a couple of sentences"
          />
          <div>
            <div className="field-label">Aim for school grade {grade}</div>
            <input
              type="range"
              min={3}
              max={14}
              value={grade}
              onChange={(e) => setGrade(Number(e.target.value))}
              style={{ width: "100%" }}
            />
          </div>
          <div>
            <Button variant="primary" loading={run.busy} disabled={text.trim().length < 20} onClick={() => run.run()}>
              Simplify
            </Button>
          </div>
        </div>
      </Card>
      {res && (
        <>
          <div className="grid g4">
            <Stat label="Grade before" value={fmtNum(res.original_readability?.fk_grade, 1)} />
            <Stat label="Grade now" value={fmtNum(res.readability?.fk_grade, 1)} kind="ok" />
            <Stat label="Reduced by" value={fmtNum(res.grade_reduction, 1)} />
          </div>
          <Card title="Simplified" actions={<CopyButton text={res.simplified} />}>
            <div className="reader">{res.simplified}</div>
          </Card>
        </>
      )}
    </div>
  );
}

function Terms() {
  const courses = useCourses();
  const gl = useAsync(() => api.get<any[]>("/edu/glossary"), []);
  const { can } = useSession();
  const [text, setText] = useState("");
  const [list, setList] = useState<string[]>([]);
  const [course, setCourse] = useState("");
  const [save, setSave] = useState(false);
  const [res, setRes] = useState<any>(null);
  const toast = useToast();
  const [term, setTerm] = useState("");
  const [def, setDef] = useState("");
  const run = useAction(
    async () =>
      setRes(
        await api.post("/edu/terms", {
          text: text || undefined,
          terms: list.length ? list : undefined,
          course_id: course || undefined,
          save,
        }),
      ),
    { onError: toast.fail },
  );
  const add = useAction(
    async () => {
      await api.post("/edu/glossary", { term, definition: def, course_id: course || undefined });
      toast.ok("Added to the glossary");
      setTerm("");
      setDef("");
      gl.reload();
    },
    { onError: toast.fail },
  );
  return (
    <div className="grid g2">
      <div className="col gap">
        <Card
          title="Look up key terms"
          sub="Paste text to find its technical terms, or list the terms you want defined."
        >
          <div className="col gap">
            <TextArea value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste a passage" />
            <TagInput label="Or type terms" value={list} onChange={setList} placeholder="Add a term and press Enter" />
            <Select
              label="Course glossary"
              placeholder="General"
              value={course}
              onChange={setCourse}
              options={(courses.data || []).map((c) => ({ value: c.id, label: c.title }))}
            />
            {can("edu.teach") && (
              <Check checked={save} onChange={setSave}>
                Save the definitions to the glossary
              </Check>
            )}
            <div>
              <Button
                variant="primary"
                loading={run.busy}
                disabled={!text.trim() && !list.length}
                onClick={() => run.run()}
              >
                Define
              </Button>
            </div>
          </div>
        </Card>
        {res && (
          <Card title="Definitions">
            {res.terms?.length ? (
              <div className="col gap-sm">
                {res.terms.map((t: any, i: number) => (
                  <div key={i} className="cite-card">
                    <b>{t.term}</b>
                    <div>{t.definition}</div>
                    {t.example && <div className="muted small mt-sm">Example: {t.example}</div>}
                  </div>
                ))}
              </div>
            ) : (
              <div className="muted">{res.note || "No terms found."}</div>
            )}
          </Card>
        )}
      </div>
      <div className="col gap">
        <Card title="College glossary">
          <AsyncView state={gl}>
            {(rows) =>
              rows.length ? (
                <div className="list">
                  {rows.map((g) => (
                    <div key={g.id || g.term} className="list-item">
                      <div>
                        <b>{g.term}</b>
                        <div className="muted small">{g.definition}</div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <Empty title="No glossary entries yet" />
              )
            }
          </AsyncView>
        </Card>
        {can("edu.teach") && (
          <Card title="Add an entry">
            <div className="col gap">
              <TextInput label="Term" value={term} onChange={(e) => setTerm(e.target.value)} />
              <TextArea label="Definition" value={def} onChange={(e) => setDef(e.target.value)} />
              <div>
                <Button
                  loading={add.busy}
                  disabled={term.trim().length < 2 || def.trim().length < 5}
                  onClick={() => add.run()}
                >
                  Add
                </Button>
              </div>
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}

function AskCollege() {
  const courses = useCourses();
  const [q, setQ] = useState("");
  const [course, setCourse] = useState("");
  const [general, setGeneral] = useState(false);
  const [res, setRes] = useState<any>(null);
  const toast = useToast();
  const run = useAction(
    async () =>
      setRes(await api.post("/edu/ask", { question: q, course_id: course || undefined, allow_general: general })),
    { onError: toast.fail },
  );
  return (
    <div className="col gap-lg">
      <Card
        title="Ask about your studies"
        sub="Answers come from your course material and approved college documents. If it is not there, you will be told rather than given a guess."
      >
        <div className="col gap">
          <TextArea
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="When is the assignment due, and how is it marked?"
          />
          <div className="row wrap" style={{ alignItems: "flex-end" }}>
            <Select
              label="Course"
              placeholder="All my courses"
              value={course}
              onChange={setCourse}
              options={(courses.data || []).map((c) => ({ value: c.id, label: c.title }))}
            />
            <Check checked={general} onChange={setGeneral}>
              Allow general knowledge if the college has nothing
            </Check>
            <Button variant="primary" loading={run.busy} disabled={q.trim().length < 5} onClick={() => run.run()}>
              Ask
            </Button>
          </div>
        </div>
      </Card>
      {res && (
        <Card
          title="Answer"
          actions={
            res.confidence &&
            res.confidence !== "n/a" && (
              <Badge kind={res.confidence === "high" ? "ok" : res.confidence === "none" ? "warn" : ""}>
                {titleCase(res.confidence)} confidence
              </Badge>
            )
          }
        >
          <Prose text={res.answer} />
          {!!res.citations?.length && (
            <div className="col gap-sm mt">
              <div className="field-label">Sources</div>
              {res.citations.map((c: any, i: number) => (
                <div key={i} className="cite-card">
                  <b>
                    {c.marker ? `[${c.marker}] ` : ""}
                    {c.title}
                  </b>
                  <div className="muted small">
                    {[c.heading, c.page != null && `page ${c.page}`].filter(Boolean).join(" · ")}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}
    </div>
  );
}

function LanguageTools() {
  const { can } = useSession();
  const courses = useCourses();
  const [text, setText] = useState("");
  const [target, setTarget] = useState("sw");
  const [keep, setKeep] = useState<string[]>([]);
  const [det, setDet] = useState<any>(null);
  const [tr, setTr] = useState<any>(null);
  const [topic, setTopic] = useState("");
  const [langs, setLangs] = useState<string[]>(["en", "sw"]);
  const [ex, setEx] = useState<any>(null);
  const gl = useAsync(() => api.get<any[]>("/edu/language/glossary"), []);
  const [gt, setGt] = useState("");
  const [gtr, setGtr] = useState("");
  const [gl2, setGl2] = useState("sw");
  const toast = useToast();
  const detect = useAction(async () => setDet(await api.post("/edu/language/detect", { text })), {
    onError: toast.fail,
  });
  const translate = useAction(
    async () =>
      setTr(await api.post("/edu/language/translate", { text, target, keep_terms: keep.length ? keep : undefined })),
    { onError: toast.fail },
  );
  const explain = useAction(async () => setEx(await api.post("/edu/language/explain", { topic, languages: langs })), {
    onError: toast.fail,
  });
  const addGl = useAction(
    async () => {
      await api.post("/edu/language/glossary", { term: gt, language: gl2, translation: gtr });
      toast.ok("Added");
      setGt("");
      setGtr("");
      gl.reload();
    },
    { onError: toast.fail },
  );
  return (
    <div className="col gap-lg">
      <Card title="Translate study text" sub="Subject terms from the college glossary are kept consistent.">
        <div className="col gap">
          <TextArea value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste the text" />
          <div className="row wrap" style={{ alignItems: "flex-end" }}>
            <Select label="Into" value={target} onChange={setTarget} options={lang} />
            <TagInput label="Keep these words unchanged" value={keep} onChange={setKeep} />
            <Button onClick={() => detect.run()} loading={detect.busy} disabled={!text.trim()}>
              Detect language
            </Button>
            <Button variant="primary" loading={translate.busy} disabled={!text.trim()} onClick={() => translate.run()}>
              Translate
            </Button>
          </div>
          {det && (
            <Alert kind="info">
              This looks like <b>{det.name}</b> ({Math.round(det.confidence * 100)}% sure).
            </Alert>
          )}
          {tr && (
            <div className="reader">
              <div className="row between">
                <b>{tr.note || "Translation"}</b>
                <CopyButton text={tr.translation} />
              </div>
              <div className="mt-sm" style={{ whiteSpace: "pre-wrap" }}>
                {tr.translation}
              </div>
            </div>
          )}
        </div>
      </Card>
      <Card title="Explain in two languages" sub="Learn a concept in English alongside your own language.">
        <div className="row wrap" style={{ alignItems: "flex-end" }}>
          <TextInput label="Topic" value={topic} onChange={(e) => setTopic(e.target.value)} />
          <Select label="First" value={langs[0]} onChange={(v) => setLangs([v, langs[1]])} options={lang} />
          <Select label="Second" value={langs[1]} onChange={(v) => setLangs([langs[0], v])} options={lang} />
          <Button
            variant="primary"
            loading={explain.busy}
            disabled={topic.trim().length < 2}
            onClick={() => explain.run()}
          >
            Explain
          </Button>
        </div>
        {ex && (
          <div className="grid g2 mt">
            {Object.entries<any>(ex.parts || {}).map(([k, v]) => (
              <div key={k} className="cite-card">
                <b>{LANGUAGES.find(([c]) => c === k)?.[1] || k}</b>
                <div className="mt-sm">
                  <Prose text={typeof v === "string" ? v : v.explanation || JSON.stringify(v)} />
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
      <Card title="Term translations" sub="Agreed translations of subject words">
        <AsyncView state={gl}>
          {(rows) =>
            rows.length ? (
              <Table
                compact
                rows={rows}
                cols={[
                  { key: "t", head: "Term", render: (r: any) => <b>{r.term}</b> },
                  {
                    key: "x",
                    head: "Translations",
                    render: (r: any) =>
                      Object.entries(r.translations || {})
                        .map(([l, t]) => `${LANGUAGES.find(([c]) => c === l)?.[1] || l}: ${t}`)
                        .join(" · "),
                  },
                ]}
              />
            ) : (
              <div className="muted">None yet.</div>
            )
          }
        </AsyncView>
        {can("edu.teach") && (
          <div className="row mt" style={{ alignItems: "flex-end" }}>
            <TextInput label="Term" value={gt} onChange={(e) => setGt(e.target.value)} />
            <Select label="Language" value={gl2} onChange={setGl2} options={lang} />
            <TextInput label="Translation" value={gtr} onChange={(e) => setGtr(e.target.value)} />
            <Button disabled={!gt || !gtr} loading={addGl.busy} onClick={() => addGl.run()}>
              Add
            </Button>
          </div>
        )}
      </Card>
    </div>
  );
}

function Accessibility() {
  const prefs = useAsync(() => api.get<any>("/edu/accessibility/preferences"), []);
  const [needs, setNeeds] = useState<string[] | null>(null);
  const [grade, setGrade] = useState(7);
  const [text, setText] = useState("");
  const [res, setRes] = useState<any>(null);
  const [sp, setSp] = useState<any>(null);
  const toast = useToast();
  const cur = needs ?? prefs.data?.needs ?? [];
  const save = useAction(
    async () => {
      await api.put("/edu/accessibility/preferences", { needs: cur, target_grade: grade });
      toast.ok("Preferences saved");
      prefs.reload();
    },
    { onError: toast.fail },
  );
  const adapt = useAction(
    async () =>
      setRes(
        await api.post("/edu/accessibility/adapt", { text, needs: cur.length ? cur : undefined, target_grade: grade }),
      ),
    { onError: toast.fail },
  );
  const speech = useAction(async () => setSp(await api.post("/edu/accessibility/speech", { text })), {
    onError: toast.fail,
  });
  return (
    <div className="col gap-lg">
      <Card title="What helps you read" sub="Tell Spandrel once and everything it writes for you is adjusted.">
        <div className="col gap">
          <div className="row wrap gap-sm">
            {NEEDS.map((n) => (
              <button
                key={n.value}
                type="button"
                className={`chip ${cur.includes(n.value) ? "on" : ""}`}
                onClick={() =>
                  setNeeds(cur.includes(n.value) ? cur.filter((x: string) => x !== n.value) : [...cur, n.value])
                }
              >
                {n.label}
              </button>
            ))}
          </div>
          <div style={{ maxWidth: 360 }}>
            <div className="field-label">Reading level: grade {grade}</div>
            <input
              type="range"
              min={3}
              max={14}
              value={grade}
              onChange={(e) => setGrade(Number(e.target.value))}
              style={{ width: "100%" }}
            />
          </div>
          {prefs.data?.display_recommendations && Object.keys(prefs.data.display_recommendations).length > 0 && (
            <Details summary="Display settings we recommend">
              <ResultView data={prefs.data.display_recommendations} />
            </Details>
          )}
          <div>
            <Button variant="primary" loading={save.busy} onClick={() => save.run()}>
              Save
            </Button>
          </div>
        </div>
      </Card>
      <Card
        title="Adapt a text"
        sub="Rewrite any passage so it is easier to read, or ready for a screen reader or text-to-speech."
      >
        <div className="col gap">
          <TextArea tall value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste the text" />
          <div className="row gap-sm">
            <Button
              variant="primary"
              loading={adapt.busy}
              disabled={text.trim().length < 10}
              onClick={() => adapt.run()}
            >
              Adapt
            </Button>
            <Button loading={speech.busy} disabled={!text.trim()} onClick={() => speech.run()}>
              Prepare for speech
            </Button>
          </div>
        </div>
        {res && (
          <div className="mt">
            <div className="row between">
              <b>Adapted text</b>
              <CopyButton text={res.text} />
            </div>
            <div className="reader mt-sm">{res.text}</div>
            {!!res.hard_words?.length && (
              <div className="mt-sm muted small">Words that may be hard: {res.hard_words.join(", ")}</div>
            )}
          </div>
        )}
        {sp && (
          <Alert
            kind="info"
            title={`Ready for text-to-speech: ${sp.chunks} parts, ${fmtNum(sp.characters, 0)} characters`}
          >
            {sp.note}
          </Alert>
        )}
      </Card>
    </div>
  );
}
