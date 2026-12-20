import { useState } from "react";
import { api } from "../../api/client";
import { useAction, useAsync } from "../../lib/hooks";
import { fmtNum, fmtPct, titleCase } from "../../lib/format";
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
  NumberInput,
  Segmented,
  Select,
  Stat,
  StatusBadge,
  Table,
  TextArea,
  TextInput,
} from "../../ui/kit";
import { Prose } from "../../ui/Prose";
import { ResultView } from "../../ui/ResultView";

const BLOOM = ["remember", "understand", "apply", "analyze", "evaluate", "create"].map((b) => ({
  value: b,
  label: titleCase(b),
}));

/* One question, answered and marked on the spot. */
function ItemCard({ it, index, courseId, onDone }: { it: any; index: number; courseId: string; onDone?: () => void }) {
  const [choice, setChoice] = useState<number | null>(null);
  const [text, setText] = useState("");
  const [res, setRes] = useState<any>(null);
  const [hints, setHints] = useState(0);
  const [t0] = useState(Date.now());
  const [why, setWhy] = useState<any>(null);
  const toast = useToast();
  const submit = useAction(
    async () => {
      const r = await api.post<any>(`/edu/items/${it.id}/answer`, {
        choice: it.kind === "mcq" ? choice : undefined,
        response: it.kind !== "mcq" ? text : undefined,
        time_s: (Date.now() - t0) / 1000,
        hints_used: hints,
      });
      setRes(r);
      onDone?.();
    },
    { onError: toast.fail },
  );
  const explain = useAction(
    async () =>
      setWhy(
        await api.post("/edu/explain-answer", {
          item_id: it.id,
          choice: it.kind === "mcq" ? choice : undefined,
          response: text || undefined,
        }),
      ),
    { onError: toast.fail },
  );
  const ok = res && res.score >= 0.8;
  return (
    <Card
      title={`Question ${index + 1}`}
      actions={
        <div className="row gap-sm">
          {it.bloom_level && <Badge>{titleCase(it.bloom_level)}</Badge>}
          <Badge kind={it.difficulty > 0.66 ? "bad" : it.difficulty > 0.33 ? "warn" : "ok"}>
            {it.difficulty > 0.66 ? "Hard" : it.difficulty > 0.33 ? "Medium" : "Easy"}
          </Badge>
        </div>
      }
    >
      <div style={{ fontSize: 16, marginBottom: 12 }}>
        <Prose text={it.stem} />
      </div>
      {it.kind === "mcq" ? (
        <div className="mcq">
          {it.options.map((o: string, i: number) => {
            const cls = res
              ? i === res.correct_option
                ? "right"
                : i === res.your_choice
                  ? "wrong"
                  : ""
              : choice === i
                ? "sel"
                : "";
            return (
              <label key={i} className={cls}>
                <input
                  type="radio"
                  name={it.id}
                  disabled={!!res}
                  checked={choice === i}
                  onChange={() => setChoice(i)}
                />
                <span>
                  <b>{String.fromCharCode(65 + i)}.</b> {o}
                </span>
              </label>
            );
          })}
        </div>
      ) : (
        <TextArea
          value={text}
          disabled={!!res}
          onChange={(e) => setText(e.target.value)}
          placeholder={
            it.kind === "calc"
              ? `Show your working and give the final answer${it.unit ? ` in ${it.unit}` : ""}`
              : "Write your answer"
          }
        />
      )}
      {!res && (
        <div className="row mt">
          <Button
            variant="primary"
            loading={submit.busy}
            disabled={it.kind === "mcq" ? choice === null : !text.trim()}
            onClick={() => submit.run()}
          >
            Check my answer
          </Button>
          {it.kind !== "mcq" && hints < 3 && (
            <Button variant="ghost" onClick={() => setHints(hints + 1)}>
              I need a hint
            </Button>
          )}
        </div>
      )}
      {res && (
        <div className="col gap mt">
          <Alert
            kind={ok ? "ok" : res.score > 0 ? "warn" : "bad"}
            title={ok ? "Correct" : res.score > 0 ? `Partly right (${fmtNum(res.score * 100, 0)}%)` : "Not quite"}
          >
            {res.rationale || res.feedback || res.note}
          </Alert>
          {!!res.points && (
            <Table
              compact
              rows={res.points}
              cols={[
                { key: "p", head: "Marking point", render: (r: any) => r.point },
                {
                  key: "e",
                  head: "Earned",
                  render: (r: any) => (
                    <StatusBadge status={r.earned ? "ok" : "failed"} label={r.earned ? "Yes" : "No"} />
                  ),
                },
              ]}
            />
          )}
          {res.mastery?.p_known != null && (
            <div className="muted small">
              Your knowledge of this topic is now estimated at {fmtPct(res.mastery.p_known, 0, true)}.
              {res.next_review_in_days ? ` Review it again in ${res.next_review_in_days} day(s).` : ""}
            </div>
          )}
          <div className="row gap-sm">
            <Button size="sm" loading={explain.busy} onClick={() => explain.run()}>
              Explain this to me
            </Button>
          </div>
          {why && (
            <Alert kind="info">
              <Prose text={why.explanation || why.answer || ""} />
            </Alert>
          )}
        </div>
      )}
    </Card>
  );
}

