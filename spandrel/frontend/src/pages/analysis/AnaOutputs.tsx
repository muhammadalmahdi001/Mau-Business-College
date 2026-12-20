import { useState } from "react";
import { api } from "../../api/client";
import { useAction, useAsync } from "../../lib/hooks";
import { fmtDateTime, fmtMs, saveBlob, titleCase } from "../../lib/format";
import { useToast } from "../../state/toast";
import {
  Alert,
  AsyncView,
  Badge,
  Button,
  Card,
  Check,
  Empty,
  Segmented,
  Select,
  Table,
  TextInput,
  useConfirm,
} from "../../ui/kit";
import { ResultView } from "../../ui/ResultView";
import { Outcome, kindLabel, useDataset, useRunner } from "./AnaRun";

/* ───── Insights ───── */
export function Insights() {
  const ins = useRunner("insights", "/insights");
  const rec = useRunner("recommendations", "/recommendations");
  const [part, setPart] = useState("insights");
  const r = part === "insights" ? ins : rec;
  return (
    <div className="col gap-lg">
      <Segmented
        value={part}
        onChange={setPart}
        options={[
          { value: "insights", label: "What stands out" },
          { value: "recommendations", label: "What to do about it" },
        ]}
      />
      <Card
        title={part === "insights" ? "What stands out in this data?" : "Recommended next steps"}
        sub={
          part === "insights"
            ? "The most important findings, each with the evidence behind it and how confident the platform is."
            : "Concrete actions drawn from the findings, ranked by how much they matter."
        }
        actions={
          <Button variant="primary" loading={r.busy} onClick={() => r.run({})}>
            {r.out ? "Run again" : "Find out"}
          </Button>
        }
      >
        {!r.out && (
          <div className="muted">
            Runs the quality, summary and relationship checks first, so the findings reflect the whole dataset.
          </div>
        )}
      </Card>
      {r.out && <Outcome out={r.out} title={part === "insights" ? "Findings" : "Recommendations"} />}
    </div>
  );
}

