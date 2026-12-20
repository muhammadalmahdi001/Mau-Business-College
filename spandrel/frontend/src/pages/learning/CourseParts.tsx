import { useState } from "react";
import { api } from "../../api/client";
import { useAction, useAsync } from "../../lib/hooks";
import { fmtDateTime, fmtNum, fmtPct, fmtRel, saveText, titleCase, toUnix } from "../../lib/format";
import { useSession } from "../../state/session";
import { useToast } from "../../state/toast";
import {
  Alert,
  AsyncView,
  Badge,
  Button,
  Card,
  Check,
  Details,
  Empty,
  Modal,
  NumberInput,
  Progress,
  Segmented,
  Select,
  Stat,
  StatusBadge,
  Table,
  TextArea,
  TextInput,
  useConfirm,
} from "../../ui/kit";
import { BarChart, Heatmap } from "../../ui/viz";
import { ResultView } from "../../ui/ResultView";
import { Materials } from "./LearningMore";

/* ───── Concept map ───── */
export function ConceptMap({ id }: { id: string }) {
  const { can } = useSession();
  const toast = useToast();
  const map = useAsync(() => api.get<any>(`/edu/courses/${id}/map`), [id]);
  const val = useAsync(() => api.get<any>(`/edu/courses/${id}/map/validate`), [id], can("edu.teach"));
  const [target, setTarget] = useState("");
  const [path, setPath] = useState<any>(null);
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const [pre, setPre] = useState<string[]>([]);
  const [imp, setImp] = useState(0.5);
  const [src, setSrc] = useState("");
  const [dst, setDst] = useState("");
  const [proposal, setProposal] = useState<any>(null);
  const [ptext, setPtext] = useState("");
  const d = map.data;
  const byId = new Map<string, any>((d?.nodes || []).map((n: any) => [n.id, n]));
  const nameOf = (x: string) => byId.get(x)?.name || x;
  const findPath = useAction(async () => setPath(await api.get(`/edu/courses/${id}/path`, { target })), {
    onError: toast.fail,
  });
  const addC = useAction(
    async () => {
      await api.post(`/edu/courses/${id}/concepts`, {
        name,
        description: desc || undefined,
        importance: imp,
        prerequisites: pre,
      });
      toast.ok("Topic added");
      setName("");
      setDesc("");
      setPre([]);
      map.reload();
      val.reload();
    },
    { onError: toast.fail },
  );
  const addE = useAction(
    async () => {
      await api.post(`/edu/courses/${id}/concepts/edges`, { src, dst, kind: "prerequisite" });
      toast.ok("Link added");
      setSrc("");
      setDst("");
      map.reload();
      val.reload();
    },
    { onError: toast.fail },
  );
  const propose = useAction(
    async (apply: boolean) => {
      const r: any = await api.post(`/edu/courses/${id}/map/propose`, { text: ptext || undefined, apply });
      setProposal(r);
      if (apply) {
        toast.ok("Map updated");
        map.reload();
        val.reload();
      }
    },
    { onError: toast.fail },
  );
  const dot = useAction(
    async () => saveText(await api.text("GET", `/edu/courses/${id}/map/dot`), "concept-map.dot", "text/plain"),
    { onError: toast.fail },
  );
  return (
    <div className="col gap-lg">
      <AsyncView state={map}>
        {(m) => (
          <>
            <div className="grid g4">
              <Stat label="Topics" value={m.stats.concepts} />
              <Stat label="Links" value={m.stats.edges} />
              <Stat label="Longest chain" value={m.stats.max_depth + 1} detail={(m.longest_chain || []).join(" → ")} />
              <Stat
                label="Unconnected"
                value={(m.orphans || []).length}
                kind={(m.orphans || []).length > 2 ? "warn" : ""}
                detail="Topics with no prerequisites or dependents"
              />
            </div>
            <Card
              title="How topics build on each other"
              sub="Read left to right: each column needs the ones before it"
              actions={
                <Button size="xs" onClick={() => dot.run()}>
                  Download diagram file
                </Button>
              }
            >
              {m.layers?.length ? (
                <div className="row" style={{ alignItems: "flex-start", overflowX: "auto", gap: 18 }}>
                  {m.layers.map((layer: string[], i: number) => (
                    <div key={i} className="col gap-sm" style={{ minWidth: 190 }}>
                      <div className="field-label">{i === 0 ? "Start here" : `Then, step ${i + 1}`}</div>
                      {layer.map((n) => {
                        const node = (m.nodes || []).find((x: any) => x.name === n);
                        return (
                          <div key={n} className="node-pill" style={{ justifyContent: "space-between" }}>
                            <span>{n}</span>
                            {node?.p_known != null && (
                              <Badge kind={node.p_known > 0.8 ? "ok" : node.p_known > 0.5 ? "warn" : "bad"}>
                                {fmtPct(node.p_known, 0, true)}
                              </Badge>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ))}
                </div>
              ) : (
                <Empty title="No topics yet" />
              )}
              {!!m.edges?.length && (
                <Details summary={`All ${m.edges.length} links`}>
                  <div className="col gap-sm">
                    {m.edges.map((e: any, i: number) => (
                      <div key={i} className="small">
                        {nameOf(e.src)} <span className="muted">is needed for</span> {nameOf(e.dst)}
                      </div>
                    ))}
                  </div>
                </Details>
              )}
            </Card>
            <Card title="Find my route" sub="Pick a topic you want to reach and see exactly what to learn first.">
              <div className="row" style={{ alignItems: "flex-end" }}>
                <Select
                  label="I want to understand"
                  placeholder="Choose a topic"
                  value={target}
                  onChange={setTarget}
                  options={m.nodes.map((n: any) => ({ value: n.id, label: n.name }))}
                />
                <Button variant="primary" loading={findPath.busy} disabled={!target} onClick={() => findPath.run()}>
                  Show the route
                </Button>
              </div>
              {path && (
                <div className="mt">
                  <ResultView data={path} />
                </div>
              )}
            </Card>
          </>
        )}
      </AsyncView>
      {can("edu.teach") && (
        <>
          <AsyncView state={val}>
            {(v) =>
              v.ok ? (
                <Alert kind="ok" title="The map is sound">
                  No cycles, gaps in coverage or redundant links.
                </Alert>
              ) : (
                <Alert kind="warn" title="The map needs attention">
                  <ResultView
                    data={Object.fromEntries(
                      Object.entries(v).filter(([k, x]) => k !== "ok" && x && (!Array.isArray(x) || x.length)),
                    )}
                  />
                </Alert>
              )
            }
          </AsyncView>
          <div className="grid g2">
            <Card title="Add a topic">
              <div className="col gap">
                <TextInput label="Name" value={name} onChange={(e) => setName(e.target.value)} />
                <TextArea label="Description" value={desc} onChange={(e) => setDesc(e.target.value)} />
                <div>
                  <div className="field-label">Importance {Math.round(imp * 100)}%</div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={imp}
                    onChange={(e) => setImp(Number(e.target.value))}
                    style={{ width: "100%" }}
                  />
                </div>
                <div>
                  <div className="field-label">Needs first</div>
                  <div className="row wrap gap-sm mt-sm">
                    {(d?.nodes || []).map((n: any) => (
                      <button
                        key={n.id}
                        type="button"
                        className={`chip ${pre.includes(n.name) ? "on" : ""}`}
                        onClick={() =>
                          setPre(pre.includes(n.name) ? pre.filter((x) => x !== n.name) : [...pre, n.name])
                        }
                      >
                        {n.name}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <Button
                    variant="primary"
                    loading={addC.busy}
                    disabled={name.trim().length < 2}
                    onClick={() => addC.run()}
                  >
                    Add topic
                  </Button>
                </div>
              </div>
            </Card>
            <div className="col gap">
              <Card title="Link two topics">
                <div className="row" style={{ alignItems: "flex-end" }}>
                  <Select
                    label="First learn"
                    placeholder="Choose"
                    value={src}
                    onChange={setSrc}
                    options={(d?.nodes || []).map((n: any) => ({ value: n.id, label: n.name }))}
                  />
                  <Select
                    label="Before"
                    placeholder="Choose"
                    value={dst}
                    onChange={setDst}
                    options={(d?.nodes || []).map((n: any) => ({ value: n.id, label: n.name }))}
                  />
                  <Button disabled={!src || !dst || src === dst} loading={addE.busy} onClick={() => addE.run()}>
                    Link
                  </Button>
                </div>
              </Card>
              <Card
                title="Suggest a map from material"
                sub="Paste course content, or leave empty to use the course documents."
              >
                <TextArea value={ptext} onChange={(e) => setPtext(e.target.value)} />
                <div className="row gap-sm mt">
                  <Button loading={propose.busy} onClick={() => propose.run(false)}>
                    Preview
                  </Button>
                  {proposal && (
                    <Button variant="primary" onClick={() => propose.run(true)}>
                      Apply it
                    </Button>
                  )}
                </div>
                {proposal && (
                  <div className="mt">
                    <ResultView data={proposal} />
                  </div>
                )}
              </Card>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

/* ───── Competencies ───── */
export function Competency({ id, data }: { id: string; data: any }) {
  const { can, me } = useSession();
  const toast = useToast();
  const status = useAsync(() => api.get<any>(`/edu/courses/${id}/competency/status`), [id]);
  const gaps = useAsync(() => api.get<any>(`/edu/courses/${id}/competency/gaps`), [id], false);
  const cohort = useAsync(() => api.get<any>(`/edu/courses/${id}/competency/cohort`), [id], can("edu.teach"));
  const members = useAsync(() => api.get<any[]>(`/edu/courses/${id}/members`), [id], can("edu.teach"));
  const [g, setG] = useState<any>(null);
  const [f, setF] = useState({ user_id: "", competency: "", criterion_code: "", outcome: "competent", note: "" });
  const comps: any[] = data.competencies || [];
  const crits = comps.find((c) => c.code === f.competency)?.elements?.flatMap((e: any) => e.criteria || []) || [];
  const rec = useAction(
    async () => {
      await api.post(`/edu/courses/${id}/competency/evidence`, { ...f, note: f.note || undefined });
      toast.ok("Recorded");
      status.reload();
      cohort.reload();
    },
    { onError: toast.fail },
  );
  const guide = useAction(
    async (code: string) => setG(await api.get(`/edu/courses/${id}/competency/${encodeURIComponent(code)}/guidance`)),
    { onError: toast.fail },
  );
  return (
    <div className="col gap-lg">
      <AsyncView state={status}>
        {(s) => (
          <>
            <div className="grid g3">
              <Stat label="Competent" value={`${s.competent} of ${s.total}`} />
              <Stat label="Overall" value={`${fmtNum(s.overall_percent, 0)}%`} />
              <Stat label="Competencies in this course" value={comps.length} />
            </div>
            <Card
              title="Your competencies"
              sub="Each competency is signed off against its performance criteria by a trainer"
            >
              {s.competencies?.length ? (
                <Table
                  rows={s.competencies}
                  rowKey={(r: any) => r.code}
                  cols={[
                    {
                      key: "c",
                      head: "Competency",
                      render: (r: any) => (
                        <>
                          <b>{r.title}</b>
                          <div className="muted small">{r.code}</div>
                        </>
                      ),
                    },
                    {
                      key: "p",
                      head: "Progress",
                      render: (r: any) => (
                        <div style={{ width: 150 }}>
                          <Progress value={r.percent ?? (r.competent ? 100 : 0)} kind={r.competent ? "ok" : "warn"} />
                        </div>
                      ),
                    },
                    {
                      key: "s",
                      head: "Status",
                      render: (r: any) => (
                        <StatusBadge
                          status={r.competent ? "ok" : "pending"}
                          label={r.competent ? "Competent" : "Not yet competent"}
                        />
                      ),
                    },
                    {
                      key: "g",
                      head: "",
                      render: (r: any) => (
                        <Button size="xs" onClick={() => guide.run(r.code)}>
                          How do I get there?
                        </Button>
                      ),
                    },
                  ]}
                />
              ) : (
                <Empty title="No competencies defined">This course is not assessed by competency.</Empty>
              )}
            </Card>
          </>
        )}
      </AsyncView>
      {g && (
        <Card
          title="What you need to show"
          actions={
            <Button size="xs" variant="ghost" onClick={() => setG(null)}>
              Close
            </Button>
          }
        >
          <ResultView data={g} />
        </Card>
      )}
      {can("edu.teach") && (
        <>
          <Card title="Record a decision" sub="Sign off a performance criterion for a learner">
            <div className="grid g2">
              <Select
                label="Learner"
                placeholder="Choose"
                value={f.user_id}
                onChange={(v) => setF({ ...f, user_id: v })}
                options={(members.data || [])
                  .filter((m) => m.role === "learner")
                  .map((m) => ({ value: m.user_id, label: m.display_name }))}
              />
              <Select
                label="Competency"
                placeholder="Choose"
                value={f.competency}
                onChange={(v) => setF({ ...f, competency: v, criterion_code: "" })}
                options={comps.map((c) => ({ value: c.code, label: `${c.code} · ${c.title}` }))}
              />
              {crits.length ? (
                <Select
                  label="Criterion"
                  placeholder="Choose"
                  value={f.criterion_code}
                  onChange={(v) => setF({ ...f, criterion_code: v })}
                  options={crits.map((c: any) => ({
                    value: c.code,
                    label: `${c.code} · ${(c.text || c.description || c.title || "").slice(0, 70)}`,
                  }))}
                />
              ) : (
                <TextInput
                  label="Criterion code"
                  value={f.criterion_code}
                  onChange={(e) => setF({ ...f, criterion_code: e.target.value })}
                />
              )}
              <Select
                label="Outcome"
                value={f.outcome}
                onChange={(v) => setF({ ...f, outcome: v })}
                options={[
                  { value: "competent", label: "Competent" },
                  { value: "not_yet", label: "Not yet competent" },
                ]}
              />
            </div>
            <TextInput
              className="mt"
              label="Note"
              value={f.note}
              onChange={(e) => setF({ ...f, note: e.target.value })}
            />
            <div className="mt">
              <Button
                variant="primary"
                loading={rec.busy}
                disabled={!f.user_id || !f.competency || !f.criterion_code}
                onClick={() => rec.run()}
              >
                Record
              </Button>
            </div>
          </Card>
          <Card title="Whole class">
            <AsyncView state={cohort}>
              {(c) =>
                c.matrix?.length ? (
                  <Table
                    compact
                    rows={c.matrix}
                    rowKey={(r: any) => r.user_id}
                    cols={[
                      { key: "n", head: "Learner", render: (r: any) => <b>{r.name}</b> },
                      ...(c.competencies || []).map((cp: any) => ({
                        key: cp.code,
                        head: cp.code,
                        render: (r: any) => {
                          const s = r.status?.[cp.code];
                          return s ? (
                            <StatusBadge
                              status={s.competent ? "ok" : "pending"}
                              label={s.competent ? "Yes" : `${s.done ?? 0}/${s.total ?? "?"}`}
                            />
                          ) : (
                            "—"
                          );
                        },
                      })),
                    ]}
                  />
                ) : (
                  <Empty title="No learners enrolled" />
                )
              }
            </AsyncView>
          </Card>
        </>
      )}
    </div>
  );
}

/* ───── Teaching ───── */
export function Teaching({ id }: { id: string }) {
  const [part, setPart] = useState("lesson");
  return (
    <div className="col gap-lg">
      <Segmented
        value={part}
        onChange={setPart}
        options={[
          { value: "lesson", label: "Lesson plans" },
          { value: "materials", label: "Handouts & slides" },
          { value: "cases", label: "Cases & practicals" },
          { value: "resources", label: "Resources" },
          { value: "assistant", label: "Teaching assistant" },
          { value: "saved", label: "Saved" },
        ]}
      />
      {part === "lesson" && <Lesson id={id} />}
      {part === "materials" && <MaterialMaker id={id} />}
      {part === "cases" && <Cases id={id} />}
      {part === "resources" && <Resources id={id} />}
      {part === "assistant" && <TeachAssistant id={id} />}
      {part === "saved" && <Materials courseId={id} />}
    </div>
  );
}
function useTopics(id: string) {
  const m = useAsync(() => api.get<any>(`/edu/courses/${id}/map`), [id]);
  return (m.data?.nodes || []).map((n: any) => ({ value: n.name, label: n.name }));
}
function Lesson({ id }: { id: string }) {
  const topics = useTopics(id);
  const [topic, setTopic] = useState("");
  const [custom, setCustom] = useState("");
  const [mins, setMins] = useState(60);
  const [fw, setFw] = useState("gagne");
  const [out, setOut] = useState<any>(null);
  const [plan, setPlan] = useState<any>(null);
  const toast = useToast();
  const t = custom || topic;
  const outline = useAction(
    async () => {
      const r = await api.post<any>(`/edu/courses/${id}/lessons/outline`, {
        topic: t,
        duration_minutes: mins,
        framework: fw,
      });
      setOut(r);
      setPlan(null);
      toast.ok("Outline saved to your materials");
    },
    { onError: toast.fail },
  );
  const full = useAction(
    async () => {
      const r = await api.post<any>(`/edu/courses/${id}/lessons/plan`, {
        topic: t,
        duration_minutes: mins,
        framework: fw,
        outline_id: out?.artifact_id || out?.id,
      });
      setPlan(r);
      toast.ok("Lesson plan saved to your materials");
    },
    { onError: toast.fail },
  );
  return (
    <div className="col gap-lg">
      <Card
        title="Plan a lesson"
        sub="Built around the course outcomes, with timings, activities and checks for understanding."
      >
        <div className="row wrap" style={{ alignItems: "flex-end" }}>
          <Select label="Topic" placeholder="Choose from the map" value={topic} onChange={setTopic} options={topics} />
          <TextInput label="Or type your own" value={custom} onChange={(e) => setCustom(e.target.value)} />
          <NumberInput label="Minutes" value={mins} min={10} onChange={(v) => setMins(Number(v))} />
          <Select
            label="Framework"
            value={fw}
            onChange={setFw}
            options={[
              { value: "gagne", label: "Gagné's nine events" },
              { value: "5e", label: "5E (engage, explore…)" },
              { value: "direct", label: "Direct instruction" },
              { value: "flipped", label: "Flipped classroom" },
            ]}
          />
          <Button loading={outline.busy} disabled={!t} onClick={() => outline.run()}>
            Outline
          </Button>
          <Button variant="primary" loading={full.busy} disabled={!t} onClick={() => full.run()}>
            Full lesson plan
          </Button>
        </div>
      </Card>
      {out && !plan && (
        <Card title="Outline">
          <ResultView data={out.content || out} />
        </Card>
      )}
      {plan && (
        <Card title="Lesson plan">
          <ResultView data={plan.content || plan} />
        </Card>
      )}
    </div>
  );
}
function MaterialMaker({ id }: { id: string }) {
  const topics = useTopics(id);
  const [kind, setKind] = useState("handout");
  const [topic, setTopic] = useState("");
  const [slides, setSlides] = useState(8);
  const [level, setLevel] = useState("intermediate");
  const [res, setRes] = useState<any>(null);
  const toast = useToast();
  const run = useAction(
    async () => {
      setRes(
        await api.post(`/edu/courses/${id}/materials`, {
          kind,
          topic,
          slides: kind === "slides" ? slides : undefined,
          level,
        }),
      );
      toast.ok("Saved to your materials");
    },
    { onError: toast.fail },
  );
  return (
    <div className="col gap-lg">
      <Card title="Create teaching material">
        <div className="row wrap" style={{ alignItems: "flex-end" }}>
          <Select
            label="Kind"
            value={kind}
            onChange={setKind}
            options={[
              { value: "handout", label: "Handout" },
              { value: "slides", label: "Slide outline" },
              { value: "worksheet", label: "Worksheet" },
              { value: "rubric", label: "Marking rubric" },
              { value: "lecture_notes", label: "Lecture notes" },
              { value: "quiz", label: "Quiz" },
            ]}
          />
          <Select label="Topic" placeholder="Choose" value={topic} onChange={setTopic} options={topics} />
          {kind === "slides" && (
            <NumberInput label="Slides" value={slides} min={3} max={20} onChange={(v) => setSlides(Number(v))} />
          )}
          <Select
            label="Level"
            value={level}
            onChange={setLevel}
            options={[
              { value: "beginner", label: "Beginner" },
              { value: "intermediate", label: "Intermediate" },
              { value: "advanced", label: "Advanced" },
            ]}
          />
          <Button variant="primary" loading={run.busy} disabled={!topic} onClick={() => run.run()}>
            Create
          </Button>
        </div>
      </Card>
      {res && (
        <Card title="Result">
          <ResultView data={res.content || res} />
        </Card>
      )}
    </div>
  );
}
function Cases({ id }: { id: string }) {
  const topics = useTopics(id);
  const [mode, setMode] = useState("case");
  const [topic, setTopic] = useState("");
  const [n, setN] = useState(4);
  const [mins, setMins] = useState(60);
  const [group, setGroup] = useState(1);
  const [res, setRes] = useState<any>(null);
  const toast = useToast();
  const run = useAction(
    async () => {
      setRes(
        mode === "case"
          ? await api.post(`/edu/courses/${id}/cases`, { topic, questions: n })
          : await api.post(`/edu/courses/${id}/practicals`, { topic, duration_minutes: mins, group_size: group }),
      );
      toast.ok("Saved to your materials");
    },
    { onError: toast.fail },
  );
  return (
    <div className="col gap-lg">
      <Card title="Case studies and practical activities" sub="Set in a realistic Kenyan business context.">
        <div className="col gap">
          <Segmented
            value={mode}
            onChange={setMode}
            options={[
              { value: "case", label: "Case study" },
              { value: "practical", label: "Practical activity" },
            ]}
          />
          <div className="row wrap" style={{ alignItems: "flex-end" }}>
            <Select label="Topic" placeholder="Choose" value={topic} onChange={setTopic} options={topics} />
            {mode === "case" ? (
              <NumberInput label="Discussion questions" value={n} min={3} max={8} onChange={(v) => setN(Number(v))} />
            ) : (
              <>
                <NumberInput label="Minutes" value={mins} min={10} onChange={(v) => setMins(Number(v))} />
                <NumberInput label="Group size" value={group} min={1} max={12} onChange={(v) => setGroup(Number(v))} />
              </>
            )}
            <Button variant="primary" loading={run.busy} disabled={!topic} onClick={() => run.run()}>
              Create
            </Button>
          </div>
        </div>
      </Card>
      {res && (
        <Card title="Result">
          <ResultView data={res.content || res} />
        </Card>
      )}
    </div>
  );
}
function Resources({ id }: { id: string }) {
  const [q, setQ] = useState("");
  const [res, setRes] = useState<any>(null);
  const toast = useToast();
  const [add, setAdd] = useState(false);
  const [f, setF] = useState({ title: "", kind: "reading", uri: "", minutes: 20, level: "intermediate", concept: "" });
  const find = useAction(async () => setRes(await api.post("/edu/resources/recommend", { query: q, course_id: id })), {
    onError: toast.fail,
  });
  const rate = useAction(
    async (rid: string, stars: number) => {
      await api.post(`/edu/resources/${rid}/rate`, { stars });
      toast.ok("Thanks for rating");
    },
    { onError: toast.fail },
  );
  const create = useAction(
    async () => {
      await api.post("/edu/resources", {
        ...f,
        course_id: id,
        uri: f.uri || undefined,
        concept: f.concept || undefined,
      });
      toast.ok("Resource added");
      setAdd(false);
    },
    { onError: toast.fail },
  );
  const rows: any[] = res?.resources || res?.results || (Array.isArray(res) ? res : []);
  return (
    <div className="col gap-lg">
      <Card
        title="Find learning resources"
        actions={
          <Button size="xs" onClick={() => setAdd(true)}>
            Add a resource
          </Button>
        }
      >
        <div className="row" style={{ alignItems: "flex-end" }}>
          <TextInput
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && find.run()}
            placeholder="What do you want to learn about?"
            style={{ flex: 1 }}
          />
          <Button variant="primary" loading={find.busy} onClick={() => find.run()}>
            Find
          </Button>
        </div>
      </Card>
      {res &&
        (rows.length ? (
          <Table
            rows={rows}
            rowKey={(r: any, i) => r.id || String(i)}
            cols={[
              {
                key: "t",
                head: "Resource",
                render: (r: any) => (
                  <>
                    {r.uri ? (
                      <a href={r.uri} target="_blank" rel="noreferrer">
                        <b>{r.title}</b>
                      </a>
                    ) : (
                      <b>{r.title}</b>
                    )}
                    <div className="muted small">
                      {titleCase(r.kind || "")}
                      {r.minutes ? ` · ${r.minutes} min` : ""}
                      {r.level ? ` · ${titleCase(r.level)}` : ""}
                    </div>
                  </>
                ),
              },
              {
                key: "r",
                head: "Why",
                render: (r: any) => <span className="muted small">{r.reason || r.why || ""}</span>,
              },
              {
                key: "x",
                head: "Rate",
                render: (r: any) =>
                  r.id ? (
                    <div className="row gap-sm">
                      {[1, 2, 3, 4, 5].map((s) => (
                        <button key={s} className="linklike" onClick={() => rate.run(r.id, s)}>
                          {s}★
                        </button>
                      ))}
                    </div>
                  ) : null,
              },
            ]}
          />
        ) : (
          <Empty title="Nothing matched" />
        ))}
      {add && (
        <Modal
          title="Add a resource"
          onClose={() => setAdd(false)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setAdd(false)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                loading={create.busy}
                disabled={f.title.trim().length < 3}
                onClick={() => create.run()}
              >
                Add
              </Button>
            </>
          }
        >
          <div className="col gap">
            <TextInput label="Title" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
            <div className="grid g2">
              <Select
                label="Kind"
                value={f.kind}
                onChange={(v) => setF({ ...f, kind: v })}
                options={["reading", "video", "exercise", "article", "tool"].map((k) => ({
                  value: k,
                  label: titleCase(k),
                }))}
              />
              <NumberInput
                label="Minutes"
                value={f.minutes}
                min={1}
                onChange={(v) => setF({ ...f, minutes: Number(v) })}
              />
            </div>
            <TextInput label="Web address" value={f.uri} onChange={(e) => setF({ ...f, uri: e.target.value })} />
            <TextInput
              label="Topic it supports"
              value={f.concept}
              onChange={(e) => setF({ ...f, concept: e.target.value })}
            />
          </div>
        </Modal>
      )}
    </div>
  );
}
function TeachAssistant({ id }: { id: string }) {
  const [q, setQ] = useState("");
  const [res, setRes] = useState<any>(null);
  const toast = useToast();
  const run = useAction(async () => setRes(await api.post(`/edu/courses/${id}/assistant`, { request: q })), {
    onError: toast.fail,
  });
  return (
    <div className="col gap-lg">
      <Card
        title="Ask the teaching assistant"
        sub="For example: “Which topics did the class struggle with, and what should I re-teach?” or “Draft a 10-mark question on break-even analysis.”"
      >
        <div className="col gap">
          <TextArea value={q} onChange={(e) => setQ(e.target.value)} />
          <div>
            <Button variant="primary" loading={run.busy} disabled={q.trim().length < 5} onClick={() => run.run()}>
              Ask
            </Button>
          </div>
        </div>
      </Card>
      {res && (
        <Card title="Response">
          <ResultView data={res} />
        </Card>
      )}
    </div>
  );
}

/* ───── Analytics and integrity ───── */
export function CourseAnalytics({ id }: { id: string }) {
  const { can } = useSession();
  const me = useAsync(() => api.get<any>(`/edu/courses/${id}/analytics/me`), [id], !can("edu.analytics"));
  const co = useAsync(() => api.get<any>(`/edu/courses/${id}/analytics/cohort`), [id], can("edu.analytics"));
  const [part, setPart] = useState("class");
  if (!can("edu.analytics"))
    return (
      <AsyncView state={me}>
        {(d) => (
          <div className="col gap-lg">
            <div className="grid g4">
              <Stat label="Questions answered" value={d.engagement.attempts} />
              <Stat label="Days active" value={d.engagement.active_days} />
              <Stat label="Current streak" value={`${d.engagement.current_streak_days} days`} />
              <Stat label="Time on task" value={`${fmtNum(d.engagement.minutes_on_task, 0)} min`} />
            </div>
            <div className="grid g2">
              <Card title="How you are doing">
                <ResultView data={d.performance} />
              </Card>
              <Card title="Mastery">
                <ResultView data={d.mastery} />
              </Card>
            </div>
          </div>
        )}
      </AsyncView>
    );
  return (
    <div className="col gap-lg">
      <Segmented
        value={part}
        onChange={setPart}
        options={[
          { value: "class", label: "Class overview" },
          { value: "integrity", label: "Assessment integrity" },
        ]}
      />
      {part === "class" && (
        <AsyncView state={co}>
          {(d) => (
            <>
              <div className="grid g4">
                <Stat label="Learners" value={d.learners} />
                <Stat
                  label="Active in 14 days"
                  value={d.active_last_14_days}
                  detail={fmtPct(d.engagement_rate, 0, true)}
                />
                <Stat
                  label="Average mastery"
                  value={d.class_mean_mastery != null ? fmtPct(d.class_mean_mastery, 0, true) : "—"}
                />
                <Stat
                  label="At risk"
                  value={(d.at_risk || []).length}
                  kind={(d.at_risk || []).length ? "warn" : "ok"}
                />
              </div>
              <div className="grid g2">
                <Card title="Mastery across the class">
                  <BarChart
                    labels={(d.mastery_distribution || []).map((x: any) => x.range)}
                    values={(d.mastery_distribution || []).map((x: any) => x.learners)}
                  />
                </Card>
                <Card title="Topic by topic">
                  <Table
                    compact
                    rows={d.concept_heatmap || []}
                    rowKey={(r: any) => r.concept}
                    cols={[
                      { key: "c", head: "Topic", render: (r: any) => r.concept },
                      { key: "s", head: "Started", num: true, render: (r: any) => r.learners_started },
                      {
                        key: "m",
                        head: "Average",
                        num: true,
                        render: (r: any) => (r.mean_p_known != null ? fmtPct(r.mean_p_known, 0, true) : "—"),
                      },
                      {
                        key: "b",
                        head: "Below 50%",
                        num: true,
                        render: (r: any) => (r.share_below_50 != null ? fmtPct(r.share_below_50, 0, true) : "—"),
                      },
                    ]}
                  />
                </Card>
              </div>
              <Card title="Who needs a conversation" sub="Learners the platform believes are falling behind, and why">
                <Table
                  rows={d.at_risk || []}
                  rowKey={(r: any) => r.user_id}
                  empty="Nobody is flagged right now."
                  cols={[
                    { key: "n", head: "Learner", render: (r: any) => <b>{r.name}</b> },
                    {
                      key: "l",
                      head: "Risk",
                      render: (r: any) => (
                        <Badge kind={r.level === "high" ? "bad" : "warn"}>{titleCase(r.level)}</Badge>
                      ),
                    },
                    { key: "f", head: "Because", render: (r: any) => (r.top_factors || []).join("; ") },
                  ]}
                />
              </Card>
              {!!d.top_misconceptions?.length && (
                <Card title="Common misconceptions">
                  <ResultView data={d.top_misconceptions} />
                </Card>
              )}
            </>
          )}
        </AsyncView>
      )}
      {part === "integrity" && <Integrity id={id} />}
    </div>
  );
}
function Integrity({ id }: { id: string }) {
  const win = useAsync(() => api.get<any[]>(`/edu/courses/${id}/integrity/windows`), [id]);
  const ev = useAsync(() => api.get<any[]>(`/edu/courses/${id}/integrity/events`), [id]);
  const [f, setF] = useState({ title: "", start: "", end: "", policy: "hints_only", items: "" });
  const toast = useToast();
  const confirm = useConfirm();
  const create = useAction(
    async () => {
      await api.post(`/edu/courses/${id}/integrity/windows`, {
        title: f.title,
        starts_at: toUnix(f.start),
        ends_at: toUnix(f.end),
        policy: f.policy,
        item_texts: f.items
          .split("\n")
          .map((s) => s.trim())
          .filter(Boolean),
      });
      toast.ok("Assessment window created");
      setF({ title: "", start: "", end: "", policy: "hints_only", items: "" });
      win.reload();
    },
    { onError: toast.fail },
  );
  const del = useAction(
    async (wid: string) => {
      if (!(await confirm({ title: "Remove this window?", confirm: "Remove", danger: true }))) return;
      await api.del(`/edu/integrity/windows/${wid}`);
      win.reload();
    },
    { onError: toast.fail },
  );
  return (
    <div className="col gap-lg">
      <Card
        title="Protect an assessment"
        sub="While a window is open, the tutor will not give answers to questions that match the assessment."
      >
        <div className="col gap">
          <TextInput
            label="Name"
            value={f.title}
            onChange={(e) => setF({ ...f, title: e.target.value })}
            placeholder="Mid-semester test"
          />
          <div className="grid g3">
            <TextInput
              label="Opens"
              type="datetime-local"
              value={f.start}
              onChange={(e) => setF({ ...f, start: e.target.value })}
            />
            <TextInput
              label="Closes"
              type="datetime-local"
              value={f.end}
              onChange={(e) => setF({ ...f, end: e.target.value })}
            />
            <Select
              label="When a learner asks about it"
              value={f.policy}
              onChange={(v) => setF({ ...f, policy: v })}
              options={[
                { value: "hints_only", label: "Give hints, not answers" },
                { value: "refuse", label: "Decline to help" },
              ]}
            />
          </div>
          <TextArea
            label="Assessment questions to protect, one per line"
            value={f.items}
            onChange={(e) => setF({ ...f, items: e.target.value })}
          />
          <div>
            <Button
              variant="primary"
              loading={create.busy}
              disabled={!f.title.trim() || !f.start || !f.end}
              onClick={() => create.run()}
            >
              Create window
            </Button>
          </div>
        </div>
      </Card>
      <Card title="Windows">
        <AsyncView state={win}>
          {(rows) => (
            <Table
              compact
              rows={rows}
              rowKey={(r: any) => r.id}
              empty="No windows."
              cols={[
                { key: "t", head: "Name", render: (r: any) => <b>{r.title}</b> },
                { key: "s", head: "Opens", render: (r: any) => fmtDateTime(r.starts_at) },
                { key: "e", head: "Closes", render: (r: any) => fmtDateTime(r.ends_at) },
                { key: "p", head: "Policy", render: (r: any) => (r.policy === "refuse" ? "Decline" : "Hints only") },
                {
                  key: "x",
                  head: "",
                  render: (r: any) => (
                    <Button size="xs" variant="ghost" onClick={() => del.run(r.id)}>
                      Remove
                    </Button>
                  ),
                },
              ]}
            />
          )}
        </AsyncView>
      </Card>
      <Card title="What happened" sub="Times the tutor declined or limited help during a window">
        <AsyncView state={ev}>
          {(rows) => (
            <Table
              compact
              rows={rows}
              rowKey={(r: any, i) => r.id || String(i)}
              empty="No events recorded."
              cols={[
                { key: "w", head: "When", render: (r: any) => fmtDateTime(r.created_at) },
                { key: "u", head: "Learner", render: (r: any) => r.user_name || r.user_id },
                {
                  key: "a",
                  head: "Action",
                  render: (r: any) => titleCase(String(r.action || r.kind).replace(/_/g, " ")),
                },
              ]}
            />
          )}
        </AsyncView>
      </Card>
    </div>
  );
}
