import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api } from "../../api/client";
import { useAction, useAsync, usePersisted, useTitle } from "../../lib/hooks";
import { fmtBytes, fmtDateTime, fmtNum, saveBlob, saveText, titleCase } from "../../lib/format";
import { useSession } from "../../state/session";
import { useToast } from "../../state/toast";
import {
  Alert,
  AsyncView,
  Badge,
  Button,
  Card,
  Details,
  Empty,
  PageHead,
  Select,
  Stat,
  Table,
  Tabs,
  TagInput,
  TextArea,
  TextInput,
  useConfirm,
} from "../../ui/kit";
import { ResultView } from "../../ui/ResultView";
import { DatasetCtx, DS, useDataset } from "./AnaRun";
import { Auto, Compare, Describe, Patterns, Quality, Tests, Trends } from "./AnaExplore";
import { Ask, Charts, Formulas, Transform } from "./AnaBuild";
import { Academic, Finance, Indicators, Institution } from "./AnaBusiness";
import { History, Insights, Reports } from "./AnaOutputs";

const KIND: Record<string, string> = {
  int: "Whole number",
  float: "Decimal",
  category: "Category",
  string: "Text",
  text: "Text",
  date: "Date",
  datetime: "Date and time",
  bool: "Yes / No",
};
export const CLASSES = [
  { value: "public", label: "Public" },
  { value: "internal", label: "Internal" },
  { value: "confidential", label: "Confidential" },
  { value: "restricted", label: "Restricted" },
];

function Overview() {
  const { ds } = useDataset();
  const [offset, setOffset] = useState(0);
  const [ver, setVer] = useState<string>("");
  const pv = useAsync(
    () => api.get<any>(`/ana/datasets/${ds.id}/preview`, { limit: 25, offset, version: ver || undefined }),
    [ds.id, offset, ver, ds.version],
  );
  const versions = useAsync(() => api.get<any[]>(`/ana/datasets/${ds.id}/versions`), [ds.id, ds.version]);
  return (
    <div className="col gap-lg">
      <div className="grid g4">
        <Stat label="Rows" value={fmtNum(ds.rows, 0)} />
        <Stat label="Columns" value={ds.columns} />
        <Stat label="Version" value={ds.version} />
        <Stat label="Your access" value={titleCase(ds.role || "owner")} />
      </div>
      <Card title="Columns">
        <Table
          compact
          rows={ds.schema}
          rowKey={(r: any) => r.name}
          cols={[
            { key: "n", head: "Name", render: (r: any) => <b>{r.name}</b> },
            { key: "t", head: "Kind", render: (r: any) => KIND[r.dtype] || r.dtype },
            { key: "u", head: "Unit", render: (r: any) => r.unit || "" },
          ]}
        />
      </Card>
      <Card
        title="First rows"
        actions={
          <div className="row gap-sm">
            {(versions.data || []).length > 1 && (
              <Select
                size="sm"
                value={ver}
                onChange={(v) => {
                  setVer(v);
                  setOffset(0);
                }}
                options={[
                  { value: "", label: "Latest version" },
                  ...(versions.data || []).map((v) => ({ value: String(v.version), label: `Version ${v.version}` })),
                ]}
              />
            )}
          </div>
        }
      >
        <AsyncView state={pv}>
          {(p) => (
            <>
              <div className="table-wrap">
                <Table
                  compact
                  rows={p.rows}
                  rowKey={(_r: any, i) => String(i)}
                  cols={p.columns.map((c: string, j: number) => ({
                    key: c,
                    head: c,
                    render: (r: any[]) => (r[j] === null ? <span className="muted">—</span> : String(r[j])),
                  }))}
                />
              </div>
              <div className="between mt">
                <span className="muted small">
                  Rows {p.offset + 1}–{p.offset + p.n_rows} of {fmtNum(p.total_rows, 0)}
                </span>
                <div className="row gap-sm">
                  <Button size="xs" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 25))}>
                    Earlier
                  </Button>
                  <Button size="xs" disabled={offset + 25 >= p.total_rows} onClick={() => setOffset(offset + 25)}>
                    Later
                  </Button>
                </div>
              </div>
            </>
          )}
        </AsyncView>
      </Card>
      <Card
        title="Versions"
        sub="Every clean-up creates a new version; the earlier ones are kept so analyses can be repeated exactly."
      >
        <AsyncView state={versions}>
          {(rows) => (
            <Table
              compact
              rows={rows}
              rowKey={(r: any) => String(r.version)}
              cols={[
                { key: "v", head: "Version", render: (r: any) => <b>{r.version}</b> },
                { key: "r", head: "Rows", num: true, render: (r: any) => fmtNum(r.rows, 0) },
                { key: "c", head: "Columns", num: true, render: (r: any) => r.columns },
                {
                  key: "l",
                  head: "How it came about",
                  render: (r: any) =>
                    (r.lineage || [])
                      .map((l: any) => titleCase(String(l.op || l.type || "").replace(/_/g, " ")))
                      .filter(Boolean)
                      .slice(-3)
                      .join(" → "),
                },
                { key: "w", head: "Saved", render: (r: any) => fmtDateTime(r.created_at) },
                {
                  key: "f",
                  head: "Fingerprint",
                  render: (r: any) => <span className="mono small">{String(r.fingerprint).slice(0, 10)}</span>,
                },
              ]}
            />
          )}
        </AsyncView>
      </Card>
    </div>
  );
}

