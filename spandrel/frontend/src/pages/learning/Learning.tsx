import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../../api/client";
import { useAction, useAsync, usePersisted, useTitle } from "../../lib/hooks";
import { fmtRel, fmtDate, titleCase } from "../../lib/format";
import { LANGUAGES, LEVELS } from "../../lib/labels";
import { useSession } from "../../state/session";
import { useToast } from "../../state/toast";
import {
  Alert,
  AsyncView,
  Badge,
  Button,
  Card,
  Empty,
  Modal,
  PageHead,
  Progress,
  Select,
  TextArea,
  TextInput,
  Tabs,
  useConfirm,
} from "../../ui/kit";
import { Prose } from "../../ui/Prose";
import { StudyTools } from "./StudyTools";
import { Plans, References, FeedbackPane, Materials } from "./LearningMore";

/* ───── Courses ───── */
function CourseForm({ onClose, onSaved }: { onClose: () => void; onSaved: (c: any) => void }) {
  const [f, setF] = useState<any>({
    code: "",
    title: "",
    subject: "business",
    programme: "",
    description: "",
    level: "",
    language: "en",
  });
  const subjects = useAsync(() => api.get<any[]>("/edu/subjects"), []);
  const toast = useToast();
  const save = useAction(
    async () => {
      const b = { ...f };
      Object.keys(b).forEach((k) => b[k] === "" && delete b[k]);
      const c = await api.post<any>("/edu/courses", b);
      toast.ok("Course created");
      onSaved(c);
    },
    { onError: toast.fail },
  );
  return (
    <Modal
      title="Create a course"
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            loading={save.busy}
            disabled={f.code.trim().length < 2 || f.title.trim().length < 3}
            onClick={() => save.run()}
          >
            Create course
          </Button>
        </>
      }
    >
      <div className="col gap">
        <div className="grid g2">
          <TextInput
            label="Course code"
            value={f.code}
            onChange={(e) => setF({ ...f, code: e.target.value })}
            placeholder="BUS101"
          />
          <Select
            label="Subject area"
            value={f.subject}
            onChange={(v) => setF({ ...f, subject: v })}
            options={(subjects.data || [{ id: "business", label: "Business" }]).map((s) => ({
              value: s.id,
              label: s.label,
            }))}
          />
        </div>
        <TextInput
          label="Title"
          value={f.title}
          onChange={(e) => setF({ ...f, title: e.target.value })}
          placeholder="Principles of Business"
        />
        <TextInput
          label="Programme"
          value={f.programme}
          onChange={(e) => setF({ ...f, programme: e.target.value })}
          placeholder="Diploma in Business Management"
        />
        <TextArea
          label="Description"
          value={f.description}
          onChange={(e) => setF({ ...f, description: e.target.value })}
        />
        <div className="grid g2">
          <Select
            label="Level"
            placeholder="Not specified"
            value={f.level}
            onChange={(v) => setF({ ...f, level: v })}
            options={LEVELS.map(([v, l]) => ({ value: v, label: l }))}
          />
          <Select
            label="Teaching language"
            value={f.language}
            onChange={(v) => setF({ ...f, language: v })}
            options={LANGUAGES.map(([v, l]) => ({ value: v, label: l }))}
          />
        </div>
      </div>
    </Modal>
  );
}
function ImportCurriculum({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [text, setText] = useState("");
  const [replace, setReplace] = useState(false);
  const toast = useToast();
  const go = useAction(
    async () => {
      let curriculum;
      try {
        curriculum = JSON.parse(text);
      } catch {
        throw new Error("That is not valid JSON. Check for a missing comma or bracket.");
      }
      await api.post("/edu/curriculum/import", { curriculum, replace });
      toast.ok("Curriculum imported");
      onDone();
    },
    { onError: (m) => toast.fail(m) },
  );
  return (
    <Modal
      title="Import a curriculum"
      sub="Paste a curriculum in JSON: a course with its units, learning objectives, concepts and competencies."
      onClose={onClose}
      size="wide"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" loading={go.busy} disabled={!text.trim()} onClick={() => go.run()}>
            Import
          </Button>
        </>
      }
    >
      <TextArea
        mono
        tall
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder='{"course": {"code": "BUS101", "title": "…"}, "units": [ … ]}'
      />
      <label className="check mt">
        <input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} /> Replace the course if
        it already exists
      </label>
    </Modal>
  );
}
function Courses() {
  const { can } = useSession();
  const nav = useNavigate();
  const courses = useAsync(() => api.get<any[]>("/edu/courses"), []);
  const [add, setAdd] = useState(false);
  const [imp, setImp] = useState(false);
  return (
    <>
      <Card
        title="Courses"
        sub={can("edu.teach") ? "Courses you teach or are enrolled in" : "The courses you are enrolled in"}
        actions={
          can("edu.teach") && (
            <div className="row gap-sm">
              <Button size="sm" onClick={() => setImp(true)}>
                Import curriculum
              </Button>
              <Button size="sm" variant="primary" onClick={() => setAdd(true)}>
                New course
              </Button>
            </div>
          )
        }
      >
        <AsyncView state={courses}>
          {(rows) =>
            rows.length ? (
              <div className="grid g3">
                {rows.map((c) => (
                  <Link key={c.id} to={`/learning/${c.id}`} className="tile" style={{ flexDirection: "column" }}>
                    <div className="row between">
                      <Badge>{c.code}</Badge>
                      {c.my_role && (
                        <span className="muted small">{c.my_role === "learner" ? "Learner" : "Trainer"}</span>
                      )}
                    </div>
                    <h4>{c.title}</h4>
                    <div className="muted small">{c.programme || titleCase(c.subject)}</div>
                    {c.description && <div className="muted small">{c.description.slice(0, 110)}</div>}
                  </Link>
                ))}
              </div>
            ) : (
              <Empty title="No courses yet">
                {can("edu.teach")
                  ? "Create a course or import a curriculum to begin."
                  : "When a trainer enrols you in a course it appears here."}
              </Empty>
            )
          }
        </AsyncView>
      </Card>
      {add && (
        <CourseForm
          onClose={() => setAdd(false)}
          onSaved={(c) => {
            setAdd(false);
            nav(`/learning/${c.id || c.course?.id}`);
          }}
        />
      )}
      {imp && (
        <ImportCurriculum
          onClose={() => setImp(false)}
          onDone={() => {
            setImp(false);
            courses.reload();
          }}
        />
      )}
    </>
  );
}

