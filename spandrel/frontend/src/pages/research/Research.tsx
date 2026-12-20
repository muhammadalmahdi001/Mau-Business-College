import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../../api/client";
import { useAction, useAsync, useTitle } from "../../lib/hooks";
import { fmtDate, fmtRel, saveBlob, titleCase } from "../../lib/format";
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
  PageHead,
  Segmented,
  Select,
  Table,
  Tabs,
  TextArea,
  TextInput,
  useConfirm,
} from "../../ui/kit";
import { ResultView } from "../../ui/ResultView";
import { MethodAdvisor, StatsLab, CitationTool } from "./ResearchMethods";

const STYLES = [
  ["apa7", "APA 7th"],
  ["harvard", "Harvard"],
  ["mla9", "MLA 9th"],
  ["chicago", "Chicago"],
  ["ieee", "IEEE"],
  ["vancouver", "Vancouver"],
];
export const STYLE_OPTS = STYLES.map(([value, label]) => ({ value, label }));

function NewProject({ onClose }: { onClose: () => void }) {
  const nav = useNavigate();
  const toast = useToast();
  const [f, setF] = useState({ title: "", discipline: "", description: "", style: "apa7" });
  const create = useAction(
    async () => {
      const r = await api.post<any>("/res/projects", {
        title: f.title,
        discipline: f.discipline || undefined,
        description: f.description || undefined,
        settings: { citation_style: f.style },
      });
      toast.ok("Project created");
      nav(`/research/${r.id}`);
    },
    { onError: toast.fail },
  );
  return (
    <Modal
      title="Start a research project"
      sub="A project keeps your sources, notes, drafts, schedule and evidence together."
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            loading={create.busy}
            disabled={f.title.trim().length < 3}
            onClick={() => create.run()}
          >
            Create project
          </Button>
        </>
      }
    >
      <div className="col gap">
        <TextInput
          label="Working title"
          value={f.title}
          onChange={(e) => setF({ ...f, title: e.target.value })}
          autoFocus
        />
        <TextInput
          label="Field of study"
          value={f.discipline}
          onChange={(e) => setF({ ...f, discipline: e.target.value })}
          placeholder="e.g. Supply chain management"
        />
        <TextArea
          label="What is it about?"
          value={f.description}
          onChange={(e) => setF({ ...f, description: e.target.value })}
        />
        <Select
          label="Referencing style"
          value={f.style}
          onChange={(v) => setF({ ...f, style: v })}
          options={STYLE_OPTS}
        />
      </div>
    </Modal>
  );
}

function Projects() {
  const projects = useAsync(() => api.get<any[]>("/res/projects"), []);
  const [adding, setAdding] = useState(false);
  const nav = useNavigate();
  return (
    <div className="col gap-lg">
      <div className="between">
        <div className="muted">Everything you are working on, or have been invited to.</div>
        <Button variant="primary" onClick={() => setAdding(true)}>
          New project
        </Button>
      </div>
      <AsyncView state={projects}>
        {(rows) =>
          rows.length ? (
            <div className="grid g3">
              {rows.map((p) => (
                <Link key={p.id} to={`/research/${p.id}`} className="tile">
                  <div className="between">
                    <Badge kind={p.status === "active" ? "ok" : ""}>{titleCase(p.status)}</Badge>
                    <span className="muted small">{titleCase(p.role)}</span>
                  </div>
                  <h3 style={{ margin: "10px 0 4px" }}>{p.title}</h3>
                  <div className="muted small">{p.discipline || "No field set"}</div>
                  <div className="muted small mt-sm">Updated {fmtRel(p.updated_at)}</div>
                </Link>
              ))}
            </div>
          ) : (
            <Empty
              title="No research projects yet"
              action={
                <Button variant="primary" onClick={() => setAdding(true)}>
                  Start your first project
                </Button>
              }
            >
              Create a project to collect sources, plan your timeline and write your proposal.
            </Empty>
          )
        }
      </AsyncView>
      {adding && <NewProject onClose={() => setAdding(false)} />}
    </div>
  );
}