function Access() {
  const { ds, reload } = useDataset();
  const { can } = useSession();
  const toast = useToast();
  const confirm = useConfirm();
  const shares = useAsync(() => api.get<any[]>(`/ana/datasets/${ds.id}/shares`), [ds.id]);
  const users = useAsync(() => api.get<any[]>("/admin/users"), [], can("platform.read"));
  const [uid, setUid] = useState("");
  const [role, setRole] = useState("viewer");
  const share = useAction(
    async () => {
      await api.post(`/ana/datasets/${ds.id}/shares`, { user_id: uid, role });
      toast.ok("Shared");
      setUid("");
      shares.reload();
    },
    { onError: toast.fail },
  );
  const unshare = useAction(
    async (s: any) => {
      if (
        !(await confirm({
          title: `Stop sharing with ${s.name || "this person"}?`,
          confirm: "Stop sharing",
          danger: true,
        }))
      )
        return;
      await api.del(`/ana/datasets/${ds.id}/shares/${s.user_id}`);
      shares.reload();
    },
    { onError: toast.fail },
  );
  const owner = ds.role === "owner";
  return (
    <div className="grid g2" style={{ alignItems: "start" }}>
      <Card title="Who can see this dataset">
        <AsyncView state={shares}>
          {(rows) =>
            rows.length ? (
              <Table
                compact
                rows={rows}
                rowKey={(r: any) => r.user_id}
                cols={[
                  { key: "n", head: "Person", render: (r: any) => <b>{r.name || r.display_name || r.user_id}</b> },
                  {
                    key: "r",
                    head: "Can",
                    render: (r: any) => (r.role === "editor" ? "Edit and clean" : "View and analyse"),
                  },
                  {
                    key: "x",
                    head: "",
                    render: (r: any) =>
                      owner ? (
                        <Button size="xs" variant="ghost" onClick={() => unshare.run(r)}>
                          Remove
                        </Button>
                      ) : null,
                  },
                ]}
              />
            ) : (
              <Empty title="Only you" />
            )
          }
        </AsyncView>
        {owner && (
          <div className="row mt" style={{ alignItems: "flex-end" }}>
            {users.data ? (
              <Select
                label="Share with"
                placeholder="Choose a person"
                value={uid}
                onChange={setUid}
                options={users.data.map((u: any) => ({ value: u.id, label: u.display_name || u.email }))}
              />
            ) : (
              <TextInput label="Person's account ID" value={uid} onChange={(e) => setUid(e.target.value)} />
            )}
            <Select
              value={role}
              onChange={setRole}
              options={[
                { value: "viewer", label: "Can view" },
                { value: "editor", label: "Can edit" },
              ]}
            />
            <Button variant="primary" disabled={!uid} loading={share.busy} onClick={() => share.run()}>
              Share
            </Button>
          </div>
        )}
      </Card>
      {owner && <Settings reload={reload} />}
    </div>
  );
}
function Settings({ reload }: { reload: () => void }) {
  const { ds } = useDataset();
  const toast = useToast();
  const confirm = useConfirm();
  const nav = useNavigate();
  const full = useAsync(() => api.get<any>(`/ana/datasets/${ds.id}`), [ds.id]);
  const [f, setF] = useState<any>(null);
  const d = f || full.data;
  const save = useAction(
    async () => {
      await api.patch(`/ana/datasets/${ds.id}`, {
        name: f.name,
        description: f.description,
        classification: f.classification,
        tags: f.tags,
      });
      toast.ok("Saved");
      setF(null);
      reload();
    },
    { onError: toast.fail },
  );
  const del = useAction(
    async () => {
      if (
        !(await confirm({
          title: `Delete “${ds.name}”?`,
          body: "The data, every version, and the analyses saved against it are removed. This cannot be undone.",
          confirm: "Delete dataset",
          danger: true,
        }))
      )
        return;
      await api.del(`/ana/datasets/${ds.id}`);
      toast.ok("Deleted");
      nav("/analysis");
    },
    { onError: toast.fail },
  );
  const csv = useAction(
    async () => {
      const r = await api.blob("GET", `/ana/datasets/${ds.id}/export.csv`);
      saveBlob(r.blob, r.filename || `${ds.name}.csv`);
    },
    { onError: toast.fail },
  );
  return (
    <Card title="Details">
      <AsyncView state={full}>
        {() =>
          d && (
            <div className="col gap">
              <TextInput label="Name" value={d.name} onChange={(e) => setF({ ...d, name: e.target.value })} />
              <TextArea
                label="Description"
                value={d.description || ""}
                onChange={(e) => setF({ ...d, description: e.target.value })}
              />
              <Select
                label="Sensitivity"
                value={d.classification}
                onChange={(v) => setF({ ...d, classification: v })}
                options={CLASSES}
              />
              <TagInput label="Tags" value={d.tags || []} onChange={(t) => setF({ ...d, tags: t })} />
              <div className="row gap-sm">
                <Button variant="primary" disabled={!f} loading={save.busy} onClick={() => save.run()}>
                  Save
                </Button>
                <Button onClick={() => csv.run()}>Download as CSV</Button>
                <Button variant="danger" onClick={() => del.run()}>
                  Delete
                </Button>
              </div>
            </div>
          )
        }
      </AsyncView>
    </Card>
  );
}