export function Practice({ id }: { id: string }) {
  const { can } = useSession();
  const toast = useToast();
  const [count, setCount] = useState(5);
  const [concept, setConcept] = useState("");
  const [kinds, setKinds] = useState("");
  const map = useAsync(() => api.get<any>(`/edu/courses/${id}/map`), [id]);
  const [set, setSet] = useState<any>(null);
  const [done, setDone] = useState(0);
  const go = useAction(
    async () => {
      const r: any = await api.get(`/edu/courses/${id}/practice`, {
        count,
        concept: concept || undefined,
        kinds: kinds || undefined,
      });
      setSet(r);
      setDone(0);
    },
    { onError: toast.fail },
  );
  const gen = useAction(
    async () => {
      const r: any = await api.post(`/edu/courses/${id}/items/generate`, {
        kind: "mixed",
        count: 5,
        concept: concept || undefined,
        save: true,
      });
      toast.ok(`${r.saved ?? r.items?.length ?? 0} new questions are ready for review`);
    },
    { onError: toast.fail },
  );
  return (
    <div className="col gap-lg">
      <Card
        title="Practise"
        sub="Questions chosen to sit just beyond what you already know, and never repeated if you got them right this week."
      >
        <div className="row wrap" style={{ alignItems: "flex-end" }}>
          <Select
            label="Topic"
            placeholder="Any topic"
            value={concept}
            onChange={setConcept}
            options={(map.data?.nodes || []).map((n: any) => ({ value: n.id, label: n.name }))}
          />
          <Select
            label="Kind"
            placeholder="Any kind"
            value={kinds}
            onChange={setKinds}
            options={[
              { value: "mcq", label: "Multiple choice" },
              { value: "short", label: "Short answer" },
              { value: "calc", label: "Calculation" },
            ]}
          />
          <NumberInput label="How many" value={count} min={1} max={15} onChange={(v) => setCount(Number(v))} />
          <Button variant="primary" loading={go.busy} onClick={() => go.run()}>
            Give me questions
          </Button>
          {can("edu.teach") && (
            <Button loading={gen.busy} onClick={() => gen.run()}>
              Write new questions with AI
            </Button>
          )}
        </div>
      </Card>
      {set &&
        (set.items?.length ? (
          <>
            {done > 0 && (
              <div className="muted">
                {done} of {set.items.length} answered
              </div>
            )}
            {set.items.map((it: any, i: number) => (
              <ItemCard key={it.id} it={it} index={i} courseId={id} onDone={() => setDone((d) => d + 1)} />
            ))}
          </>
        ) : (
          <Empty title="No questions available yet">
            {set.note || "Your trainer has not approved any questions for this topic."}
          </Empty>
        ))}
    </div>
  );
}

