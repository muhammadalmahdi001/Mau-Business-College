import { useState } from "react";
import { api } from "../../api/client";
import { useAction, useAsync } from "../../lib/hooks";
import { useSession } from "../../state/session";
import { useToast } from "../../state/toast";
import { Alert, AsyncView, Button, Card, Drawer, StatusBadge, Table, useConfirm } from "../../ui/kit";

const START = JSON.stringify({ inputs: { type: "object", properties: {} }, steps: [] }, null, 2);

export default function Workflows({ openRun }: { openRun: (id: string) => void }) {
  const { can } = useSession();
  const list = useAsync(() => api.get("/agt/workflows"), []);
  const [open, setOpen] = useState<string | null>(null);
  return (
    <Card title="Workflows" sub="Fixed sequences of steps that run the same way every time.">
      <AsyncView state={list}>
        {(d: any) => (
          <Table rows={d.items} onRow={(w: any) => setOpen(w.id)} rowKey={(w: any) => w.id} empty="No workflows yet"
            cols={[{ key: "name", head: "Name", render: (w: any) => w.name }, { key: "status", head: "Status", render: (w: any) => <StatusBadge status={w.status} /> }]} />
        )}
      </AsyncView>
      {can("agt.build") && <Button onClick={() => setOpen("new")}>New workflow</Button>}
      {open && <Detail id={open} openRun={openRun} changed={list.reload} close={() => setOpen(null)} opened={setOpen} />}
    </Card>
  );
}

function Detail({ id, openRun, changed, close, opened }: { id: string; openRun: (id: string) => void; changed: () => void; close: () => void; opened: (id: string) => void }) {
  const { can } = useSession();
  const toast = useToast();
  const confirm = useConfirm();
  const isNew = id === "new";
  const w = useAsync<any>(() => (isNew ? Promise.resolve(null) : api.get(`/agt/workflows/${id}`)), [id]);
  const manage = isNew || !!w.data?.can_manage;
  const versions = useAsync<any>(() => (!isNew && can("agt.build") && w.data?.can_manage ? api.get(`/agt/workflows/${id}/versions`) : Promise.resolve(null)), [id, w.data]);
  const [text, setText] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [inputs, setInputs] = useState("{}");
  const [result, setResult] = useState<string>("");
  const def = text ?? (w.data ? JSON.stringify(w.data.definition, null, 2) : START);
  const act = useAction(async (fn: () => Promise<unknown>) => fn());
  const refresh = () => { setText(null); w.reload(); changed(); };
  const ask = async (title: string, fn: () => Promise<unknown>) => {
    if (await confirm({ title, confirm: "Yes, continue" })) act.run(async () => { await fn(); refresh(); });
  };
  return (
    <Drawer title={isNew ? "New workflow" : w.data?.name || "Workflow"} onClose={close}>
      {w.error && <Alert kind="bad">{w.error}</Alert>}
      {act.error && <Alert kind="bad">{act.error}</Alert>}
      {isNew && <label>Name<input className="input" value={name} onChange={(e) => setName(e.target.value)} /></label>}
      {w.data && <p><StatusBadge status={w.data.status} /> Current version {w.data.current_version}. Published: {w.data.published_version ?? "none"}.</p>}
      {manage && can("agt.build") ? (
        <>
          <label>Steps (advanced format)<textarea className="input" rows={12} value={def} onChange={(e) => setText(e.target.value)} /></label>
          <Button onClick={() => act.run(async () => { const r: any = await api.post("/agt/workflows/validate", { definition: JSON.parse(def) }); setResult(`Looks fine: ${r.steps} steps.`); })}>Check</Button>
          <Button onClick={() => act.run(async () => {
            if (isNew) { const r: any = await api.post("/agt/workflows", { name, description: name, definition: JSON.parse(def) }); changed(); opened(r.id); }
            else { await api.patch(`/agt/workflows/${id}`, { definition: JSON.parse(def) }); refresh(); }
            toast.ok("Saved");
          })}>Save</Button>
        </>
      ) : <p>Only the owner or an administrator can change this workflow.</p>}
      {!isNew && w.data && (
        <>
          <label>Inputs<textarea className="input" rows={3} value={inputs} onChange={(e) => setInputs(e.target.value)} /></label>
          {can("agt.build") && <Button onClick={() => act.run(async () => {
            const r: any = await api.post("/agt/workflows/dry-run", { definition: JSON.parse(def), inputs: JSON.parse(inputs) });
            setResult(r.valid ? "Trial run passed. Nothing was changed." : r.errors.map((e: any) => e.message).join("; "));
          })}>Trial run</Button>}
          {w.data.published_version ? <Button onClick={() => ask("Run this workflow now?", async () => { const r: any = await api.post(`/agt/workflows/${id}/run`, { inputs: JSON.parse(inputs) }); openRun(r.id); })}>Run</Button> : <p>Publish this workflow before you can run it.</p>}
          {manage && can("agt.build") && <Button onClick={() => ask("Publish this version?", () => api.post(`/agt/workflows/${id}/publish`))}>Publish</Button>}
          {manage && can("agt.build") && w.data.published_version && <Button onClick={() => ask("Unpublish this workflow?", () => api.post(`/agt/workflows/${id}/unpublish`))}>Unpublish</Button>}
          {versions.data?.versions.map((v: any) => (
            <p key={v.version}>Version {v.version} ({v.state}) {v.note} {v.version !== w.data.current_version && <Button onClick={() => ask(`Go back to version ${v.version}?`, () => api.post(`/agt/workflows/${id}/rollback`, { version: v.version }))}>Go back to this</Button>}</p>
          ))}
        </>
      )}
      {result && <Alert>{result}</Alert>}
    </Drawer>
  );
}