function Docs() {
  const { ds } = useDataset();
  const toast = useToast();
  const docs = useAsync(() => api.get<any>(`/ana/datasets/${ds.id}/documentation`), [ds.id]);
  const [d, setD] = useState<any>(null);
  const [gen, setGen] = useState<any>(null);
  const cur = d || docs.data || {};
  const set = (k: string, v: any) => setD({ ...cur, [k]: v });
  const save = useAction(
    async () => {
      await api.put(`/ana/datasets/${ds.id}/documentation`, {
        descriptions: cur.descriptions || {},
        units: cur.units || {},
        owner: cur.owner || undefined,
        purpose: cur.purpose || undefined,
      });
      toast.ok("Saved");
      setD(null);
      docs.reload();
    },
    { onError: toast.fail },
  );
  const make = useAction(async () => setGen(await api.post(`/ana/datasets/${ds.id}/document`, {})), {
    onError: toast.fail,
  });
  const readme = useAction(
    async () =>
      saveText(await api.text("GET", `/ana/datasets/${ds.id}/readme.md`), `${ds.name}-readme.md`, "text/markdown"),
    { onError: toast.fail },
  );
  return (
    <div className="col gap-lg">
      <Card
        title="Describe your data"
        sub="Say what each column means and where the data came from, so that others can use it correctly."
      >
        <AsyncView state={docs}>
          {() => (
            <div className="col gap">
              <div className="grid g2">
                <TextInput
                  label="Who looks after this data?"
                  value={cur.owner || ""}
                  onChange={(e) => set("owner", e.target.value)}
                />
                <TextInput
                  label="What is it for?"
                  value={cur.purpose || ""}
                  onChange={(e) => set("purpose", e.target.value)}
                />
              </div>
              <Table
                compact
                rows={ds.schema}
                rowKey={(r: any) => r.name}
                cols={[
                  { key: "n", head: "Column", render: (r: any) => <b>{r.name}</b> },
                  {
                    key: "d",
                    head: "What it means",
                    render: (r: any) => (
                      <TextInput
                        size={1}
                        value={(cur.descriptions || {})[r.name] || ""}
                        onChange={(e) => set("descriptions", { ...(cur.descriptions || {}), [r.name]: e.target.value })}
                      />
                    ),
                  },
                  {
                    key: "u",
                    head: "Unit",
                    render: (r: any) => (
                      <TextInput
                        size={1}
                        value={(cur.units || {})[r.name] || ""}
                        onChange={(e) => set("units", { ...(cur.units || {}), [r.name]: e.target.value })}
                        style={{ width: 100 }}
                      />
                    ),
                  },
                ]}
              />
              <div>
                <Button variant="primary" disabled={!d} loading={save.busy} onClick={() => save.run()}>
                  Save
                </Button>
              </div>
            </div>
          )}
        </AsyncView>
      </Card>
      <Card
        title="Data dictionary and README"
        sub="Creates a written description of the dataset, including a screen for columns that may hold personal information."
        actions={
          <div className="row gap-sm">
            <Button size="xs" loading={make.busy} onClick={() => make.run()}>
              Generate
            </Button>
            <Button size="xs" onClick={() => readme.run()}>
              Download README
            </Button>
          </div>
        }
      >
        {gen ? <ResultView data={gen} /> : <span className="muted">Not generated yet.</span>}
      </Card>
    </div>
  );
}