/* ───── Question bank (trainers) ───── */
function AddItem({ id, onClose, onSaved }: { id: string; onClose: () => void; onSaved: () => void }) {
  const map = useAsync(() => api.get<any>(`/edu/courses/${id}/map`), [id]);
  const [kind, setKind] = useState("mcq");
  const [stem, setStem] = useState("");
  const [concept, setConcept] = useState("");
  const [bloom, setBloom] = useState("");
  const [diff, setDiff] = useState(0.5);
  const [approve, setApprove] = useState(true);
  const [opts, setOpts] = useState(["", "", "", ""]);
  const [correct, setCorrect] = useState(0);
  const [rat, setRat] = useState(["", "", "", ""]);
  const [model, setModel] = useState("");
  const [points, setPoints] = useState("");
  const [answer, setAnswer] = useState("");
  const [unit, setUnit] = useState("");
  const toast = useToast();
  const payload = () =>
    kind === "mcq"
      ? {
          options: opts,
          correct,
          rationales: rat.map(
            (r, i) => r || (i === correct ? "This is the correct option." : "This option is incorrect."),
          ),
        }
      : kind === "short"
        ? {
            model_answer: model,
            marking_points: points
              .split("\n")
              .filter(Boolean)
              .map((p) => ({ point: p.trim(), marks: 1 })),
            max_marks: points.split("\n").filter(Boolean).length,
          }
        : { answer: Number(answer), unit, tolerance: 0.005 };
  const save = useAction(
    async () => {
      await api.post(`/edu/courses/${id}/items`, {
        kind,
        stem,
        payload: payload(),
        concept: concept || undefined,
        difficulty: diff,
        bloom_level: bloom || undefined,
        approve,
      });
      toast.ok("Question added");
      onSaved();
    },
    { onError: toast.fail },
  );
  return (
    <Modal
      title="Write a question"
      onClose={onClose}
      size="wide"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" loading={save.busy} disabled={stem.trim().length < 10} onClick={() => save.run()}>
            Add question
          </Button>
        </>
      }
    >
      <div className="col gap">
        <Segmented
          value={kind}
          onChange={setKind}
          options={[
            { value: "mcq", label: "Multiple choice" },
            { value: "short", label: "Short answer" },
            { value: "calc", label: "Calculation" },
          ]}
        />
        <TextArea label="Question" value={stem} onChange={(e) => setStem(e.target.value)} />
        {kind === "mcq" && (
          <div className="col gap-sm">
            {opts.map((o, i) => (
              <div key={i} className="row">
                <input
                  type="radio"
                  name="correct"
                  checked={correct === i}
                  onChange={() => setCorrect(i)}
                  title="Correct answer"
                />
                <TextInput
                  value={o}
                  onChange={(e) => setOpts(opts.map((x, j) => (j === i ? e.target.value : x)))}
                  placeholder={`Option ${String.fromCharCode(65 + i)}`}
                  style={{ flex: 1 }}
                />
                <TextInput
                  value={rat[i]}
                  onChange={(e) => setRat(rat.map((x, j) => (j === i ? e.target.value : x)))}
                  placeholder="Why right or wrong"
                  style={{ flex: 1 }}
                />
              </div>
            ))}
            <div className="muted small">Select the circle beside the correct option.</div>
          </div>
        )}
        {kind === "short" && (
          <>
            <TextArea label="Model answer" value={model} onChange={(e) => setModel(e.target.value)} />
            <TextArea label="Marking points, one per line" value={points} onChange={(e) => setPoints(e.target.value)} />
          </>
        )}
        {kind === "calc" && (
          <div className="grid g2">
            <TextInput label="Correct numeric answer" value={answer} onChange={(e) => setAnswer(e.target.value)} />
            <TextInput
              label="Unit"
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
              placeholder="KES, units, %"
            />
          </div>
        )}
        <div className="grid g3">
          <Select
            label="Topic"
            placeholder="None"
            value={concept}
            onChange={setConcept}
            options={(map.data?.nodes || []).map((n: any) => ({ value: n.id, label: n.name }))}
          />
          <Select label="Thinking level" placeholder="Unspecified" value={bloom} onChange={setBloom} options={BLOOM} />
          <div>
            <div className="field-label">Difficulty {Math.round(diff * 100)}%</div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={diff}
              onChange={(e) => setDiff(Number(e.target.value))}
              style={{ width: "100%" }}
            />
          </div>
        </div>
        <label className="check">
          <input type="checkbox" checked={approve} onChange={(e) => setApprove(e.target.checked)} /> Make it available
          to learners straight away
        </label>
      </div>
    </Modal>
  );
}