function Topics() {
  const toast = useToast();
  const nav = useNavigate();
  const projects = useAsync(() => api.get<any[]>("/res/projects"), []);
  const [interests, setInterests] = useState("");
  const [programme, setProgramme] = useState("");
  const [pid, setPid] = useState("");
  const [res, setRes] = useState<any>(null);
  const [q, setQ] = useState("");
  const [ev, setEv] = useState<any>(null);
  const find = useAction(
    async () =>
      setRes(
        await api.post("/res/topics/discover", {
          interests,
          programme: programme || undefined,
          project_id: pid || undefined,
        }),
      ),
    { onError: toast.fail },
  );
  const evaluate = useAction(
    async () => setEv(await api.post("/res/questions/evaluate", { question: q, project_id: pid || undefined })),
    { onError: toast.fail },
  );
  return (
    <div className="grid g2">
      <Card
        title="Find a research topic"
        sub="Describe what interests you; you get topics that are focused, feasible and relevant to Kenya."
      >
        <div className="col gap">
          <TextArea
            value={interests}
            onChange={(e) => setInterests(e.target.value)}
            placeholder="e.g. how small retailers in Nairobi use mobile money, and what it does to their cash flow"
          />
          <div className="grid g2">
            <TextInput label="Programme" value={programme} onChange={(e) => setProgramme(e.target.value)} />
            <Select
              label="Link to project"
              placeholder="None"
              value={pid}
              onChange={setPid}
              options={(projects.data || []).map((p) => ({ value: p.id, label: p.title }))}
            />
          </div>
          <div>
            <Button
              variant="primary"
              loading={find.busy}
              disabled={interests.trim().length < 5}
              onClick={() => find.run()}
            >
              Suggest topics
            </Button>
          </div>
          {res && <ResultView data={res} />}
        </div>
      </Card>
      <Card title="Test a research question" sub="Is it clear, focused, researchable and feasible?">
        <div className="col gap">
          <TextArea
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Paste or type your research question"
          />
          <div>
            <Button
              variant="primary"
              loading={evaluate.busy}
              disabled={q.trim().length < 3}
              onClick={() => evaluate.run()}
            >
              Evaluate
            </Button>
          </div>
          {ev && <ResultView data={ev} />}
        </div>
      </Card>
    </div>
  );
}

function FactCheck() {
  const toast = useToast();
  const [claim, setClaim] = useState("");
  const [res, setRes] = useState<any>(null);
  const run = useAction(async () => setRes(await api.post("/res/factcheck", { claim })), { onError: toast.fail });
  return (
    <Card
      title="Check a claim against your evidence"
      sub="Compares a statement with the knowledge base and the sources you have collected."
    >
      <div className="col gap">
        <TextArea value={claim} onChange={(e) => setClaim(e.target.value)} />
        <div>
          <Button variant="primary" loading={run.busy} disabled={claim.trim().length < 5} onClick={() => run.run()}>
            Check
          </Button>
        </div>
        {res && <ResultView data={res} />}
      </div>
    </Card>
  );
}

