import { useState } from "react";
import { api } from "../../api/client";
import { useAction, useAsync } from "../../lib/hooks";
import { useSession } from "../../state/session";
import { Alert, AsyncView, Button, Card, useConfirm } from "../../ui/kit";

const slug = (s: string, used: Set<string>) => { let k = s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 30) || "x"; while (used.has(k)) k += "_"; used.add(k); return k; };
const lines = (t: string) => t.split("\n").map((l) => l.trim()).filter(Boolean);

export default function Decisions() {
  const confirm = useConfirm();
  const list = useAsync<any>(() => api.get("/ins/decisions"), []);
  const [open, setOpen] = useState<string | null>(null);
  const [title, setTitle] = useState(""), [question, setQuestion] = useState(""), [opts, setOpts] = useState(""), [crits, setCrits] = useState("");
  const [scores, setScores] = useState<Record<string, string>>({});
  const act = useAction(async (fn: () => Promise<unknown>) => fn());
  const ou = new Set<string>(), cu = new Set<string>();
  const O = lines(opts).map((n) => ({ key: slug(n, ou), name: n }));
  const C = lines(crits).map((l) => { const [n, w] = l.split(":"); return { key: slug(n, cu), name: n.trim(), weight: Number(w) || 1 }; });
  const complete = O.length >= 2 && C.length >= 1 && O.every((o) => C.every((c) => scores[`${o.key}.${c.key}`] !== undefined && scores[`${o.key}.${c.key}`] !== "" && !isNaN(Number(scores[`${o.key}.${c.key}`]))));
  return (
    <>
      {act.error && <Alert kind="bad">{act.error}</Alert>}
      <Card title="Decisions" sub="Compare options on what matters, then record what was decided and why.">
        <AsyncView state={list}>{(d: any) => d.decisions.length === 0 ? <p>No decisions yet.</p> : d.decisions.map((x: any) => (
          <p key={x.id}><b>{x.title}</b> ({x.status}) <Button onClick={() => setOpen(x.id)}>Open</Button></p>
        ))}</AsyncView>
      </Card>
      {open && <One id={open} close={() => { setOpen(null); list.reload(); }} />}
      <Card title="New decision">
        <label>Short title<input className="input" value={title} onChange={(e) => setTitle(e.target.value)} /></label>
        <label>The question<input className="input" value={question} onChange={(e) => setQuestion(e.target.value)} /></label>
        <label>Options, one per line<textarea className="input" rows={3} value={opts} onChange={(e) => setOpts(e.target.value)} /></label>
        <label>What matters, one per line as name:importance (for example Cost:3)<textarea className="input" rows={3} value={crits} onChange={(e) => setCrits(e.target.value)} /></label>
        {O.length >= 2 && C.length > 0 && <p>Score each option for each thing that matters. Higher is better.</p>}
        {O.length >= 2 && O.map((o) => C.map((c) => (
          <label key={o.key + c.key}>{o.name} on {c.name}<input className="input" type="number" value={scores[`${o.key}.${c.key}`] ?? ""} onChange={(e) => setScores({ ...scores, [`${o.key}.${c.key}`]: e.target.value })} /></label>
        )))}
        <Button disabled={title.trim().length < 3 || question.trim().length < 5 || !complete} onClick={() => act.run(async () => {
          const sc: any = {}; O.forEach((o) => { sc[o.key] = {}; C.forEach((c) => { sc[o.key][c.key] = Number(scores[`${o.key}.${c.key}`]); }); });
          const r = await api.post<any>("/ins/decisions", { title, question, brief: { options: O, criteria: C, scores: sc } });
          setTitle(""); setQuestion(""); setOpts(""); setCrits(""); setScores({}); list.reload(); setOpen(r.id);
        })}>Save decision</Button>
      </Card>
    </>
  );
}

function One({ id, close }: { id: string; close: () => void }) {
  const confirm = useConfirm();
  const { me } = useSession();
  const d = useAsync<any>(() => api.get(`/ins/decisions/${id}`), [id]);
  const [choice, setChoice] = useState(""), [why, setWhy] = useState("");
  const act = useAction(async (fn: () => Promise<unknown>) => fn());
  const x = d.data, a = x?.analysis && x.analysis.ranking ? x.analysis : null;
  const mine = !!x && x.owner_id === me?.user_id;
  const closed = x && (x.status === "decided" || x.status === "withdrawn");
  return (
    <Card title={x?.title || "Decision"} sub={x?.question}>
      {act.error && <Alert kind="bad">{act.error}</Alert>}
      {d.error && <Alert kind="bad">{d.error}</Alert>}
      {x && <p>Status: {x.status}.{x.decision ? ` Decided: ${x.brief.options.find((o: any) => o.key === x.decision)?.name || x.decision}.` : ""}{x.rationale ? ` Reason: ${x.rationale}` : ""}</p>}
      {x && !closed && <Button onClick={() => act.run(async () => { await api.post(`/ins/decisions/${id}/analyse`, {}); d.reload(); })}>{a ? "Work it out again" : "Work it out"}</Button>}
      {a && (
        <>
          <p>{a.recommendation?.advisory}</p>
          <ol>{a.ranking.map((r: any) => <li key={r.option}>{r.name}: first in {Math.round(r.probability_first * 100)}% of trials</li>)}</ol>
          {a.dominated.map((p: any) => <p key={p.dominated}>{p.dominant} is at least as good as {p.dominated} on everything.</p>)}
          {a.readiness?.issues.map((i: any, n: number) => <Alert key={n} kind="warn">{i.message}</Alert>)}
        </>
      )}
      {x && !closed && a && (
        <>
          <label>Chosen option<select className="input" value={choice} onChange={(e) => setChoice(e.target.value)}>
            <option value="">Choose one</option>{x.brief.options.map((o: any) => <option key={o.key} value={o.key}>{o.name}</option>)}</select></label>
          <label>Why (at least 20 characters)<textarea className="input" rows={3} value={why} onChange={(e) => setWhy(e.target.value)} /></label>
          {mine && <p>You started this decision, so someone else has to record it.</p>}
          <Button disabled={mine || !choice || why.trim().length < 20} onClick={async () => { if (await confirm({ title: "Record this decision?", confirm: "Yes, record" })) act.run(async () => { await api.post(`/ins/decisions/${id}/decide`, { option: choice, rationale: why }); d.reload(); }); }}>Record decision</Button>
        </>
      )}
      {x && !closed && !a && <p>Work it out first. You can record a decision after that.</p>}
      {x && !closed && <Button onClick={async () => { const r = await confirm({ title: "Withdraw this decision?", input: { label: "Reason (at least 5 characters)", required: true }, confirm: "Withdraw", danger: true }); if (typeof r === "string" && r.trim().length >= 5) act.run(async () => { await api.post(`/ins/decisions/${id}/withdraw`, { reason: r }); d.reload(); }); }}>Withdraw</Button>}
      <Button onClick={close}>Close</Button>
    </Card>
  );
}