export function QuestionBank({ id }: { id: string }) {
  const items = useAsync(() => api.get<any[]>(`/edu/courses/${id}/items`), [id]);
  const analysis = useAsync(() => api.get<any>(`/edu/courses/${id}/items/analysis`), [id]);
  const [add, setAdd] = useState(false);
  const [filter, setFilter] = useState("all");
  const [open, setOpen] = useState<any>(null);
  const [g, setG] = useState({ kind: "mixed", count: 5, difficulty: "medium" });
  const toast = useToast();
  const setStatus = useAction(
    async (iid: string, status: string) => {
      await api.put(`/edu/items/${iid}/status`, { status });
      items.reload();
    },
    { onError: toast.fail },
  );
  const gen = useAction(
    async () => {
      const r: any = await api.post(`/edu/courses/${id}/items/generate`, { ...g, save: true });
      toast.ok(`${r.saved ?? r.items?.length ?? 0} questions generated as drafts. Review and approve them below.`);
      items.reload();
    },
    { onError: toast.fail },
  );
  const rows = (items.data || []).filter((i) => filter === "all" || i.status === filter);
  const flagged = new Map((analysis.data?.items || []).map((x: any) => [x.item_id || x.id, x]));
  return (
    <div className="col gap-lg">
      <Card
        title="Generate questions"
        sub="Written from this course's documents and outcomes. They arrive as drafts for you to review."
      >
        <div className="row wrap" style={{ alignItems: "flex-end" }}>
          <Select
            label="Kind"
            value={g.kind}
            onChange={(v) => setG({ ...g, kind: v })}
            options={[
              { value: "mixed", label: "A mix" },
              { value: "mcq", label: "Multiple choice" },
              { value: "short", label: "Short answer" },
              { value: "calc", label: "Calculation" },
            ]}
          />
          <Select
            label="Difficulty"
            value={g.difficulty}
            onChange={(v) => setG({ ...g, difficulty: v })}
            options={[
              { value: "easy", label: "Easy" },
              { value: "medium", label: "Medium" },
              { value: "hard", label: "Hard" },
            ]}
          />
          <NumberInput
            label="How many"
            value={g.count}
            min={1}
            max={15}
            onChange={(v) => setG({ ...g, count: Number(v) })}
          />
          <Button variant="primary" loading={gen.busy} onClick={() => gen.run()}>
            Generate
          </Button>
        </div>
      </Card>
      <Card
        title="Questions"
        actions={
          <div className="row gap-sm">
            <Segmented
              value={filter}
              onChange={setFilter}
              options={[
                { value: "all", label: "All" },
                { value: "draft", label: "Drafts" },
                { value: "approved", label: "Approved" },
                { value: "retired", label: "Retired" },
              ]}
            />
            <Button size="sm" variant="primary" onClick={() => setAdd(true)}>
              Write a question
            </Button>
          </div>
        }
      >
        <AsyncView state={items}>
          {() => (
            <Table
              rows={rows}
              rowKey={(r) => r.id}
              onRow={setOpen}
              empty="No questions here yet."
              cols={[
                {
                  key: "s",
                  head: "Question",
                  render: (r) => (
                    <>
                      {r.stem.slice(0, 120)}
                      {flagged.has(r.id) && (
                        <div>
                          <Badge kind="warn">Flagged by item analysis</Badge>
                        </div>
                      )}
                    </>
                  ),
                },
                {
                  key: "k",
                  head: "Kind",
                  render: (r) =>
                    (({ mcq: "Multiple choice", short: "Short answer", calc: "Calculation" }) as any)[r.kind],
                },
                { key: "d", head: "Difficulty", render: (r) => fmtPct(r.difficulty, 0, true) },
                { key: "b", head: "Level", render: (r) => (r.bloom_level ? titleCase(r.bloom_level) : "—") },
                {
                  key: "t",
                  head: "Status",
                  render: (r) => (
                    <span onClick={(e) => e.stopPropagation()}>
                      <Select
                        size="sm"
                        value={r.status}
                        onChange={(v) => setStatus.run(r.id, v)}
                        options={[
                          { value: "draft", label: "Draft" },
                          { value: "approved", label: "Approved" },
                          { value: "retired", label: "Retired" },
                        ]}
                      />
                    </span>
                  ),
                },
              ]}
            />
          )}
        </AsyncView>
      </Card>
      <Card
        title="Item analysis"
        sub="Which questions are too easy, too hard, or do not separate strong from weak learners"
      >
        <AsyncView state={analysis}>
          {(d) =>
            d.items?.length ? (
              <ResultView data={d.items} />
            ) : (
              <div className="muted">
                {d.items_analysed} questions analysed, none flagged. Analysis improves as learners answer.
              </div>
            )
          }
        </AsyncView>
      </Card>
      {add && (
        <AddItem
          id={id}
          onClose={() => setAdd(false)}
          onSaved={() => {
            setAdd(false);
            items.reload();
          }}
        />
      )}
      {open && (
        <Modal title="Question" onClose={() => setOpen(null)} size="wide">
          <div className="col gap">
            <Prose text={open.stem} />
            {open.options && (
              <div className="mcq">
                {open.options.map((o: string, i: number) => (
                  <label key={i} className={i === open.correct ? "right" : ""}>
                    <span>
                      <b>{String.fromCharCode(65 + i)}.</b> {o}
                      <div className="muted small">{open.rationales?.[i]}</div>
                    </span>
                  </label>
                ))}
              </div>
            )}
            {open.model_answer && (
              <Alert kind="info" title="Model answer">
                {open.model_answer}
              </Alert>
            )}
            {open.marking_points && (
              <ul>
                {open.marking_points.map((m: any, i: number) => (
                  <li key={i}>{m.point}</li>
                ))}
              </ul>
            )}
            {open.answer != null && (
              <Alert kind="info" title="Answer">
                {open.answer} {open.unit}
              </Alert>
            )}
            {open.steps && <ResultView data={open.steps} />}
          </div>
        </Modal>
      )}
    </div>
  );
}
