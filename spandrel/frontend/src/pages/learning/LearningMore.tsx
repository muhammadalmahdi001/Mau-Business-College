import { useState } from "react";
import { api } from "../../api/client";
import { useAction, useAsync } from "../../lib/hooks";
import { fmtDate, fmtNum, fmtRel, saveBlob, saveText, titleCase } from "../../lib/format";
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
  Modal,
  Progress,
  Segmented,
  Select,
  Stat,
  Table,
  TextArea,
  TextInput,
  useConfirm,
} from "../../ui/kit";
import { Prose } from "../../ui/Prose";
import { ResultView } from "../../ui/ResultView";

const STYLES = [
  { value: "apa7", label: "APA 7th edition" },
  { value: "harvard", label: "Harvard" },
  { value: "mla9", label: "MLA 9th edition" },
  { value: "ieee", label: "IEEE" },
  { value: "chicago", label: "Chicago" },
];

/* ───── Study plans ───── */
export function PlanView({ id, onClose }: { id: string; onClose: () => void }) {
  const p = useAsync(() => api.get<any>(`/edu/plans/${id}`), [id]);
  const toast = useToast();
  const mark = useAction(
    async (sid: string, done: boolean) => {
      await api.post(`/edu/plans/${id}/sessions/${sid}`, { done });
      p.reload();
    },
    { onError: toast.fail },
  );
  const replan = useAction(
    async () => {
      await api.post(`/edu/plans/${id}/replan`);
      toast.ok("Plan updated around what you have done");
      p.reload();
    },
    { onError: toast.fail },
  );
  return (
    <Modal
      title={p.data?.course?.title ? `Study plan · ${p.data.course.title}` : "Study plan"}
      sub={
        p.data
          ? `${fmtDate(p.data.start)} to ${fmtDate(p.data.end)}${p.data.exam_date ? ` · exam ${fmtDate(p.data.exam_date)}` : ""}`
          : undefined
      }
      onClose={onClose}
      size="wide"
      footer={
        <Button loading={replan.busy} onClick={() => replan.run()}>
          Re-plan from today
        </Button>
      }
    >
      <AsyncView state={p}>
        {(d) => (
          <div className="col gap-lg">
            <div className="grid g4">
              <Stat label="Study days" value={d.summary?.study_days} />
              <Stat label="Total time" value={`${fmtNum((d.summary?.planned_minutes || 0) / 60, 1)} h`} />
              <Stat label="Topics scheduled" value={d.summary?.concepts_scheduled} />
              <Stat label="Mock tests" value={d.summary?.mock_days} />
            </div>
            {(d.warnings || []).map((w: string, i: number) => (
              <Alert key={i} kind="warn">
                {w}
              </Alert>
            ))}
            {!!d.dropped?.length && (
              <Alert kind="warn" title="Not enough time for everything">
                {d.dropped.map((x: any) => x.concept || x).join(", ")} had to be left out.
              </Alert>
            )}
            <div className="col gap-sm">
              {(d.days || [])
                .filter((x: any) => x.sessions?.length)
                .map((day: any) => (
                  <div key={day.date} className="cite-card">
                    <div className="row between">
                      <b>
                        {titleCase(day.weekday)} {fmtDate(day.date)}
                      </b>
                      <span className="muted small">
                        {day.planned_minutes} of {day.available_minutes} minutes
                      </span>
                    </div>
                    {day.sessions.map((s: any) => (
                      <label key={s.id} className="list-item" style={{ cursor: "pointer" }}>
                        <span style={{ textDecoration: s.done ? "line-through" : "none", opacity: s.done ? 0.6 : 1 }}>
                          <b>{s.concept || titleCase(s.kind || "Study")}</b>{" "}
                          <span className="muted small">
                            · {titleCase(s.kind || s.activity || "study")} · {s.minutes} min
                          </span>
                        </span>
                        <input type="checkbox" checked={!!s.done} onChange={(e) => mark.run(s.id, e.target.checked)} />
                      </label>
                    ))}
                  </div>
                ))}
            </div>
          </div>
        )}
      </AsyncView>
    </Modal>
  );
}
export function Plans() {
  const plans = useAsync(() => api.get<any[]>("/edu/plans"), []);
  const courses = useAsync(() => api.get<any[]>("/edu/courses"), []);
  const [open, setOpen] = useState<string | null>(null);
  const [f, setF] = useState({ course_id: "", exam_date: "", minutes_per_day: 60, end: "" });
  const toast = useToast();
  const create = useAction(
    async () => {
      const r: any = await api.post(`/edu/courses/${f.course_id}/plans`, {
        exam_date: f.exam_date || undefined,
        end: f.end || undefined,
        minutes_per_day: f.minutes_per_day,
      });
      toast.ok("Plan created");
      plans.reload();
      setOpen(r.id);
    },
    { onError: toast.fail },
  );
  const cname = (id: string) => courses.data?.find((c) => c.id === id)?.title || "Course";
  return (
    <div className="split">
      <Card
        title="Plan my revision"
        sub="Builds a day-by-day schedule that puts weak topics first and skips what you have mastered."
      >
        <div className="col gap">
          <Select
            label="Course"
            placeholder="Choose"
            value={f.course_id}
            onChange={(v) => setF({ ...f, course_id: v })}
            options={(courses.data || []).map((c) => ({ value: c.id, label: c.title }))}
          />
          <TextInput
            label="Exam date (optional)"
            type="date"
            value={f.exam_date}
            onChange={(e) => setF({ ...f, exam_date: e.target.value })}
          />
          <div>
            <div className="field-label">{f.minutes_per_day} minutes a day</div>
            <input
              type="range"
              min={15}
              max={240}
              step={15}
              value={f.minutes_per_day}
              onChange={(e) => setF({ ...f, minutes_per_day: Number(e.target.value) })}
              style={{ width: "100%" }}
            />
          </div>
          <Button variant="primary" loading={create.busy} disabled={!f.course_id} onClick={() => create.run()}>
            Create plan
          </Button>
        </div>
      </Card>
      <Card title="My plans">
        <AsyncView state={plans}>
          {(rows) =>
            rows.length ? (
              <div className="list">
                {rows.map((p) => (
                  <button key={p.id} className="list-item" onClick={() => setOpen(p.id)}>
                    <div>
                      <b>{cname(p.course_id)}</b>
                      <div className="muted small">
                        {p.title} · {fmtRel(p.updated_at)}
                      </div>
                    </div>
                    <Badge kind={p.status === "active" ? "ok" : ""}>{titleCase(p.status)}</Badge>
                  </button>
                ))}
              </div>
            ) : (
              <Empty title="No plans yet" />
            )
          }
        </AsyncView>
      </Card>
      {open && <PlanView id={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

/* ───── References ───── */
export function References() {
  const [part, setPart] = useState("format");
  return (
    <div className="col gap-lg">
      <Segmented
        value={part}
        onChange={setPart}
        options={[
          { value: "format", label: "Format references" },
          { value: "parse", label: "Fix a messy reference" },
          { value: "check", label: "Check my citations" },
          { value: "library", label: "My library" },
        ]}
      />
      {part === "format" && <FormatRefs />}
      {part === "parse" && <ParseRef />}
      {part === "check" && <CheckRefs />}
      {part === "library" && <Library />}
    </div>
  );
}
const REF_TYPES = [
  { value: "book", label: "Book" },
  { value: "article", label: "Journal article" },
  { value: "chapter", label: "Book chapter" },
  { value: "web", label: "Web page" },
  { value: "report", label: "Report" },
  { value: "thesis", label: "Thesis" },
];
export function RefForm({ value, onChange }: { value: any; onChange: (v: any) => void }) {
  const set = (k: string, v: any) => onChange({ ...value, [k]: v });
  const authors = (value.authors || []).map((a: any) => `${a.family}, ${a.given || ""}`.trim()).join("; ");
  return (
    <div className="col gap">
      <div className="grid g2">
        <Select
          label="Kind of source"
          value={value.type || "book"}
          onChange={(v) => set("type", v)}
          options={REF_TYPES}
        />
        <TextInput label="Year" value={value.year || ""} onChange={(e) => set("year", e.target.value)} />
      </div>
      <TextInput
        label="Authors"
        hint="Surname, Initials; next author"
        value={authors}
        onChange={(e) =>
          set(
            "authors",
            e.target.value
              .split(";")
              .map((s) => s.trim())
              .filter(Boolean)
              .map((s) => {
                const [family, given] = s.split(",");
                return { family: (family || "").trim(), given: (given || "").trim() };
              }),
          )
        }
      />
      <TextInput label="Title" value={value.title || ""} onChange={(e) => set("title", e.target.value)} />
      {["article", "chapter"].includes(value.type) && (
        <TextInput
          label={value.type === "article" ? "Journal" : "Book title"}
          value={value.container || ""}
          onChange={(e) => set("container", e.target.value)}
        />
      )}
      {value.type === "article" && (
        <div className="grid g3">
          <TextInput label="Volume" value={value.volume || ""} onChange={(e) => set("volume", e.target.value)} />
          <TextInput label="Issue" value={value.issue || ""} onChange={(e) => set("issue", e.target.value)} />
          <TextInput label="Pages" value={value.pages || ""} onChange={(e) => set("pages", e.target.value)} />
        </div>
      )}
      {["book", "report", "chapter"].includes(value.type) && (
        <TextInput label="Publisher" value={value.publisher || ""} onChange={(e) => set("publisher", e.target.value)} />
      )}
      {value.type === "web" && (
        <TextInput label="Web address" value={value.url || ""} onChange={(e) => set("url", e.target.value)} />
      )}
      <TextInput label="DOI (optional)" value={value.doi || ""} onChange={(e) => set("doi", e.target.value)} />
    </div>
  );
}
function FormatRefs() {
  const [style, setStyle] = useState("apa7");
  const [refs, setRefs] = useState<any[]>([{ type: "book" }]);
  const [res, setRes] = useState<any>(null);
  const toast = useToast();
  const run = useAction(
    async () =>
      setRes(await api.post("/edu/references/format", { references: refs.filter((r) => r.title), style, sort: true })),
    { onError: toast.fail },
  );
  const save = useAction(
    async (r: any) => {
      await api.post("/edu/references/library", { reference: r });
      toast.ok("Saved to your library");
    },
    { onError: toast.fail },
  );
  return (
    <div className="split">
      <Card
        title="Sources"
        actions={
          <Button size="xs" onClick={() => setRefs([...refs, { type: "book" }])}>
            Add another
          </Button>
        }
      >
        <div className="col gap-lg">
          {refs.map((r, i) => (
            <div key={i} className="cite-card">
              <div className="row between mb">
                <b>Source {i + 1}</b>
                <div className="row gap-sm">
                  <Button size="xs" variant="ghost" disabled={!r.title} onClick={() => save.run(r)}>
                    Save to library
                  </Button>
                  {refs.length > 1 && (
                    <Button size="xs" variant="ghost" onClick={() => setRefs(refs.filter((_, j) => j !== i))}>
                      Remove
                    </Button>
                  )}
                </div>
              </div>
              <RefForm value={r} onChange={(v) => setRefs(refs.map((x, j) => (j === i ? v : x)))} />
            </div>
          ))}
        </div>
      </Card>
      <Card title="Reference list" actions={res && <CopyButton text={res.text} />}>
        <div className="col gap">
          <Select label="Style" value={style} onChange={setStyle} options={STYLES} />
          <Button variant="primary" loading={run.busy} disabled={!refs.some((r) => r.title)} onClick={() => run.run()}>
            Format
          </Button>
        </div>
        {res && (
          <div className="mt col gap">
            <div className="reader" style={{ whiteSpace: "pre-wrap" }}>
              {res.text}
            </div>
            <div className="muted small">In the text: {res.in_text.join(" · ")}</div>
          </div>
        )}
      </Card>
    </div>
  );
}
function ParseRef() {
  const [text, setText] = useState("");
  const [model, setModel] = useState(false);
  const [res, setRes] = useState<any>(null);
  const [style, setStyle] = useState("apa7");
  const [out, setOut] = useState<any>(null);
  const toast = useToast();
  const run = useAction(
    async () => {
      const r: any = await api.post("/edu/references/parse", { text, use_model: model });
      setRes(r);
      setOut(await api.post("/edu/references/format", { references: [r.reference], style }));
    },
    { onError: toast.fail },
  );
  const doi = useAction(
    async () => {
      const d: any = await api.get("/edu/references/doi", { doi: res.reference.doi });
      toast.ok(
        d.exists
          ? `DOI found: ${d.title}`
          : d.exists === false
            ? "That DOI does not exist"
            : d.note || "Could not check right now",
      );
    },
    { onError: toast.fail },
  );
  return (
    <div className="col gap-lg">
      <Card title="Paste a reference as you found it">
        <div className="col gap">
          <TextArea
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Smith, J. (2020). Business basics. Nairobi: MAU Press."
          />
          <div className="row wrap" style={{ alignItems: "flex-end" }}>
            <Select label="Restyle as" value={style} onChange={setStyle} options={STYLES} />
            <Check checked={model} onChange={setModel}>
              Use an AI model for tricky ones
            </Check>
            <Button variant="primary" loading={run.busy} disabled={text.trim().length < 15} onClick={() => run.run()}>
              Tidy up
            </Button>
          </div>
        </div>
      </Card>
      {res && (
        <div className="grid g2">
          <Card
            title="What was understood"
            actions={
              <Badge kind={res.confidence > 0.7 ? "ok" : "warn"}>{Math.round(res.confidence * 100)}% sure</Badge>
            }
          >
            <ResultView data={res.reference} />
            {!!res.missing?.length && (
              <Alert kind="warn" title="Missing">
                {res.missing.join(", ")}
              </Alert>
            )}
            {res.reference?.doi && (
              <div className="mt">
                <Button size="xs" onClick={() => doi.run()}>
                  Check the DOI exists
                </Button>
              </div>
            )}
          </Card>
          {out && (
            <Card title="Formatted" actions={<CopyButton text={out.text} />}>
              <div className="reader">{out.text}</div>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
function CheckRefs() {
  const [text, setText] = useState("");
  const [style, setStyle] = useState("apa7");
  const [res, setRes] = useState<any>(null);
  const lib = useAsync(() => api.get<any>("/edu/references/library"), []);
  const toast = useToast();
  const run = useAction(
    async () =>
      setRes(
        await api.post("/edu/references/check", {
          text,
          style,
          references: (lib.data?.references || lib.data || []).map((r: any) => r.reference || r),
        }),
      ),
    { onError: toast.fail },
  );
  return (
    <div className="col gap-lg">
      <Card
        title="Check my citations against my references"
        sub="Finds citations with no matching reference, references never cited, and style slips. Uses the sources in your library."
      >
        <div className="col gap">
          <TextArea tall value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste your essay" />
          <div className="row" style={{ alignItems: "flex-end" }}>
            <Select label="Style" value={style} onChange={setStyle} options={STYLES} />
            <Button variant="primary" loading={run.busy} disabled={!text.trim()} onClick={() => run.run()}>
              Check
            </Button>
          </div>
        </div>
      </Card>
      {res && <ResultView data={res} title="Result" />}
    </div>
  );
}
function Library() {
  const lib = useAsync(() => api.get<any>("/edu/references/library"), []);
  const toast = useToast();
  const [style, setStyle] = useState("apa7");
  const rows: any[] = Array.isArray(lib.data) ? lib.data : lib.data?.references || [];
  const rm = useAction(
    async (id: string) => {
      await api.del(`/edu/references/library/${id}`);
      lib.reload();
    },
    { onError: toast.fail },
  );
  const exp = useAction(
    async (format: string) => {
      const r = await api.blob("GET", "/edu/references/library/export", undefined, { format, style });
      saveBlob(r.blob, r.filename);
    },
    { onError: toast.fail },
  );
  return (
    <Card
      title="My references"
      sub="Sources you saved while formatting"
      actions={
        <div className="row gap-sm">
          <Select size="sm" value={style} onChange={setStyle} options={STYLES} />
          <Button size="xs" onClick={() => exp.run("text")}>
            Download list
          </Button>
          <Button size="xs" onClick={() => exp.run("bibtex")}>
            BibTeX
          </Button>
        </div>
      }
    >
      {rows.length ? (
        <Table
          compact
          rows={rows}
          rowKey={(r: any) => r.id}
          cols={[
            { key: "k", head: "Key", render: (r: any) => <span className="mono small">{r.cite_key}</span> },
            { key: "t", head: "Title", render: (r: any) => <b>{r.reference?.title}</b> },
            {
              key: "a",
              head: "Authors",
              render: (r: any) => (r.reference?.authors || []).map((a: any) => a.family).join(", "),
            },
            { key: "y", head: "Year", render: (r: any) => r.reference?.year },
            {
              key: "x",
              head: "",
              render: (r: any) => (
                <Button size="xs" variant="ghost" onClick={() => rm.run(r.id)}>
                  Remove
                </Button>
              ),
            },
          ]}
        />
      ) : (
        <Empty title="Nothing saved yet">Save sources from the Format references screen.</Empty>
      )}
    </Card>
  );
}

/* ───── Writing feedback ───── */
export function FeedbackPane() {
  const { can } = useSession();
  const rubrics = useAsync(() => api.get<any[]>("/edu/rubrics"), []);
  const history = useAsync(() => api.get<any[]>("/edu/feedback"), []);
  const [text, setText] = useState("");
  const [rubric, setRubric] = useState("");
  const [task, setTask] = useState("");
  const [res, setRes] = useState<any>(null);
  const [open, setOpen] = useState<any>(null);
  const [rb, setRb] = useState(false);
  const toast = useToast();
  const run = useAction(
    async () => {
      const r = await api.post<any>("/edu/feedback", { text, rubric_id: rubric || undefined, task: task || undefined });
      setRes(r);
      history.reload();
    },
    { onError: toast.fail },
  );
  const release = useAction(
    async (id: string) => {
      await api.post(`/edu/feedback/${id}/release`);
      toast.ok("Released to the learner");
      history.reload();
    },
    { onError: toast.fail },
  );
  return (
    <div className="split">
      <div className="col gap">
        <Card
          title="Get feedback on my writing"
          sub="Honest, specific comments against a marking rubric, with suggestions for each section."
        >
          <div className="col gap">
            <TextInput
              label="The task (optional)"
              value={task}
              onChange={(e) => setTask(e.target.value)}
              placeholder="Discuss the role of SMEs in Kenya's economy"
            />
            <Select
              label="Marking rubric"
              placeholder="General academic writing"
              value={rubric}
              onChange={setRubric}
              options={(rubrics.data || []).map((r) => ({ value: r.id, label: r.title }))}
            />
            <TextArea
              tall
              label="Your text"
              hint="At least 100 characters"
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
            <div>
              <Button
                variant="primary"
                loading={run.busy}
                disabled={text.trim().length < 100}
                onClick={() => run.run()}
              >
                Give me feedback
              </Button>
            </div>
          </div>
        </Card>
        {res && <FeedbackResult f={res} />}
      </div>
      <div className="col gap">
        <Card title="Earlier feedback">
          <AsyncView state={history}>
            {(rows) =>
              rows.length ? (
                <div className="list">
                  {rows.map((f) => (
                    <div key={f.id} className="list-item">
                      <button
                        className="linklike"
                        onClick={async () => setOpen(await api.get(`/edu/feedback/${f.id}`))}
                      >
                        <b>{fmtRel(f.created_at)}</b>
                        <div className="muted small">
                          {f.rubric_title || "General"}
                          {f.user_name ? ` · ${f.user_name}` : ""}
                        </div>
                      </button>
                      {can("edu.teach") && !f.released ? (
                        <Button size="xs" onClick={() => release.run(f.id)}>
                          Release
                        </Button>
                      ) : (
                        <Badge kind={f.released ? "ok" : ""}>{f.released ? "Released" : "Draft"}</Badge>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="muted">None yet.</div>
              )
            }
          </AsyncView>
        </Card>
        {can("edu.teach") && (
          <Card
            title="Rubrics"
            actions={
              <Button size="xs" variant="primary" onClick={() => setRb(true)}>
                New rubric
              </Button>
            }
          >
            <AsyncView state={rubrics}>
              {(rows) =>
                rows.length ? (
                  <div className="list">
                    {rows.map((r) => (
                      <div key={r.id} className="list-item">
                        <b>{r.title}</b>
                        <span className="muted small">{r.criteria?.length ?? r.criteria_count} criteria</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="muted">No rubrics yet.</div>
                )
              }
            </AsyncView>
          </Card>
        )}
      </div>
      {open && (
        <Modal title="Feedback" onClose={() => setOpen(null)} size="wide">
          <FeedbackResult f={open} />
        </Modal>
      )}
      {rb && (
        <RubricForm
          onClose={() => setRb(false)}
          onSaved={() => {
            setRb(false);
            rubrics.reload();
          }}
        />
      )}
    </div>
  );
}
function FeedbackResult({ f }: { f: any }) {
  return (
    <Card
      title="Feedback"
      actions={
        f.overall_score != null || f.score != null ? (
          <Badge kind="ok">{fmtNum(f.overall_score ?? f.score, 0)}%</Badge>
        ) : undefined
      }
    >
      <ResultView data={f} />
    </Card>
  );
}
function RubricForm({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [title, setTitle] = useState("");
  const [crit, setCrit] = useState<any[]>([
    { name: "Argument", weight: 50, levels: ["Weak or missing", "Developing", "Clear and sound", "Compelling"] },
    {
      name: "Evidence",
      weight: 50,
      levels: ["No evidence", "Some evidence", "Well supported", "Rich and well chosen"],
    },
  ]);
  const toast = useToast();
  const total = crit.reduce((n, c) => n + Number(c.weight || 0), 0);
  const save = useAction(
    async () => {
      await api.post("/edu/rubrics", { title, criteria: crit });
      toast.ok("Rubric saved");
      onSaved();
    },
    { onError: toast.fail },
  );
  const set = (i: number, k: string, v: any) => setCrit(crit.map((c, j) => (j === i ? { ...c, [k]: v } : c)));
  return (
    <Modal
      title="New marking rubric"
      onClose={onClose}
      size="wide"
      footer={
        <>
          <span className={`small ${Math.abs(total - 100) > 0.5 ? "text-bad" : "muted"}`}>
            Weights total {total}% (must be 100)
          </span>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            loading={save.busy}
            disabled={title.trim().length < 3 || Math.abs(total - 100) > 0.5}
            onClick={() => save.run()}
          >
            Save rubric
          </Button>
        </>
      }
    >
      <div className="col gap">
        <TextInput label="Title" value={title} onChange={(e) => setTitle(e.target.value)} />
        {crit.map((c, i) => (
          <div key={i} className="cite-card">
            <div className="grid g2">
              <TextInput label="Criterion" value={c.name} onChange={(e) => set(i, "name", e.target.value)} />
              <TextInput
                label="Weight (%)"
                type="number"
                value={c.weight}
                onChange={(e) => set(i, "weight", Number(e.target.value))}
              />
            </div>
            <TextArea
              label="What each level looks like, lowest first, one per line"
              value={c.levels.join("\n")}
              onChange={(e) => set(i, "levels", e.target.value.split("\n").filter(Boolean))}
            />
            {crit.length > 1 && (
              <Button size="xs" variant="ghost" onClick={() => setCrit(crit.filter((_, j) => j !== i))}>
                Remove criterion
              </Button>
            )}
          </div>
        ))}
        {crit.length < 12 && (
          <div>
            <Button size="sm" onClick={() => setCrit([...crit, { name: "", weight: 0, levels: ["", ""] }])}>
              Add a criterion
            </Button>
          </div>
        )}
      </div>
    </Modal>
  );
}

/* ───── Teaching materials ───── */
export function Materials({ courseId }: { courseId?: string }) {
  const arts = useAsync(() => api.get<any[]>("/edu/artifacts", { course_id: courseId }), [courseId]);
  const toast = useToast();
  const [open, setOpen] = useState<string | null>(null);
  return (
    <Card
      title="Saved teaching materials"
      sub="Lesson plans, handouts, worksheets, cases and more that were generated or written for your courses"
    >
      <AsyncView state={arts}>
        {(rows) =>
          rows.length ? (
            <Table
              rows={rows}
              rowKey={(r) => r.id}
              onRow={(r) => setOpen(r.id)}
              cols={[
                { key: "t", head: "Title", render: (r: any) => <b>{r.title}</b> },
                { key: "k", head: "Kind", render: (r: any) => titleCase(String(r.kind).replace(/_/g, " ")) },
                { key: "v", head: "Version", num: true, render: (r: any) => `v${r.version}` },
                {
                  key: "p",
                  head: "Shared with learners",
                  render: (r: any) => (
                    <Badge kind={r.published ? "ok" : ""}>{r.published ? "Published" : "Private"}</Badge>
                  ),
                },
                { key: "u", head: "Updated", render: (r: any) => fmtRel(r.updated_at) },
              ]}
            />
          ) : (
            <Empty title="Nothing saved yet">Generate materials from a course's Teaching tab.</Empty>
          )
        }
      </AsyncView>
      {open && (
        <ArtifactDialog
          id={open}
          onClose={() => {
            setOpen(null);
            arts.reload();
          }}
        />
      )}
    </Card>
  );
}
function ArtifactDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const a = useAsync(() => api.get<any>(`/edu/artifacts/${id}`), [id]);
  const vs = useAsync(() => api.get<any[]>(`/edu/artifacts/${id}/versions`), [id]);
  const [edit, setEdit] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const toast = useToast();
  const { can } = useSession();
  const save = useAction(
    async () => {
      let content;
      try {
        content = JSON.parse(edit!);
      } catch {
        throw new Error("The content is not valid JSON.");
      }
      await api.put(`/edu/artifacts/${id}`, { content, title: title || undefined });
      toast.ok("New version saved");
      setEdit(null);
      a.reload();
      vs.reload();
    },
    { onError: toast.fail },
  );
  const pub = useAction(
    async (v: boolean) => {
      await api.post(`/edu/artifacts/${id}/publish`, { published: v });
      toast.ok(v ? "Published to learners" : "Unpublished");
      a.reload();
    },
    { onError: toast.fail },
  );
  const exp = useAction(
    async (format: string) => {
      const r = await api.blob("GET", `/edu/artifacts/${id}/export`, undefined, { format });
      saveBlob(r.blob, r.filename);
    },
    { onError: toast.fail },
  );
  const d = a.data;
  return (
    <Modal
      title={d?.title || "Material"}
      sub={d ? `${titleCase(String(d.kind).replace(/_/g, " "))} · version ${d.version}` : undefined}
      onClose={onClose}
      size="wide"
      footer={
        <div className="row gap-sm wrap">
          <Button onClick={() => exp.run("docx")}>Word</Button>
          <Button onClick={() => exp.run("pdf")}>PDF</Button>
          <Button onClick={() => exp.run("md")}>Markdown</Button>
          {can("edu.teach") && d && (
            <Button variant={d.published ? "ghost" : "primary"} onClick={() => pub.run(!d.published)}>
              {d.published ? "Unpublish" : "Publish to learners"}
            </Button>
          )}
        </div>
      }
    >
      <AsyncView state={a}>
        {(x) =>
          edit === null ? (
            <div className="col gap">
              <div className="row between">
                <span className="muted small">{(vs.data || []).length} version(s)</span>
                <Button
                  size="xs"
                  onClick={() => {
                    setEdit(JSON.stringify(x.content, null, 2));
                    setTitle(x.title);
                  }}
                >
                  Edit
                </Button>
              </div>
              <ResultView data={x.content} />
            </div>
          ) : (
            <div className="col gap">
              <TextInput label="Title" value={title} onChange={(e) => setTitle(e.target.value)} />
              <TextArea mono tall value={edit} onChange={(e) => setEdit(e.target.value)} />
              <div className="row gap-sm">
                <Button variant="primary" loading={save.busy} onClick={() => save.run()}>
                  Save as new version
                </Button>
                <Button variant="ghost" onClick={() => setEdit(null)}>
                  Cancel
                </Button>
              </div>
            </div>
          )
        }
      </AsyncView>
    </Modal>
  );
}
