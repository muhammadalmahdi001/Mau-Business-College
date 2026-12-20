import { useState } from "react";
import { api } from "../../api/client";
import { useAction, useAsync } from "../../lib/hooks";
import { Alert, AsyncView, Button, Card, useConfirm } from "../../ui/kit";

const WORDS: Record<string, string> = { create: "New", update: "Changed", unchanged: "No change", error: "Problem" };

export default function Imports() {
  const confirm = useConfirm();
  const kinds = useAsync<any>(() => api.get("/ins/import/kinds"), []);
  const [kind, setKind] = useState("");
  const [csv, setCsv] = useState("");
  const [submit, setSubmit] = useState(true);
  const [skip, setSkip] = useState(false);
  const [plan, setPlan] = useState<any>(null);
  const [outcome, setOutcome] = useState<any>(null);
  const [template, setTemplate] = useState<any>(null);
  const act = useAction(async (fn: () => Promise<unknown>) => fn());
  const reset = () => { setPlan(null); setOutcome(null); };
  const errors = plan?.counts.error || 0;
  const changes = plan ? plan.counts.create + plan.counts.update : 0;
  return (
    <Card title="Import records" sub="Add or update many records from a spreadsheet saved as CSV. Nothing changes until you have seen the preview.">
      {act.error && <Alert kind="bad">{act.error}</Alert>}
      {kinds.error && <Alert kind="bad">{kinds.error}</Alert>}
      <AsyncView state={kinds}>{(d: any) => (
        <label>What are you importing?<select className="input" value={kind} onChange={(e) => { setKind(e.target.value); setTemplate(null); reset(); }}>
          <option value="">Choose one</option>
          {d.kinds.map((k: string) => <option key={k} value={k}>{k.replace(/_/g, " ")}</option>)}
        </select></label>
      )}</AsyncView>
      {kind && (
        <>
          <Button onClick={() => act.run(async () => setTemplate(await api.get(`/ins/import/template/${kind}`)))}>Show an example</Button>
          {template && <Alert title="Example">{template.notes}<pre style={{ overflowX: "auto" }}>{template.csv}</pre></Alert>}
          <label>Choose a CSV file<input type="file" accept=".csv,text/csv" onChange={async (e) => { const f = e.target.files?.[0]; if (f) { setCsv(await f.text()); reset(); } }} /></label>
          <label>Or paste the rows here<textarea className="input" rows={6} value={csv} onChange={(e) => { setCsv(e.target.value); reset(); }} /></label>
          <Button disabled={csv.trim().length < 5} onClick={() => { reset(); act.run(async () => setPlan(await api.post(`/ins/import/${kind}/plan`, { csv }))); }}>Preview</Button>
        </>
      )}
      {plan && (
        <>
          <p>{plan.rows} rows: {Object.entries(plan.counts).map(([k, v]) => `${v} ${WORDS[k]?.toLowerCase() || k}`).join(", ")}.</p>
          {plan.columns_not_recognised?.length > 0 && <Alert kind="warn">These columns will be ignored: {plan.columns_not_recognised.join(", ")}</Alert>}
          <ul>{plan.results.slice(0, 100).map((r: any) => <li key={r.row}>Row {r.row}, {r.key || "no name"}: {WORDS[r.action] || r.action}{r.error ? `. ${r.error}` : ""}</li>)}</ul>
          {plan.results.length > 100 && <p>Only the first 100 rows are listed.</p>}
          <label><input type="checkbox" checked={submit} onChange={(e) => setSubmit(e.target.checked)} /> Send for approval by another person</label>
          {errors > 0 && <label><input type="checkbox" checked={skip} onChange={(e) => setSkip(e.target.checked)} /> Leave out the {errors} rows with problems</label>}
          {errors > 0 && !skip && <p>Fix the problem rows, or choose to leave them out, before importing.</p>}
          <Button disabled={!changes || (errors > 0 && !skip)} onClick={async () => {
            if (await confirm({ title: `Import ${changes} records?`, confirm: "Yes, import" })) act.run(async () => {
              const r = await api.post<any>(`/ins/import/${kind}/apply`, { csv, submit, skip_errors: skip });
              setOutcome(r); setPlan(null);
            });
          }}>Import</Button>
        </>
      )}
      {outcome && (outcome.applied
        ? <Alert kind={outcome.failed.length ? "warn" : undefined}>Saved {outcome.written.length} records{submit ? " and sent them for approval" : " as drafts"}.{outcome.failed.map((f: any) => <div key={f.row}>Row {f.row}: {f.error}</div>)}</Alert>
        : <Alert kind="warn">{outcome.reason}</Alert>)}
    </Card>
  );
}