/* ───── Reports ───── */
export function Reports() {
  const { ds } = useDataset();
  const toast = useToast();
  const runs = useAsync(() => api.get<any[]>("/ana/runs", { dataset_id: ds.id, limit: 100 }), [ds.id]);
  const reports = useAsync(() => api.get<any[]>("/ana/reports", { dataset_id: ds.id }), [ds.id]);
  const [title, setTitle] = useState(`${ds.name}: analysis report`);
  const [fmt, setFmt] = useState("docx");
  const [sel, setSel] = useState<string[]>([]);
  const [polish, setPolish] = useState(false);
  const [quick, setQuick] = useState(["quality", "describe", "insights", "recommendations"]);
  const build = useAction(
    async () => {
      await api.post("/ana/reports", { title, run_ids: sel, format: fmt, polish });
      toast.ok("Report built");
      setSel([]);
      reports.reload();
    },
    { onError: toast.fail },
  );
  const one = useAction(
    async () => {
      await api.post(`/ana/datasets/${ds.id}/report`, { title, kinds: quick, format: fmt });
      toast.ok("Report built");
      reports.reload();
      runs.reload();
    },
    { onError: toast.fail },
  );
  const dl = useAction(
    async (r: any) => {
      const x = await api.blob("GET", `/ana/reports/${r.id}`);
      saveBlob(x.blob, x.filename || `${r.title}.${r.format}`);
    },
    { onError: toast.fail },
  );
  const FMT = [
    { value: "docx", label: "Word document" },
    { value: "pdf", label: "PDF" },
    { value: "html", label: "Web page" },
    { value: "md", label: "Plain text (Markdown)" },
  ];
  const KINDS = [
    ["quality", "Data quality"],
    ["describe", "Summary of every column"],
    ["missing", "Missing values"],
    ["outliers", "Unusual values"],
    ["patterns", "Patterns"],
    ["insights", "Key findings"],
    ["recommendations", "Recommendations"],
  ];
  return (
    <div className="col gap-lg">
      <div className="grid g2" style={{ alignItems: "start" }}>
        <Card
          title="Quick report"
          sub="Runs the checks you choose on the current data and writes the report in one step."
        >
          <div className="col gap">
            <TextInput label="Title" value={title} onChange={(e) => setTitle(e.target.value)} />
            <Select label="Format" value={fmt} onChange={setFmt} options={FMT} />
            <div className="col gap-sm">
              {KINDS.map(([k, l]) => (
                <Check
                  key={k}
                  checked={quick.includes(k)}
                  onChange={(v) => setQuick(v ? [...quick, k] : quick.filter((x) => x !== k))}
                >
                  {l}
                </Check>
              ))}
            </div>
            <div>
              <Button
                variant="primary"
                loading={one.busy}
                disabled={title.trim().length < 3 || !quick.length}
                onClick={() => one.run()}
              >
                Create report
              </Button>
            </div>
          </div>
        </Card>
        <Card title="Report from earlier analyses" sub="Tick the analyses you have run to include in one document.">
          <AsyncView state={runs}>
            {(rows) =>
              rows.length ? (
                <div className="col gap">
                  <div className="col gap-sm" style={{ maxHeight: 260, overflow: "auto" }}>
                    {rows.map((r) => (
                      <Check
                        key={r.id}
                        checked={sel.includes(r.id)}
                        onChange={(v) => setSel(v ? [...sel, r.id] : sel.filter((x) => x !== r.id))}
                      >
                        {r.label || kindLabel(r.kind)}{" "}
                        <span className="muted small">· {fmtDateTime(r.created_at)}</span>
                      </Check>
                    ))}
                  </div>
                  <Check checked={polish} onChange={setPolish}>
                    Let the AI tidy the wording (numbers are verified)
                  </Check>
                  <div>
                    <Button
                      variant="primary"
                      loading={build.busy}
                      disabled={!sel.length || title.trim().length < 3}
                      onClick={() => build.run()}
                    >
                      Build report ({sel.length})
                    </Button>
                  </div>
                </div>
              ) : (
                <Empty title="No analyses yet">Run something from the other tabs first.</Empty>
              )
            }
          </AsyncView>
        </Card>
      </div>
      <Card title="Reports for this dataset">
        <AsyncView state={reports}>
          {(rows) => (
            <Table
              rows={rows}
              rowKey={(r: any) => r.id}
              empty="No reports yet."
              cols={[
                { key: "t", head: "Report", render: (r: any) => <b>{r.title}</b> },
                {
                  key: "f",
                  head: "Format",
                  render: (r: any) =>
                    (({ docx: "Word", pdf: "PDF", html: "Web page", md: "Text" }) as any)[r.format] || r.format,
                },
                { key: "w", head: "Created", render: (r: any) => fmtDateTime(r.created_at) },
                {
                  key: "x",
                  head: "",
                  render: (r: any) => (
                    <Button size="xs" loading={dl.busy} onClick={() => dl.run(r)}>
                      Download
                    </Button>
                  ),
                },
              ]}
            />
          )}
        </AsyncView>
      </Card>
    </div>
  );
}

