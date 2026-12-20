import { useState } from "react";
import { api } from "../../api/client";
import { useAction, useAsync } from "../../lib/hooks";
import { useSession } from "../../state/session";
import { Alert, AsyncView, Button, Card, useConfirm } from "../../ui/kit";

export function Teams({ openRun }: { openRun: (id: string) => void }) {
  const { can } = useSession();
  const confirm = useConfirm();
  const teams = useAsync<any>(() => api.get("/agt/teams"), []);
  const agents = useAsync<any>(() => api.get("/agt/agents"), []);
  const [name, setName] = useState("");
  const [strategy, setStrategy] = useState("pipeline");
  const [members, setMembers] = useState<string[]>([]);
  const [goal, setGoal] = useState("");
  const act = useAction(async (fn: () => Promise<unknown>) => fn());
  return (
    <Card title="Teams" sub="Several agents working on one goal.">
      {act.error && <Alert kind="bad">{act.error}</Alert>}
      <label>Goal to give a team<input className="input" value={goal} onChange={(e) => setGoal(e.target.value)} /></label>
      <AsyncView state={teams}>{(d: any) => (
        <>{d.teams.length === 0 && <p>No teams yet.</p>}
          {d.teams.map((t: any) => (
            <p key={t.id}><b>{t.name}</b>: {t.members.join(", ")}{" "}
              <Button disabled={goal.trim().length < 3} onClick={async () => { if (await confirm({ title: `Run ${t.name} now?`, confirm: "Yes, run" })) act.run(async () => openRun((await api.post<any>(`/agt/teams/${t.id}/run`, { goal })).id)); }}>Run team</Button></p>
          ))}</>
      )}</AsyncView>
      {can("agt.build") && (
        <>
          <h4>New team</h4>
          <label>Team name<input className="input" value={name} onChange={(e) => setName(e.target.value)} /></label>
          <label>How they work<select className="input" value={strategy} onChange={(e) => setStrategy(e.target.value)}>
            <option value="pipeline">One after another</option>
            <option value="parallel_review">All at once, then combined</option>
          </select></label>
          <p>Pick 2 to 8 agents, in the order they should work.</p>
          {agents.data?.items.filter((a: any) => a.status === "active").map((a: any) => (
            <label key={a.slug}><input type="checkbox" checked={members.includes(a.slug)} onChange={(e) => setMembers(e.target.checked ? [...members, a.slug] : members.filter((m) => m !== a.slug))} /> {a.name}</label>
          ))}
          <Button disabled={name.trim().length < 3 || members.length < 2 || members.length > 8} onClick={() => act.run(async () => { await api.post("/agt/teams", { name, strategy, members }); setName(""); setMembers([]); teams.reload(); })}>Create team</Button>
        </>
      )}
    </Card>
  );
}

export function Tests() {
  const agents = useAsync<any>(() => api.get("/agt/agents"), []);
  const [agent, setAgent] = useState("");
  const suites = useAsync<any>(() => (agent ? api.get(`/agt/agents/${agent}/evals`) : Promise.resolve(null)), [agent]);
  const [name, setName] = useState("");
  const [lines, setLines] = useState("");
  const [shown, setShown] = useState<{ title: string; runs: any[] } | null>(null);
  const act = useAction(async (fn: () => Promise<unknown>) => fn());
  const cases = lines.split("\n").map((l) => l.split("=>").map((s) => s.trim())).filter((p) => p[0]?.length >= 3 && p[1]).map(([input, value]) => ({ input, checks: [{ type: "contains", value }] }));
  const history = async (s: any) => setShown({ title: s.name, runs: (await api.get<any>(`/agt/evals/${s.id}/history`)).runs });
  return (
    <Card title="Tests" sub="Check that an agent still answers as expected.">
      {act.error && <Alert kind="bad">{act.error}</Alert>}
      <label>Agent<select className="input" value={agent} onChange={(e) => { setAgent(e.target.value); setShown(null); }}>
        <option value="">Choose an agent</option>
        {agents.data?.items.map((a: any) => <option key={a.id} value={a.id}>{a.name}</option>)}
      </select></label>
      {suites.error && <Alert kind="warn">{suites.error}</Alert>}
      {agent && !suites.error && (
        <>
          {suites.data?.suites.map((s: any) => (
            <p key={s.id}><b>{s.name}</b> ({s.cases} cases){" "}
              <Button onClick={() => act.run(async () => { await api.post(`/agt/evals/${s.id}/run`); await history(s); })}>Run tests</Button>
              <Button onClick={() => act.run(() => history(s))}>History</Button></p>
          ))}
          <label>Test set name<input className="input" value={name} onChange={(e) => setName(e.target.value)} /></label>
          <label>One case per line: question =&gt; words the answer must contain<textarea className="input" rows={4} value={lines} onChange={(e) => setLines(e.target.value)} /></label>
          <Button disabled={name.trim().length < 2 || !cases.length} onClick={() => act.run(async () => { await api.post(`/agt/agents/${agent}/evals`, { name, cases }); setName(""); setLines(""); suites.reload(); })}>Save tests</Button>
        </>
      )}
      {shown && <Alert title={`History: ${shown.title}`}>{shown.runs.length === 0 ? "Not run yet." : shown.runs.map((r) => <div key={r.id}>{r.passed} of {r.total} passed</div>)}</Alert>}
    </Card>
  );
}
