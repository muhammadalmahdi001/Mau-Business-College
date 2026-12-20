import { useState } from "react";
import { api } from "../../api/client";
import { useAction, useAsync } from "../../lib/hooks";
import { fmtRel, titleCase } from "../../lib/format";
import { useToast } from "../../state/toast";
import { Alert, AsyncView, Badge, Button, Card, Check, Modal, NumberInput, Select, StatusBadge, Table, TextArea, TextInput, useConfirm } from "../../ui/kit";

const ROLES = ["student", "trainer", "staff", "registrar", "admin"];
const CLASSES = ["public", "internal", "confidential"];
const EFFECT: Record<string, string> = { none: "Only reads", read: "Reads records", write: "Changes records", external: "Contacts people or other systems" };

function Editor({ agent, onClose, onDone }: { agent?: any; onClose: () => void; onDone: () => void }) {
  const tools = useAsync(() => api.get("/agt/tools"), []);
  const cfg = agent?.config;
  const [name, setName] = useState(agent?.name || "");
  const [description, setDescription] = useState(agent?.description || "");
  const [prompt, setPrompt] = useState(cfg?.system_prompt || "");
  const [allowed, setAllowed] = useState<string[]>(cfg?.allowed_tools || []);
  const [approval, setApproval] = useState<string[]>(cfg?.permissions?.requires_approval_for || []);
  const [roles, setRoles] = useState<string[]>(cfg?.permissions?.run_roles || ROLES);
  const [klass, setKlass] = useState(cfg?.permissions?.max_classification || "internal");
  const [temp, setTemp] = useState<number | undefined>(cfg?.model?.temperature ?? 0.2);
  const [note, setNote] = useState("");
  const [activate, setActivate] = useState(true);
  const [problem, setProblem] = useState("");
  const toast = useToast();
  const build = () => ({
    ...(cfg || {}),
    system_prompt: prompt.trim(),
    allowed_tools: allowed,
    permissions: { ...(cfg?.permissions || {}), run_roles: roles, max_classification: klass, requires_approval_for: approval.filter((t) => allowed.includes(t)) },
    model: { ...(cfg?.model || {}), temperature: temp ?? 0.2 },
  });
  const check = useAction(
    async () => {
      await api.post("/agt/agents/validate", { config: build() });
      setProblem("");
      toast.ok("The configuration is valid");
    },
    { onError: (m: string) => setProblem(m) },
  );
  const save = useAction(
    async () => {
      if (agent) await api.patch(`/agt/agents/${agent.id}`, { name, description, config: build(), note });
      else await api.post("/agt/agents", { name: name.trim(), description, config: build(), activate });
      toast.ok(agent ? "Saved as a new version" : "Agent created");
      onDone();
    },
    { onError: (m: string) => setProblem(m) },
  );
  const toggle = (list: string[], set: (v: string[]) => void, v: string) => set(list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const usable = (tools.data?.tools || []).filter((t: any) => t.enabled && t.usable_by_you);
  const ok = name.trim().length >= 3 && prompt.trim().length >= 20 && roles.length > 0;
  return (
    <Modal
      title={agent ? `Edit ${agent.name}` : "Build an agent"}
      sub="Decide what it is for, what it may use, and who may run it."
      size="wide"
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button loading={check.busy} disabled={!ok} onClick={() => check.run()}>Check</Button>
          <Button variant="primary" loading={save.busy} disabled={!ok} onClick={() => save.run()}>{agent ? "Save new version" : "Create agent"}</Button>
        </>
      }
    >
      <div className="col gap">
        {problem && <Alert kind="bad" title="This cannot be saved yet">{problem}</Alert>}
        <div className="grid g2">
          <TextInput label="Name" value={name} onChange={(e) => setName(e.target.value)} />
          <TextInput label="What it is for" value={description} onChange={(e) => setDescription(e.target.value)} />
        </div>
        <TextArea tall label="Instructions" hint="Tell it its job, what to avoid, and how to answer. At least 20 characters." value={prompt} onChange={(e) => setPrompt(e.target.value)} />
        <Card title="Tools it may use" sub="You can only give out tools you are allowed to use yourself" tight>
          <AsyncView state={tools}>
            {() => (
              <div className="col gap-sm" style={{ maxHeight: 260, overflow: "auto" }}>
                {usable.map((t: any) => (
                  <div key={t.name} className="row between">
                    <Check checked={allowed.includes(t.name)} onChange={() => toggle(allowed, setAllowed, t.name)}>
                      <b>{t.name}</b> <span className="muted small">{t.description}</span>
                    </Check>
                    <span className="row gap-sm">
                      <Badge kind={t.side_effect === "none" ? "" : "warn"}>{EFFECT[t.side_effect] || titleCase(t.side_effect)}</Badge>
                      {allowed.includes(t.name) && t.side_effect !== "none" && <Check checked={approval.includes(t.name)} onChange={() => toggle(approval, setApproval, t.name)}>Ask a person first</Check>}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </AsyncView>
        </Card>
        <div className="grid g2">
          <div>
            <div className="small muted">Who may run it</div>
            <div className="row wrap gap">{ROLES.map((r) => <Check key={r} checked={roles.includes(r)} onChange={() => toggle(roles, setRoles, r)}>{titleCase(r)}</Check>)}</div>
          </div>
          <Select label="Most sensitive data it may see" value={klass} onChange={setKlass} options={CLASSES} />
        </div>
        <NumberInput label="Creativity (0 is exact, 1 is varied)" min={0} max={1} step={0.1} value={temp} onChange={setTemp} />
        {agent ? <TextInput label="What changed" value={note} onChange={(e) => setNote(e.target.value)} /> : <Check checked={activate} onChange={setActivate}>Switch it on straight away</Check>}
      </div>
    </Modal>
  );
}

function Versions({ agent, onClose, onChange }: { agent: any; onClose: () => void; onChange: () => void }) {
  const v = useAsync(() => api.get(`/agt/agents/${agent.id}/versions`), [agent.id]);
  const toast = useToast();
  const confirm = useConfirm();
  const back = useAction(
    async (n: number) => {
      const ok = await confirm({ title: `Go back to version ${n}`, body: "This creates a new version with the old settings.", confirm: "Go back" });
      if (!ok) return;
      await api.post(`/agt/agents/${agent.id}/rollback`, { version: n });
      toast.ok("Done");
      v.reload();
      onChange();
    },
    { onError: toast.fail },
  );
  return (
    <Modal title={`${agent.name}: versions`} onClose={onClose}>
      <AsyncView state={v}>
        {(d) => (
          <Table
            compact
            rows={d.versions}
            rowKey={(r: any) => r.version}
            cols={[
              { key: "v", head: "Version", num: true, render: (r: any) => <b>v{r.version}</b> },
              { key: "n", head: "Note", render: (r: any) => <span className="small">{r.note}</span> },
              { key: "w", head: "When", render: (r: any) => fmtRel(r.created_at) },
              { key: "a", head: "", render: (r: any) => (r.current ? <Badge kind="ok" dot>Current</Badge> : <Button size="xs" onClick={() => back.run(r.version)}>Go back to this</Button>) },
            ]}
          />
        )}
      </AsyncView>
    </Modal>
  );
}

export default function Builder() {
  const list = useAsync(() => api.get("/agt/agents"), []);
  const [edit, setEdit] = useState<any | null | false>(false);
  const [ver, setVer] = useState<any | null>(null);
  const toast = useToast();
  const open = useAction(
    async (a: any) => {
      setEdit(await api.get(`/agt/agents/${a.id}`));
    },
    { onError: toast.fail },
  );
  return (
    <Card title="Build and manage agents" sub="Every change makes a new version you can go back to." actions={<Button size="sm" variant="primary" onClick={() => setEdit(null)}>Build an agent</Button>}>
      <AsyncView state={list}>
        {(d) => (
          <Table
            compact
            rows={(d.items || []).filter((a: any) => a.can_manage !== false)}
            rowKey={(r: any) => r.id}
            empty="You have no agents you can edit."
            cols={[
              { key: "n", head: "Agent", render: (r: any) => <div><b>{r.name}</b><div className="muted small">{r.description}</div></div> },
              { key: "s", head: "Status", render: (r: any) => <StatusBadge status={r.status} /> },
              { key: "v", head: "Version", num: true, render: (r: any) => `v${r.version || r.current_version}` },
              { key: "u", head: "Updated", render: (r: any) => fmtRel(r.updated_at) },
              { key: "a", head: "", render: (r: any) => <div className="row gap-sm"><Button size="xs" onClick={() => open.run(r)}>Edit</Button><Button size="xs" variant="ghost" onClick={() => setVer(r)}>Versions</Button></div> },
            ]}
          />
        )}
      </AsyncView>
      {edit !== false && <Editor agent={edit || undefined} onClose={() => setEdit(false)} onDone={() => { setEdit(false); list.reload(); }} />}
      {ver && <Versions agent={ver} onClose={() => setVer(null)} onChange={list.reload} />}
    </Card>
  );
}