/* ───── History and reproducibility ───── */
export function History() {
  const { ds } = useDataset();
  const toast = useToast();
  const confirm = useConfirm();
  const runs = useAsync(() => api.get<any[]>("/ana/runs", { dataset_id: ds.id, limit: 100 }), [ds.id]);
  const [open, setOpen] = useState<any>(null);
  const [ver, setVer] = useState<Record<string, any>>({});
  const [pair, setPair] = useState<string[]>([]);
  const [cmp, setCmp] = useState<any>(null);
  const [sel, setSel] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const view = useAction(async (id: string) => setOpen(await api.get(`/ana/runs/${id}`)), { onError: toast.fail });
  const verify = useAction(
    async (id: string) => setVer({ ...ver, [id]: await api.post(`/ana/runs/${id}/verify`, {}) }),
    { onError: toast.fail },
  );
  const del = useAction(
    async (id: string) => {
      if (!(await confirm({ title: "Delete this saved analysis?", confirm: "Delete", danger: true }))) return;
      await api.del(`/ana/runs/${id}`);
      setOpen(null);
      runs.reload();
    },
    { onError: toast.fail },
  );
  const compare = useAction(
    async () => setCmp(await api.post("/ana/runs/compare", { run_a: pair[0], run_b: pair[1] })),
    { onError: toast.fail },
  );
  const bundle = useAction(
    async () => {
      const r = await api.blob("POST", `/ana/datasets/${ds.id}/bundle`, {
        run_ids: sel,
        title: `${ds.name} analysis`,
        note,
      });
      saveBlob(r.blob, r.filename || "analysis-bundle.zip");
    },
    { onError: toast.fail },
  );
  const togglePair = (id: string) =>
    setPair(pair.includes(id) ? pair.filter((x) => x !== id) : [...pair, id].slice(-2));
  return (
    <div className="col gap-lg">
      <Alert kind="info" title="Every analysis is saved with the exact version of the data it ran on">
        Anyone can re-run it later and confirm they get the same answer. You can also download a package that proves it.
      </Alert>
      <Card
        title="Saved analyses"
        actions={
          <div className="row gap-sm">
            {pair.length === 2 && (
              <Button size="xs" loading={compare.busy} onClick={() => compare.run()}>
                Compare the two selected
              </Button>
            )}
            {sel.length > 0 && (
              <Button size="xs" variant="primary" loading={bundle.busy} onClick={() => bundle.run()}>
                Download proof package ({sel.length})
              </Button>
            )}
          </div>
        }
      >
        <AsyncView state={runs}>
          {(rows) => (
            <Table
              compact
              rows={rows}
              rowKey={(r: any) => r.id}
              empty="Nothing saved yet."
              cols={[
                {
                  key: "s",
                  head: "",
                  render: (r: any) => (
                    <Check
                      checked={sel.includes(r.id)}
                      onChange={(v) => setSel(v ? [...sel, r.id] : sel.filter((x) => x !== r.id))}
                    >
                      {""}
                    </Check>
                  ),
                },
                {
                  key: "k",
                  head: "Analysis",
                  render: (r: any) => (
                    <>
                      <b>{r.label || kindLabel(r.kind)}</b>
                      <div className="muted small">
                        {kindLabel(r.kind)} · version {r.dataset_version ?? r.version}
                      </div>
                    </>
                  ),
                },
                { key: "w", head: "Run", render: (r: any) => fmtDateTime(r.created_at) },
                {
                  key: "d",
                  head: "Time",
                  num: true,
                  render: (r: any) => (r.duration_ms != null ? fmtMs(r.duration_ms) : ""),
                },
                {
                  key: "v",
                  head: "Check",
                  render: (r: any) =>
                    ver[r.id] ? (
                      ver[r.id].reproduced || ver[r.id].match || ver[r.id].ok ? (
                        <Badge kind="ok">Same answer</Badge>
                      ) : (
                        <Badge kind="bad">Different answer</Badge>
                      )
                    ) : (
                      <Button size="xs" loading={verify.busy} onClick={() => verify.run(r.id)}>
                        Re-run and check
                      </Button>
                    ),
                },
                {
                  key: "c",
                  head: "Compare",
                  render: (r: any) => (
                    <Check checked={pair.includes(r.id)} onChange={() => togglePair(r.id)}>
                      {""}
                    </Check>
                  ),
                },
                {
                  key: "x",
                  head: "",
                  render: (r: any) => (
                    <div className="row gap-sm">
                      <Button size="xs" onClick={() => view.run(r.id)}>
                        Open
                      </Button>
                      <Button size="xs" variant="ghost" onClick={() => del.run(r.id)}>
                        Delete
                      </Button>
                    </div>
                  ),
                },
              ]}
            />
          )}
        </AsyncView>
        {sel.length > 0 && (
          <div className="mt">
            <TextInput label="Note to include in the package" value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
        )}
      </Card>
      {cmp && (
        <Card
          title="Difference between the two"
          actions={
            <Button size="xs" variant="ghost" onClick={() => setCmp(null)}>
              Close
            </Button>
          }
        >
          <ResultView data={cmp} />
        </Card>
      )}
      {open && (
        <Card
          title={open.label || kindLabel(open.kind)}
          actions={
            <Button size="xs" variant="ghost" onClick={() => setOpen(null)}>
              Close
            </Button>
          }
        >
          <ResultView data={open.result || open} />
        </Card>
      )}
    </div>
  );
}
export { Select, Segmented, titleCase };
