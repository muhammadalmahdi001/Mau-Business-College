import { useState } from "react";
import { api } from "../../api/client";
import { useAction, useAsync } from "../../lib/hooks";
import { useSession } from "../../state/session";
import { Alert, AsyncView, Button, Card, useConfirm } from "../../ui/kit";

const ROLES = ["student", "trainer", "staff", "registrar", "admin"];

export default function RoleMap() {
  const { can } = useSession();
  const confirm = useConfirm();
  const map = useAsync<any>(() => api.get("/intg/role-map"), []);
  const [portal, setPortal] = useState("");
  const [role, setRole] = useState("student");
  const [custom, setCustom] = useState("");
  const [enabled, setEnabled] = useState(true);
  const act = useAction(async (fn: () => Promise<unknown>) => fn());
  const save = async (name: string, silas_role: string, custom_role: string | null, on: boolean) => {
    if (!(await confirm({ title: `Save the role for "${name}"?`, body: "This changes what people with this portal role can do.", confirm: "Yes, save", danger: true }))) return;
    act.run(async () => {
      await api.put(`/intg/role-map/${encodeURIComponent(name)}`, { silas_role, ...(custom_role ? { custom_role } : {}), enabled: on });
      setPortal(""); setCustom(""); map.reload();
    });
  };
  return (
    <Card title="Portal roles" sub="Which role someone gets here, based on their role in the college portal.">
      {act.error && <Alert kind="bad">{act.error}</Alert>}
      <AsyncView state={map}>{(d: any) => d.mappings.length === 0 ? <p>No roles are matched yet.</p> : d.mappings.map((m: any) => (
        <p key={m.portal_role}>
          <b>{m.portal_role}</b> becomes {m.silas_role}{m.custom_role ? ` (${m.custom_role})` : ""}. {m.enabled ? "On" : "Off"}{" "}
          {can("intg.admin") && <Button onClick={() => save(m.portal_role, m.silas_role, m.custom_role, !m.enabled)}>{m.enabled ? "Turn off" : "Turn on"}</Button>}{" "}
          {can("intg.admin") && <Button onClick={() => { setPortal(m.portal_role); setRole(m.silas_role); setCustom(m.custom_role || ""); setEnabled(!!m.enabled); }}>Edit</Button>}
        </p>
      ))}</AsyncView>
      {can("intg.admin") ? (
        <>
          <h4>Add or change a match</h4>
          <label>Portal role<input className="input" value={portal} onChange={(e) => setPortal(e.target.value)} /></label>
          <label>Role here<select className="input" value={role} onChange={(e) => setRole(e.target.value)}>{ROLES.map((r) => <option key={r}>{r}</option>)}</select></label>
          {role === "admin" && <Alert kind="warn">Matching to admin is refused unless your installation has been set up to allow it.</Alert>}
          <label>Extra custom role (optional)<input className="input" maxLength={40} value={custom} onChange={(e) => setCustom(e.target.value)} /></label>
          <label><input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} /> Turned on</label>
          <Button disabled={!portal.trim()} onClick={() => save(portal.trim(), role, custom.trim() || null, enabled)}>Save match</Button>
        </>
      ) : <p>Only an administrator can change these.</p>}
    </Card>
  );
}