export default function DatasetView() {
  const { id = "" } = useParams();
  const [tab, setTab] = usePersisted(`ana.tab`, "overview");
  const q = useAsync(() => api.get<any>(`/ana/datasets/${id}`), [id]);
  useTitle(q.data?.name || "Dataset");
  return (
    <div className="page">
      <AsyncView state={q}>
        {(d) => {
          const ds: DS = {
            id: d.id,
            name: d.name,
            version: d.version,
            rows: d.rows,
            columns: d.columns,
            schema: d.schema,
            role: d.role,
          };
          const canEdit = d.role !== "viewer";
          return (
            <DatasetCtx.Provider value={{ ds, reload: q.reload }}>
              <PageHead
                eyebrow="Analysis"
                title={d.name}
                lead={
                  d.description ||
                  `${fmtNum(d.rows, 0)} rows, ${d.columns} columns, from ${d.source_filename || "a table"}`
                }
                actions={
                  <div className="row gap-sm">
                    <Badge>{titleCase(d.classification)}</Badge>
                    <Link to="/analysis" className="btn ghost">
                      All datasets
                    </Link>
                  </div>
                }
              />
              {d.read_report?.warnings?.length > 0 && (
                <Alert kind="warn" title="The file needed some tidying when it was read">
                  <ul style={{ margin: 0, paddingLeft: 18 }}>
                    {d.read_report.warnings.map((w: string, i: number) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                </Alert>
              )}
              <Tabs
                value={tab}
                onChange={setTab}
                tabs={[
                  { id: "overview", label: "Overview" },
                  { id: "auto", label: "Analyse for me" },
                  { id: "describe", label: "Describe" },
                  { id: "quality", label: "Quality" },
                  { id: "patterns", label: "Patterns" },
                  { id: "trends", label: "Trends" },
                  { id: "compare", label: "Compare" },
                  { id: "tests", label: "Statistics" },
                  { id: "charts", label: "Charts" },
                  { id: "ask", label: "Ask & query" },
                  { id: "clean", label: "Clean & reshape", hidden: !canEdit },
                  { id: "formulas", label: "Formulas" },
                  { id: "kpi", label: "Indicators" },
                  { id: "finance", label: "Finance" },
                  { id: "academic", label: "Academic" },
                  { id: "inst", label: "Institution" },
                  { id: "insights", label: "Insights" },
                  { id: "reports", label: "Reports" },
                  { id: "history", label: "History" },
                  { id: "docs", label: "Documentation" },
                  { id: "access", label: "Access & settings" },
                ]}
              />
              <div className="mt-lg">
                {tab === "overview" && <Overview />}
                {tab === "auto" && <Auto />}
                {tab === "describe" && <Describe />}
                {tab === "quality" && <Quality />}
                {tab === "patterns" && <Patterns />}
                {tab === "trends" && <Trends />}
                {tab === "compare" && <Compare />}
                {tab === "tests" && <Tests />}
                {tab === "charts" && <Charts />}
                {tab === "ask" && <Ask />}
                {tab === "clean" && <Transform />}
                {tab === "formulas" && <Formulas />}
                {tab === "kpi" && <Indicators />}
                {tab === "finance" && <Finance />}
                {tab === "academic" && <Academic />}
                {tab === "inst" && <Institution />}
                {tab === "insights" && <Insights />}
                {tab === "reports" && <Reports />}
                {tab === "history" && <History />}
                {tab === "docs" && <Docs />}
                {tab === "access" && <Access />}
              </div>
            </DatasetCtx.Provider>
          );
        }}
      </AsyncView>
    </div>
  );
}
export { fmtBytes, Details };
