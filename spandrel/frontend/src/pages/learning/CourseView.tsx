import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api } from "../../api/client";
import { useAction, useAsync, usePersisted, useTitle } from "../../lib/hooks";
import { fmtNum, fmtPct, fmtRel, titleCase } from "../../lib/format";
import { useSession } from "../../state/session";
import { useToast } from "../../state/toast";
import {
  Alert,
  AsyncView,
  Badge,
  Button,
  Card,
  Empty,
  KV,
  PageHead,
  Progress,
  Select,
  Stat,
  Table,
  Tabs,
  TextInput,
} from "../../ui/kit";
import { ResultView } from "../../ui/ResultView";
import { Practice, QuestionBank } from "./CoursePractice";
import { ConceptMap, Competency, Teaching, CourseAnalytics } from "./CourseParts";

function Overview({ id, data, reload }: { id: string; data: any; reload: () => void }) {
  const { can } = useSession();
  const toast = useToast();
  const members = useAsync(() => api.get<any[]>(`/edu/courses/${id}/members`), [id], can("edu.teach"));
  const users = useAsync(() => api.get<any[]>("/admin/users"), [], can("edu.teach") && can("platform.read"));
  const docs = useAsync(() => api.get<any>("/doc/documents", { limit: 200 }), [], can("edu.teach") && can("doc.use"));
  const [uid, setUid] = useState("");
  const [role, setRole] = useState("learner");
  const [sel, setSel] = useState<string[] | null>(null);
  const enrol = useAction(
    async () => {
      await api.post(`/edu/courses/${id}/enrolments`, { user_id: uid, role });
      toast.ok("Enrolled");
      setUid("");
      members.reload();
    },
    { onError: toast.fail },
  );
  const setDocs = useAction(
    async () => {
      await api.put(`/edu/courses/${id}/documents`, { document_ids: sel });
      toast.ok("Course documents updated");
      setSel(null);
      reload();
    },
    { onError: toast.fail },
  );
  const c = data.course;
  const cur = sel ?? c.document_ids ?? [];
  return (
    <div className="grid g2">
      <div className="col gap">
        <Card title="About this course">
          <KV
            items={[
              ["Code", c.code],
              ["Subject", titleCase(c.subject)],
              ["Programme", c.programme],
              ["Level", c.level && titleCase(c.level)],
              ["Language", c.language],
              ["Description", c.description],
            ]}
          />
        </Card>
        <Card title="Units and learning outcomes" sub="What learners are expected to achieve">
          {(data.units || []).length ? (
            <div className="col gap">
              {data.units.map((u: any) => (
                <div key={u.id} className="cite-card">
                  <b>
                    {u.number ? `${u.number}. ` : ""}
                    {u.title}
                  </b>
                  {u.hours && <span className="muted small"> · {u.hours} hours</span>}
                  <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
                    {(u.objectives || []).map((o: any) => (
                      <li key={o.id}>
                        {o.description} {o.bloom_level && <Badge>{titleCase(o.bloom_level)}</Badge>}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          ) : (
            <Empty title="No units yet">
              {can("edu.teach")
                ? "Import a curriculum from the Learning page to add units and outcomes."
                : "Your trainer has not added units yet."}
            </Empty>
          )}
          {!!data.unassigned_objectives?.length && (
            <div className="mt muted small">
              {data.unassigned_objectives.length} outcomes are not yet placed in a unit.
            </div>
          )}
        </Card>
      </div>
      <div className="col gap">
        {can("edu.teach") && (
          <Card title="People" actions={<Badge>{members.data?.length ?? 0}</Badge>}>
            <AsyncView state={members}>
              {(m) => (
                <Table
                  compact
                  rows={m}
                  rowKey={(r) => r.user_id}
                  cols={[
                    {
                      key: "n",
                      head: "Name",
                      render: (r) => (
                        <>
                          <b>{r.display_name}</b>
                          <div className="muted small">{r.email}</div>
                        </>
                      ),
                    },
                    {
                      key: "r",
                      head: "Role",
                      render: (r) => <Badge>{r.role === "learner" ? "Learner" : "Trainer"}</Badge>,
                    },
                  ]}
                />
              )}
            </AsyncView>
            <div className="row mt" style={{ alignItems: "flex-end" }}>
              {users.data ? (
                <Select
                  label="Add a person"
                  placeholder="Choose"
                  value={uid}
                  onChange={setUid}
                  options={users.data
                    .filter((u) => !members.data?.some((m) => m.user_id === u.id))
                    .map((u) => ({ value: u.id, label: `${u.display_name} (${u.email})` }))}
                />
              ) : (
                <TextInput label="Person's id" value={uid} onChange={(e) => setUid(e.target.value)} />
              )}
              <Select
                label="As"
                value={role}
                onChange={setRole}
                options={[
                  { value: "learner", label: "Learner" },
                  { value: "trainer", label: "Trainer" },
                ]}
              />
              <Button variant="primary" disabled={!uid} loading={enrol.busy} onClick={() => enrol.run()}>
                Enrol
              </Button>
            </div>
          </Card>
        )}
        {can("edu.teach") && can("doc.use") && (
          <Card
            title="Course documents"
            sub="The tutor and question generator draw on these. Choose from your document library."
          >
            <AsyncView state={docs}>
              {(d) => (
                <>
                  <div className="list" style={{ maxHeight: 240, overflowY: "auto" }}>
                    {(d.items || []).map((x: any) => (
                      <label key={x.id} className="list-item">
                        <span>{x.title}</span>
                        <input
                          type="checkbox"
                          checked={cur.includes(x.id)}
                          onChange={() =>
                            setSel(cur.includes(x.id) ? cur.filter((s: string) => s !== x.id) : [...cur, x.id])
                          }
                        />
                      </label>
                    ))}
                  </div>
                  {sel && (
                    <div className="mt">
                      <Button variant="primary" loading={setDocs.busy} onClick={() => setDocs.run()}>
                        Save selection
                      </Button>
                    </div>
                  )}
                </>
              )}
            </AsyncView>
          </Card>
        )}
      </div>
    </div>
  );
}

function Progress_({ id }: { id: string }) {
  const m = useAsync(() => api.get<any>(`/edu/courses/${id}/mastery`), [id]);
  const rec = useAsync(() => api.get<any>(`/edu/courses/${id}/recommendations`), [id]);
  const diff = useAsync(() => api.get<any>(`/edu/courses/${id}/difficulties`), [id]);
  const prog = useAsync(() => api.get<any>(`/edu/courses/${id}/progress`), [id]);
  const [kind, setKind] = useState("notes");
  const [rev, setRev] = useState<any>(null);
  const [weak, setWeak] = useState(true);
  const toast = useToast();
  const revise = useAction(
    async () => setRev(await api.post(`/edu/courses/${id}/revision`, { kind, weak_only: weak })),
    { onError: toast.fail },
  );
  const self = useAction(
    async (concept_id: string, correct: number) => {
      await api.post(`/edu/courses/${id}/evidence`, { concept_id, correct, kind: "self_report" });
      toast.ok("Noted. Your plan will adjust.");
      m.reload();
      rec.reload();
    },
    { onError: toast.fail },
  );
  return (
    <div className="col gap-lg">
      <AsyncView state={m}>
        {(d) => (
          <>
            <div className="grid g4">
              <Stat label="Overall mastery" value={fmtPct(d.overall_mastery, 0, true)} />
              <Stat label="Topics mastered" value={`${d.concepts_mastered}/${d.concepts_total}`} />
              <Stat label="Started" value={`${d.concepts_started}/${d.concepts_total}`} />
              <Stat label="Reviews due" value={d.reviews_due} kind={d.reviews_due ? "warn" : "ok"} />
            </div>
            <Card
              title="Topic by topic"
              sub="How well you know each topic, based on what you have answered and explained"
            >
              <Table
                rows={d.concepts}
                rowKey={(r: any) => r.concept_id}
                cols={[
                  { key: "c", head: "Topic", render: (r: any) => <b>{r.concept}</b> },
                  {
                    key: "p",
                    head: "Knowing it",
                    render: (r: any) =>
                      r.p_known == null ? (
                        <span className="muted">Not started</span>
                      ) : (
                        <div style={{ width: 160 }}>
                          <Progress
                            value={r.p_known * 100}
                            kind={r.p_known > 0.8 ? "ok" : r.p_known > 0.5 ? "warn" : "bad"}
                          />
                        </div>
                      ),
                  },
                  { key: "a", head: "Attempts", num: true, render: (r: any) => r.attempts },
                  {
                    key: "s",
                    head: "Status",
                    render: (r: any) =>
                      r.mastered ? (
                        <Badge kind="ok">Mastered</Badge>
                      ) : r.due ? (
                        <Badge kind="warn">Review now</Badge>
                      ) : r.attempts ? (
                        <Badge>Learning</Badge>
                      ) : (
                        <Badge kind="mute">New</Badge>
                      ),
                  },
                  {
                    key: "x",
                    head: "Tell us",
                    render: (r: any) => (
                      <div className="row gap-sm">
                        <Button size="xs" variant="ghost" onClick={() => self.run(r.concept_id, 1)}>
                          I know this
                        </Button>
                        <Button size="xs" variant="ghost" onClick={() => self.run(r.concept_id, 0)}>
                          Still unsure
                        </Button>
                      </div>
                    ),
                  },
                ]}
              />
            </Card>
          </>
        )}
      </AsyncView>
      <div className="grid g2">
        <Card title="What to do next" sub="In order of what will help most">
          <AsyncView state={rec}>
            {(d) =>
              d.recommendations?.length ? (
                <div className="col gap-sm">
                  {d.recommendations.map((r: any, i: number) => (
                    <div key={i} className="cite-card">
                      <div className="row between">
                        <b>
                          {titleCase(r.action)}: {r.concept}
                        </b>
                        <Badge>{r.estimated_minutes} min</Badge>
                      </div>
                      <div className="muted small mt-sm">{r.reason}</div>
                      <div className="small mt-sm">{r.how}</div>
                    </div>
                  ))}
                  <div className="muted small">About {d.total_minutes} minutes in all.</div>
                </div>
              ) : (
                <Empty title="You are up to date" />
              )
            }
          </AsyncView>
        </Card>
        <Card title="Where you get stuck">
          <AsyncView state={diff}>
            {(d) =>
              d.findings?.length ? (
                <ResultView data={d} />
              ) : (
                <div className="muted">
                  Nothing recurring yet. As you practise, patterns in your mistakes will appear here.
                </div>
              )
            }
          </AsyncView>
        </Card>
      </div>
      <AsyncView state={prog}>
        {(d) => (
          <Card
            title="Your progress, in words"
            actions={
              d.metrics_used?.risk_level && (
                <Badge
                  kind={
                    d.metrics_used.risk_level === "low" ? "ok" : d.metrics_used.risk_level === "high" ? "bad" : "warn"
                  }
                >
                  {titleCase(d.metrics_used.risk_level)} risk of falling behind
                </Badge>
              )
            }
          >
            <p>{d.narrative?.summary}</p>
            <div className="grid g2">
              {!!d.narrative?.strengths?.length && (
                <div>
                  <div className="field-label">Strengths</div>
                  <ul>
                    {d.narrative.strengths.map((s: string, i: number) => (
                      <li key={i}>{s}</li>
                    ))}
                  </ul>
                </div>
              )}
              {!!d.narrative?.concerns?.length && (
                <div>
                  <div className="field-label">To watch</div>
                  <ul>
                    {d.narrative.concerns.map((s: string, i: number) => (
                      <li key={i}>{s}</li>
                    ))}
                  </ul>
                </div>
              )}
              {!!d.narrative?.next_steps?.length && (
                <div>
                  <div className="field-label">Next steps</div>
                  <ul>
                    {d.narrative.next_steps.map((s: string, i: number) => (
                      <li key={i}>{s}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
            {d.narrative?.encouragement && <Alert kind="info">{d.narrative.encouragement}</Alert>}
          </Card>
        )}
      </AsyncView>
      <Card
        title="Make me revision material"
        sub="Built from this course's content and, optionally, only the topics you find hard."
      >
        <div className="row wrap" style={{ alignItems: "flex-end" }}>
          <Select
            label="Kind"
            value={kind}
            onChange={setKind}
            options={[
              { value: "notes", label: "Revision notes" },
              { value: "flashcards", label: "Flashcards" },
              { value: "cheatsheet", label: "One-page cheat sheet" },
              { value: "mnemonics", label: "Memory aids" },
            ]}
          />
          <label className="check">
            <input type="checkbox" checked={weak} onChange={(e) => setWeak(e.target.checked)} /> Only topics I find hard
          </label>
          <Button variant="primary" loading={revise.busy} onClick={() => revise.run()}>
            Create
          </Button>
        </div>
        {rev && (
          <div className="mt">
            <ResultView data={rev.content || rev} />
          </div>
        )}
      </Card>
    </div>
  );
}

export default function CourseView() {
  const { cid = "" } = useParams();
  const { can } = useSession();
  const c = useAsync(() => api.get<any>(`/edu/courses/${cid}`), [cid]);
  const [tab, setTab] = usePersisted("edu.course.tab", "overview");
  useTitle(c.data?.course?.title || "Course");
  const tabs = [
    { id: "overview", label: "Overview" },
    { id: "practice", label: "Practice" },
    { id: "progress", label: "My progress" },
    { id: "map", label: "Concept map" },
    { id: "competency", label: "Competencies" },
    { id: "bank", label: "Question bank", hidden: !can("edu.teach") },
    { id: "teach", label: "Teaching", hidden: !can("edu.teach") },
    { id: "analytics", label: can("edu.teach") ? "Class analytics" : "My activity" },
  ].filter((t) => !t.hidden);
  const cur = tabs.find((t) => t.id === tab) ? tab : "overview";
  return (
    <div className="page wide">
      <AsyncView state={c}>
        {(d) => (
          <>
            <PageHead
              eyebrow={(<Link to="/learning">← Learning</Link>) as any}
              title={d.course.title}
              lead={`${d.course.code}${d.course.programme ? " · " + d.course.programme : ""}`}
            />
            <Tabs tabs={tabs} value={cur} onChange={setTab} />
            <div className="mt">
              {cur === "overview" && <Overview id={cid} data={d} reload={c.reload} />}
              {cur === "practice" && <Practice id={cid} />}
              {cur === "progress" && <Progress_ id={cid} />}
              {cur === "map" && <ConceptMap id={cid} />}
              {cur === "competency" && <Competency id={cid} data={d} />}
              {cur === "bank" && <QuestionBank id={cid} />}
              {cur === "teach" && <Teaching id={cid} />}
              {cur === "analytics" && <CourseAnalytics id={cid} />}
            </div>
          </>
        )}
      </AsyncView>
    </div>
  );
}
