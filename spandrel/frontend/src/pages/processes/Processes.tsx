import { useState } from "react";
import { api } from "../../api/client";
import { useAction, useAsync } from "../../lib/hooks";
import { useSession } from "../../state/session";
import { Alert, AsyncView, Button, Card, useConfirm } from "../../ui/kit";

const STEP_ROLES = ["requester", "trainer", "staff", "registrar", "admin"];
const START_ROLES = ["student", "trainer", "staff", "registrar", "admin"];
type Step = { title: string; role: string; days: string };

export default function Processes() {
  const confirm = useConfirm();
  const { can } = useSession();
  const procs = useAsync<any>(() => api.get("/ins/processes"), []);
  const pending = useAsync<any>(() => (can("ins.approve") ? api.get("/ins/records/pending") : Promise.resolve({ pending: [] })), []);
  const [key, setKey] = useState(""), [name, setName] = useState(""), [starters, setStarters] = useState<string[]>(["student"]);
  const [steps, setSteps] = useState<Step[]>([{ title: "", role: "staff", days: "2" }]);
  const act = useAction(async (fn: () => Promise<unknown>) => fn());
  const patch = (i: number, p: Partial<Step>) => setSteps(steps.map((s, n) => (n === i ? { ...s, ...p } : s)));
  const ok = /^[a-z][a-z0-9_]{1,30}$/.test(key) && name.trim().length >= 3 && starters.length > 0 && steps.every((s) => s.title.trim().length >= 3);
  const waiting = (pending.data?.pending || []).filter((p: any) => p.kind === "process");
  return (
    <>
      {act.error && <Alert kind="bad">{act.error}</Alert>}
      <Card title="Request types" sub="The kinds of request people can start, and who handles each step.">
        <AsyncView state={procs}>{(d: any) => d.processes.length === 0 ? <p>No request types are live yet.</p> : d.processes.map((p: any) => <p key={p.key}><b>{p.name}</b> ({p.key}), {p.steps?.length ?? "?"} steps</p>)}</AsyncView>
      </Card>
      <Card title="Waiting for approval" sub="A different person from the one who wrote it must approve.">
        {!can("ins.approve") ? <p>Only an approver can see and approve these.</p> : waiting.length === 0 ? <p>Nothing is waiting.</p> : waiting.map((p: any) => (
          <p key={p.rkey}><b>{p.title || p.rkey}</b>{" "}
            {p.own ? "You wrote this, so someone else has to approve it." : <Button onClick={async () => { if (await confirm({ title: `Approve "${p.title || p.rkey}"? It goes live straight away.`, confirm: "Yes, approve" })) act.run(async () => { await api.post(`/ins/records/process/${p.rkey}/approve`, { version: p.version }); pending.reload(); procs.reload(); }); }}>Approve</Button>}</p>
        ))}
      </Card>
      <Card title="New request type" sub="Steps run in the order listed. Editing a live one is not offered here.">
        <label>Short code (lower-case letters, digits, underscores)<input className="input" value={key} onChange={(e) => setKey(e.target.value)} /></label>
        <label>Name<input className="input" value={name} onChange={(e) => setName(e.target.value)} /></label>
        <p>Who can start it</p>
        {START_ROLES.map((r) => <label key={r}><input type="checkbox" checked={starters.includes(r)} onChange={(e) => setStarters(e.target.checked ? [...starters, r] : starters.filter((x) => x !== r))} /> {r}</label>)}
        {steps.map((s, i) => (
          <div key={i}>
            <label>Step {i + 1} title<input className="input" value={s.title} onChange={(e) => patch(i, { title: e.target.value })} /></label>
            <label>Done by<select className="input" value={s.role} onChange={(e) => patch(i, { role: e.target.value })}>{STEP_ROLES.map((r) => <option key={r}>{r}</option>)}</select></label>
            <label>Days allowed<input className="input" type="number" min={1} value={s.days} onChange={(e) => patch(i, { days: e.target.value })} /></label>
            {steps.length > 1 && <Button onClick={() => setSteps(steps.filter((_, n) => n !== i))}>Remove step</Button>}
          </div>
        ))}
        <Button onClick={() => setSteps([...steps, { title: "", role: "staff", days: "2" }])}>Add a step</Button>
        <Button disabled={!ok} onClick={() => act.run(async () => {
          const ks = steps.map((_, i) => `step${i + 1}`);
          const data = { name, roles_can_start: starters, start_fields: [], steps: steps.map((s, i) => ({ key: ks[i], title: s.title, role: s.role, sla_days: Number(s.days) || 2, next: [{ goto: ks[i + 1] || "end" }] })) };
          await api.put(`/ins/records/process/${key}`, { data, title: name, submit: true });
          setKey(""); setName(""); setSteps([{ title: "", role: "staff", days: "2" }]); pending.reload();
        })}>Send for approval</Button>
      </Card>
    </>
  );
}