function Archives() {
  const { can } = useSession();
  const toast = useToast();
  const confirm = useConfirm();
  const [q, setQ] = useState("");
  const list = useAsync(
    () => (q.trim() ? api.get<any>("/res/archives/search", { q }) : api.get<any>("/res/archives")),
    [q],
  );
  const nav = useNavigate();
  const [open, setOpen] = useState<any>(null);
  const [ver, setVer] = useState<any>(null);
  const view = useAction(
    async (id: string) => {
      setOpen(await api.get(`/res/archives/${id}`));
      setVer(null);
    },
    { onError: toast.fail },
  );
  const verify = useAction(async (id: string) => setVer(await api.get(`/res/archives/${id}/verify`)), {
    onError: toast.fail,
  });
  const dl = useAction(
    async (a: any) => {
      const r = await api.blob("GET", `/res/archives/${a.id}/download`);
      saveBlob(r.blob, r.filename);
    },
    { onError: toast.fail },
  );
  const restore = useAction(
    async (a: any) => {
      const r: any = await api.post(`/res/archives/${a.id}/restore`, {});
      toast.ok("Restored as a new project");
      nav(`/research/${r.id || r.project_id}`);
    },
    { onError: toast.fail },
  );
  const hold = useAction(
    async (a: any) => {
      await api.put(`/res/archives/${a.id}/hold`, { hold: !a.hold });
      toast.ok(a.hold ? "Hold removed" : "Kept on hold");
      list.reload();
    },
    { onError: toast.fail },
  );
  const pub = useAction(
    async (a: any, on: boolean) => {
      if (
        on &&
        !(await confirm({
          title: "Publish to the college library?",
          body: "Other staff and learners will be able to find this research.",
          confirm: "Publish",
        }))
      )
        return;
      await api.post(`/res/archives/${a.id}/${on ? "publish" : "unpublish"}`, {});
      toast.ok(on ? "Published" : "Withdrawn");
      list.reload();
    },
    { onError: toast.fail },
  );
  const purge = useAction(
    async () => {
      const r: any = await api.post("/res/archives/purge", { dry_run: true });
      const n = r.would_purge ?? r.purged ?? r.candidates?.length ?? 0;
      if (!n) {
        toast.ok("Nothing has passed its retention period");
        return;
      }
      if (
        !(await confirm({
          title: `Remove ${n} expired archive${n === 1 ? "" : "s"}?`,
          body: "Archives on hold are never removed. This cannot be undone.",
          confirm: "Remove",
          danger: true,
        }))
      )
        return;
      await api.post("/res/archives/purge", { dry_run: false });
      toast.ok("Expired archives removed");
      list.reload();
    },
    { onError: toast.fail },
  );
  const rows: any[] = Array.isArray(list.data) ? list.data : list.data?.results || list.data?.archives || [];
  return (
    <div className="col gap-lg">
      <div className="row" style={{ alignItems: "flex-end" }}>
        <TextInput
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search archived research"
          style={{ flex: 1 }}
        />
        {can("res.admin") && (
          <Button onClick={() => purge.run()} loading={purge.busy}>
            Remove expired
          </Button>
        )}
      </div>
      <AsyncView state={list}>
        {() => (
          <Table
            rows={rows}
            rowKey={(r: any) => r.id}
            onRow={(r: any) => view.run(r.id)}
            empty="Nothing archived yet. Archive a project from its Archive tab."
            cols={[
              {
                key: "t",
                head: "Archive",
                render: (r: any) => (
                  <>
                    <b>{r.title}</b>
                    <div className="muted small">{(r.tags || []).join(", ")}</div>
                  </>
                ),
              },
              { key: "d", head: "Archived", render: (r: any) => fmtDate(r.created_at) },
              { key: "r", head: "Keep until", render: (r: any) => (r.retain_until ? fmtDate(r.retain_until) : "—") },
              {
                key: "s",
                head: "Status",
                render: (r: any) => (
                  <div className="row gap-sm">
                    {r.hold && <Badge kind="warn">On hold</Badge>}
                    {r.published && <Badge kind="ok">Published</Badge>}
                  </div>
                ),
              },
            ]}
          />
        )}
      </AsyncView>
      {open && (
        <Modal
          title={open.title}
          size="wide"
          onClose={() => setOpen(null)}
          footer={
            <>
              <Button variant="ghost" onClick={() => verify.run(open.id)}>
                Check integrity
              </Button>
              <Button onClick={() => dl.run(open)}>Download</Button>
              <Button onClick={() => restore.run(open)}>Restore as new project</Button>
              {can("res.archive.publish") && (
                <Button onClick={() => pub.run(open, !open.published)}>
                  {open.published ? "Withdraw" : "Publish"}
                </Button>
              )}
              {can("res.admin") && (
                <Button onClick={() => hold.run(open)}>{open.hold ? "Release hold" : "Place on hold"}</Button>
              )}
            </>
          }
        >
          {ver && (
            <Alert
              kind={ver.ok || ver.valid ? "ok" : "bad"}
              title={ver.ok || ver.valid ? "Archive is intact" : "Archive has been altered"}
            >
              {ver.ok || ver.valid
                ? "Every file matches the fingerprint recorded when it was archived."
                : "One or more files no longer match what was archived."}
            </Alert>
          )}
          <ResultView data={open} />
        </Modal>
      )}
    </div>
  );
}

export default function ResearchPage() {
  useTitle("Research");
  const [tab, setTab] = useState("projects");
  return (
    <div className="page">
      <PageHead
        eyebrow="Research"
        title="Research workspace"
        lead="From choosing a topic to archiving the finished work, with the evidence behind every claim kept close."
      />
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "projects", label: "Projects" },
          { id: "topics", label: "Topics & questions" },
          { id: "method", label: "Method advisor" },
          { id: "stats", label: "Statistics" },
          { id: "cite", label: "Citations" },
          { id: "fact", label: "Fact check" },
          { id: "archive", label: "Archive" },
        ]}
      />
      <div className="mt-lg">
        {tab === "projects" && <Projects />}
        {tab === "topics" && <Topics />}
        {tab === "method" && <MethodAdvisor />}
        {tab === "stats" && <StatsLab />}
        {tab === "cite" && <CitationTool />}
        {tab === "fact" && <FactCheck />}
        {tab === "archive" && <Archives />}
      </div>
    </div>
  );
}
