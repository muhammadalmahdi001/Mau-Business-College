import { useState } from "react";
import { api } from "../../api/client";
import { useAction, useAsync } from "../../lib/hooks";
import { Alert, AsyncView, Button, Card, useConfirm } from "../../ui/kit";

export default function Cases() {
  const confirm = useConfirm();
  const procs = useAsync<any>(() => api.get("/ins/processes"), []);
  const cases = useAsync<any>(() => api.get("/ins/cases"), []);
  const tasks = useAsync<any>(() => api.get("/ins/tasks"), []);
  const [form, setForm] = useState<Record<string, string>>({});
  const [chosen, setChosen] = useState("");
  const act = useAction(async (fn: () => Promise<unknown>) => fn());
  const done = () => { setForm({}); cases.reload(); tasks.reload(); };
  const send = async (title: string, fn: () => Promise<unknown>) => { if (await confirm({ title, confirm: "Yes, continue" })) act.run(async () => { await fn(); done(); }); };
  const input = (key: string, label: string, type = "text") => (
    <label key={key}>{label}<input className="input" type={type} value={form[key] || ""} onChange={(e) => setForm({ ...form, [key]: e.target.value })} /></label>
  );
  const proc = procs.data?.processes.find((p: any) => p.key === chosen);
  return (
    <>
      {act.error && <Alert kind="bad">{act.error}</Alert>}
      <Card title="Start a request">
        <AsyncView state={procs}>{(d: any) => d.processes.some((p: any) => p.can_start) ? (
          <label>Type of request<select className="input" value={chosen} onChange={(e) => { setChosen(e.target.value); setForm({}); }}>
            <option value="">Choose one</option>
            {d.processes.filter((p: any) => p.can_start).map((p: any) => <option key={p.key} value={p.key}>{p.name}</option>)}
          </select></label>
        ) : <p>There are no requests you can start.</p>}</AsyncView>
        {proc && (
          <>
            {proc.start_fields.map((f: any) => input(`new.${f.name}`, f.label || f.name, f.type === "number" ? "number" : f.type === "date" ? "date" : "text"))}
            <Button onClick={() => send(`Send this ${proc.name}?`, async () => {
              const data: Record<string, unknown> = {};
              for (const f of proc.start_fields) { const v = form[`new.${f.name}`]; if (v) data[f.name] = f.type === "number" ? Number(v) : v; }
              await api.post("/ins/cases", { process: proc.key, data }); setChosen("");
            })}>Send request</Button>
          </>
        )}
      </Card>
      <Card title="Waiting for you">
        <AsyncView state={tasks}>{(d: any) => d.tasks.length === 0 ? <p>Nothing is waiting for you.</p> : d.tasks.map((t: any) => {
          const id = `${t.case_id}.${t.step}`;
          const note = form[`${id}.note`] || "";
          const act_ = (action: string) => send(`Confirm: ${action.replace("_", " ")} for ${t.case}?`, () => {
            const data = Object.fromEntries(t.requires.filter((r: string) => form[`${id}.${r}`]).map((r: string) => [r, form[`${id}.${r}`]]));
            return t.status === "waiting_info" ? api.post(`/ins/cases/${t.case_id}/respond`, { data: {}, note }) : api.post(`/ins/cases/${t.case_id}/steps/${t.step}`, { action, note, data });
          });
          return (
            <div key={id}>
              <p><b>{t.case}</b> {t.process}: {t.title}{t.overdue ? " (overdue)" : ""}</p>
              {t.status !== "waiting_info" && t.requires.map((r: string) => input(`${id}.${r}`, r.replace(/_/g, " ")))}
              {input(`${id}.note`, "Note")}
              {t.status === "waiting_info" ? <Button onClick={() => act_("reply")}>Send reply</Button> : (
                <>
                  <Button onClick={() => act_(t.action === "approve" ? "approve" : "complete")}>{t.action === "approve" ? "Approve" : "Mark done"}</Button>
                  <Button disabled={note.trim().length < 5} onClick={() => act_("request_info")}>Ask for more</Button>
                  {t.can_reject && <Button disabled={note.trim().length < 5} onClick={() => act_("reject")}>Reject</Button>}
                  <p>A note of at least 5 characters is needed to ask for more{t.can_reject ? " or to reject" : ""}.</p>
                </>
              )}
            </div>
          );
        })}</AsyncView>
      </Card>
      <Card title="My requests">
        <AsyncView state={cases}>{(d: any) => d.cases.length === 0 ? <p>You have not made any requests.</p> : d.cases.map((c: any) => (
          <div key={c.id}>
            <p><b>{c.ref}</b> {c.process_name}: {c.outcome || c.status}{c.next_action ? `. ${c.next_action.text || c.next_action.title}` : ""}</p>
            {c.status === "open" && <Button onClick={() => send(`Cancel ${c.ref}?`, () => api.post(`/ins/cases/${c.id}/cancel`, {}))}>Cancel request</Button>}
          </div>
        ))}</AsyncView>
      </Card>
    </>
  );
}