/* ───── Tutor ───── */
const MODES = [
  { value: "guided", label: "Guided — hints first, answers last" },
  { value: "socratic", label: "Socratic — questions that lead you there" },
  { value: "direct", label: "Direct — explain it clearly" },
  { value: "practice", label: "Practice — test me" },
];
function Tutor() {
  const sessions = useAsync(() => api.get<any[]>("/edu/tutor/sessions"), []);
  const courses = useAsync(() => api.get<any[]>("/edu/courses"), []);
  const subjects = useAsync(() => api.get<any[]>("/edu/subjects"), []);
  const [sid, setSid] = useState<string | null>(null);
  const [turns, setTurns] = useState<any[]>([]);
  const [sess, setSess] = useState<any>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState({ course_id: "", subject: "", mode: "guided", concept: "" });
  const [ended, setEnded] = useState<any>(null);
  const toast = useToast();
  const end = useRef<HTMLDivElement>(null);
  const confirm = useConfirm();
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [turns]);
  const open = async (id: string) => {
    try {
      const s = await api.get<any>(`/edu/tutor/sessions/${id}`);
      setSid(id);
      setSess(s);
      setTurns(s.turns || []);
      setEnded(null);
    } catch (e: any) {
      toast.fail(e.human || e.message);
    }
  };
  const start = useAction(
    async () => {
      const b: any = { mode: f.mode };
      if (f.course_id) b.course_id = f.course_id;
      if (f.subject) b.subject = f.subject;
      if (f.concept) b.concept = f.concept;
      const s = await api.post<any>("/edu/tutor/sessions", b);
      await sessions.reload();
      setSid(s.id);
      setSess(s);
      setTurns([]);
      setEnded(null);
    },
    { onError: toast.fail },
  );
  const send = async () => {
    const m = text.trim();
    if (!m || !sid || busy) return;
    setText("");
    setBusy(true);
    setTurns((t) => [...t, { role: "learner", content: m }]);
    try {
      const r = await api.post<any>(`/edu/tutor/sessions/${sid}/messages`, { message: m });
      setTurns((t) => [...t, { role: "tutor", content: r.reply, meta: r }]);
    } catch (e: any) {
      setTurns((t) => [...t, { role: "tutor", content: "", error: e.human || e.message }]);
    } finally {
      setBusy(false);
    }
  };
  const finish = useAction(
    async () => {
      if (
        !(await confirm({
          title: "End this session?",
          body: "You will see a short summary. You can still read it later.",
          confirm: "End session",
        }))
      )
        return;
      const r = await api.post<any>(`/edu/tutor/sessions/${sid}/end`);
      setEnded(r.summary);
      sessions.reload();
    },
    { onError: toast.fail },
  );
  const active = sess && sess.status === "active" && !ended;
  return (
    <div className="split">
      <div className="col gap">
        <Card title="Start a session" sub="Your tutor adapts to what you already know.">
          <div className="col gap">
            <Select
              label="Course"
              placeholder="Any topic"
              value={f.course_id}
              onChange={(v) => setF({ ...f, course_id: v })}
              options={(courses.data || []).map((c) => ({ value: c.id, label: `${c.code} · ${c.title}` }))}
            />
            {!f.course_id && (
              <Select
                label="Subject"
                placeholder="Choose"
                value={f.subject}
                onChange={(v) => setF({ ...f, subject: v })}
                options={(subjects.data || []).map((s) => ({ value: s.id, label: s.label }))}
              />
            )}
            <TextInput
              label="Concept (optional)"
              value={f.concept}
              onChange={(e) => setF({ ...f, concept: e.target.value })}
              placeholder="Break-even analysis"
            />
            <Select
              label="How should I help?"
              value={f.mode}
              onChange={(v) => setF({ ...f, mode: v })}
              options={MODES}
            />
            <Button variant="primary" loading={start.busy} onClick={() => start.run()}>
              Begin
            </Button>
          </div>
        </Card>
        <Card title="Earlier sessions">
          <AsyncView state={sessions}>
            {(rows) =>
              rows.length ? (
                <div className="list">
                  {rows.slice(0, 12).map((s) => (
                    <button key={s.id} className={`list-item ${sid === s.id ? "on" : ""}`} onClick={() => open(s.id)}>
                      <div>
                        <b>{titleCase(s.subject)}</b>
                        <div className="muted small">
                          {titleCase(s.mode)} · {fmtRel(s.updated_at)}
                        </div>
                      </div>
                      <Badge kind={s.status === "active" ? "ok" : ""}>{s.status === "active" ? "Open" : "Ended"}</Badge>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="muted">No sessions yet.</div>
              )
            }
          </AsyncView>
        </Card>
      </div>
      <Card
        title={sess ? `${titleCase(sess.subject)} · ${titleCase(sess.mode)}` : "Tutor"}
        actions={
          active && (
            <Button size="xs" variant="ghost" loading={finish.busy} onClick={() => finish.run()}>
              End session
            </Button>
          )
        }
      >
        {!sid ? (
          <Empty title="Start or open a session">
            Ask a question, explain your thinking, or say “test me”. The tutor will not just hand you answers.
          </Empty>
        ) : (
          <>
            {ended && (
              <Alert kind="ok" title="Session finished">
                You were asked {ended.questions_asked} question{ended.questions_asked === 1 ? "" : "s"} and answered{" "}
                {ended.answered_correctly} correctly across {ended.turns} turns.
              </Alert>
            )}
            <div className="msgs" style={{ minHeight: 280, maxHeight: 460 }}>
              {!turns.length && <div className="muted">What would you like to understand?</div>}
              {turns.map((t, i) => (
                <div key={i} className={`msg ${t.role === "learner" ? "user" : "ai"}`}>
                  <div className="bubble">
                    {t.error ? (
                      <Alert kind="bad">{t.error}</Alert>
                    ) : t.role === "learner" ? (
                      t.content
                    ) : (
                      <Prose text={t.content} />
                    )}
                    {t.meta?.check && (
                      <div className="cite-card mt-sm">
                        <b>Quick check</b>
                        <div>{t.meta.check.question || t.meta.check.stem}</div>
                      </div>
                    )}
                    {t.meta?.evaluation && (
                      <div className="mt-sm">
                        <Badge kind={t.meta.evaluation.correct ? "ok" : "warn"}>
                          {t.meta.evaluation.correct ? "That is right" : "Not quite yet"}
                        </Badge>
                      </div>
                    )}
                    {t.meta?.verification && (
                      <div className="mt-sm muted small">
                        {t.meta.verification.status === "verified" ? "Checked with the platform calculator." : ""}
                      </div>
                    )}
                  </div>
                </div>
              ))}
              {busy && <div className="muted">Thinking…</div>}
              <div ref={end} />
            </div>
            {active && (
              <div className="row mt">
                <TextInput
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && send()}
                  placeholder="Type your answer or question"
                  style={{ flex: 1 }}
                />
                <Button variant="primary" loading={busy} disabled={!text.trim()} onClick={send}>
                  Send
                </Button>
              </div>
            )}
          </>
        )}
      </Card>
    </div>
  );
}

export default function Learning() {
  useTitle("Learning");
  const { can } = useSession();
  const [tab, setTab] = usePersisted("edu.tab", "courses");
  const tabs = [
    { id: "courses", label: "Courses" },
    { id: "tutor", label: "Tutor" },
    { id: "study", label: "Study help" },
    { id: "plans", label: "Study plans" },
    { id: "refs", label: "References" },
    { id: "feedback", label: "Writing feedback" },
    { id: "materials", label: "Teaching materials", hidden: !can("edu.teach") },
  ].filter((t) => !t.hidden);
  const cur = tabs.find((t) => t.id === tab) ? tab : "courses";
  return (
    <div className="page">
      <PageHead
        eyebrow="Work"
        title="Learning"
        lead="Courses, a patient tutor, practice that adapts to you, and everything a trainer needs to teach well."
      />
      <Tabs tabs={tabs} value={cur} onChange={setTab} />
      <div className="mt">
        {cur === "courses" && <Courses />}
        {cur === "tutor" && <Tutor />}
        {cur === "study" && <StudyTools />}
        {cur === "plans" && <Plans />}
        {cur === "refs" && <References />}
        {cur === "feedback" && <FeedbackPane />}
        {cur === "materials" && <Materials />}
      </div>
    </div>
  );
}
