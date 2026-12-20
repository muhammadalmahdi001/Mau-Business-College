import { useState } from "react";
import { api } from "../../api/client";
import { useAction, useAsync, useDebounced, useTitle } from "../../lib/hooks";
import { fmtDate, fmtRel, titleCase } from "../../lib/format";
import { ROLE_LABEL, PERMISSION_LABEL } from "../../lib/labels";
import { useSession } from "../../state/session";
import { useToast } from "../../state/toast";
import {
  Alert,
  AsyncView,
  Badge,
  Button,
  Card,
  Check,
  Drawer,
  Empty,
  KV,
  Modal,
  PageHead,
  Pager,
  Select,
  Stat,
  StatusBadge,
  Table,
  Tabs,
  TextArea,
  TextInput,
  useConfirm,
} from "../../ui/kit";
import { num } from "./common";

const ROLES = ["student", "trainer", "staff", "registrar", "admin"];
const roleName = (r: string) => ROLE_LABEL[r] || titleCase(r);
const permName = (p: string) => PERMISSION_LABEL[p] || p;

/* ───────── One person ───────── */
function PersonDrawer({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged: () => void }) {
  const u = useAsync(() => api.get(`/adm/users/${id}`), [id]);
  const { can, me } = useSession();
  const toast = useToast();
  const confirm = useConfirm();
  const [newRole, setNewRole] = useState("");
  const [note, setNote] = useState("");
  const preview = useAsync(() => api.get(`/adm/users/${id}/role-preview`, { role: newRole }), [id, newRole], !!newRole && newRole !== u.data?.role);
  const admin = can("adm.admin");
  const isMe = me?.user_id === id;

  const changeRole = useAction(
    async () => {
      const reason = await confirm({
        title: `Change role to ${roleName(newRole)}`,
        body: preview.data?.raises_privilege
          ? "This gives the person more powers than they have today. Say why."
          : "Say why, so the change can be understood later.",
        input: { label: "Reason", required: true },
        confirm: "Change role",
        danger: !!preview.data?.raises_privilege,
      });
      if (!reason) return;
      await api.patch(`/adm/users/${id}`, { role: newRole, reason });
      toast.ok("Role changed. Their open sessions were ended so the change takes effect.");
      setNewRole("");
      u.reload();
      onChanged();
    },
    { onError: toast.fail },
  );
  const setStatus = useAction(
    async (status: "active" | "suspended") => {
      const reason = await confirm({
        title: status === "suspended" ? "Suspend this account" : "Reactivate this account",
        body:
          status === "suspended"
            ? "They are signed out straight away and cannot sign in until you reactivate them. Nothing they made is deleted."
            : "They will be able to sign in again.",
        input: { label: "Reason", required: true },
        confirm: status === "suspended" ? "Suspend" : "Reactivate",
        danger: status === "suspended",
      });
      if (!reason) return;
      await api.patch(`/adm/users/${id}`, { status, reason });
      toast.ok(status === "suspended" ? "Account suspended" : "Account reactivated");
      u.reload();
      onChanged();
    },
    { onError: toast.fail },
  );
  const addNote = useAction(
    async () => {
      if (!note.trim()) return;
      await api.post(`/adm/users/${id}/notes`, { note: note.trim() });
      setNote("");
      toast.ok("Note added");
      u.reload();
    },
    { onError: toast.fail },
  );

  return (
    <Drawer title={u.data?.display_name || "Person"} onClose={onClose}>
      <AsyncView state={u}>
        {(d) => (
          <div className="col gap-lg">
            <KV
              items={[
                ["Email", d.email || "—"],
                ["Role", <b key="r">{roleName(d.role)}</b>],
                ["Status", <StatusBadge key="s" status={d.status} />],
                ["Last signed in", d.last_seen ? fmtRel(d.last_seen) : "Never"],
                ["Joined", fmtDate(d.created_at)],
                ["Portal reference", d.external_id || "—"],
                ["Open sessions", num(d.open_sessions)],
                ["Last 30 days", `${num(d.activity_30d?.requests)} requests · ${num(d.activity_30d?.conversations)} conversations`],
              ]}
            />

            {admin && !isMe && (
              <Card title="Change role" sub="See what changes before you commit">
                <Select
                  value={newRole}
                  onChange={setNewRole}
                  placeholder="Choose a new role"
                  options={ROLES.filter((r) => r !== d.role).map((r) => ({ value: r, label: roleName(r) }))}
                />
                {newRole && (
                  <div className="mt">
                    <AsyncView state={preview}>
                      {(p) => (
                        <div className="col gap-sm">
                          {p.raises_privilege && (
                            <Alert kind="warn" title="This raises their level of access">
                              Check that this person should hold {roleName(p.to)} powers.
                            </Alert>
                          )}
                          <div className="small">
                            <b>Gains ({p.gains.length})</b>
                            <div className="mt-sm muted">{p.gains.length ? p.gains.map(permName).join(" · ") : "nothing"}</div>
                          </div>
                          <div className="small">
                            <b>Loses ({p.loses.length})</b>
                            <div className="mt-sm muted">{p.loses.length ? p.loses.map(permName).join(" · ") : "nothing"}</div>
                          </div>
                          <Button variant="primary" loading={changeRole.busy} onClick={() => changeRole.run()}>
                            Continue
                          </Button>
                        </div>
                      )}
                    </AsyncView>
                  </div>
                )}
              </Card>
            )}

            {admin && !isMe && (
              <div className="row gap-sm">
                {d.status === "active" ? (
                  <Button variant="danger" loading={setStatus.busy} onClick={() => setStatus.run("suspended")}>
                    Suspend account
                  </Button>
                ) : (
                  <Button variant="primary" loading={setStatus.busy} onClick={() => setStatus.run("active")}>
                    Reactivate account
                  </Button>
                )}
              </div>
            )}
            {isMe && <Alert kind="info">This is your own account. Ask another administrator to change your role or status.</Alert>}

            <Card title="What they can do" sub={`${d.access?.effective?.length || 0} permissions in effect`}>
              {d.access?.granted?.length > 0 && (
                <div className="small mb">
                  <b>Granted beyond their role:</b> <span className="muted">{d.access.granted.map(permName).join(" · ")}</span>
                </div>
              )}
              {d.access?.denied?.length > 0 && (
                <div className="small mb">
                  <b>Withheld from their role:</b> <span className="muted">{d.access.denied.map(permName).join(" · ")}</span>
                </div>
              )}
              <div className="row wrap gap-sm">
                {(d.access?.effective || []).map((p: string) => (
                  <Badge key={p} kind="mute">
                    {permName(p)}
                  </Badge>
                ))}
              </div>
            </Card>

            {d.portal_profiles?.length > 0 && (
              <Card title="Linked college records">
                <Table
                  compact
                  rows={d.portal_profiles}
                  cols={[
                    { key: "k", head: "Kind", render: (r: any) => titleCase(r.kind) },
                    { key: "e", head: "Reference", render: (r: any) => <code>{r.external_id}</code> },
                    { key: "s", head: "Status", render: (r: any) => <StatusBadge status={r.status} /> },
                    { key: "t", head: "Synced", render: (r: any) => fmtRel(r.synced_at) },
                  ]}
                />
              </Card>
            )}

            <Card title="Administrators’ notes" sub="Visible to administrators only">
              {d.notes?.length ? (
                <div className="col gap-sm">
                  {d.notes.map((n: any, i: number) => (
                    <div key={n.id || i} className="small">
                      <div>{n.note}</div>
                      <div className="muted">{n.author_name || n.author || "An administrator"} · {fmtRel(n.created_at)}</div>
                    </div>
                  ))}
                </div>
              ) : (
                <span className="muted small">No notes yet.</span>
              )}
              {admin && (
                <div className="mt">
                  <TextArea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add a note for the next administrator" />
                  <div className="mt-sm">
                    <Button size="sm" disabled={!note.trim()} loading={addNote.busy} onClick={() => addNote.run()}>
                      Save note
                    </Button>
                  </div>
                </div>
              )}
            </Card>
          </div>
        )}
      </AsyncView>
    </Drawer>
  );
}

/* ───────── Invite ───────── */
function Invite({ onClose, onDone }: { onClose: () => void; onDone: (id: string) => void }) {
  const toast = useToast();
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [role, setRole] = useState("student");
  const [ext, setExt] = useState("");
  const save = useAction(
    async () => {
      const r = await api.post("/adm/users", { email: email.trim(), name: name.trim(), role, external_id: ext.trim() || undefined });
      toast.ok(`${name.trim()} can now sign in through the portal`);
      onDone(r.id || r.user_id);
    },
    { onError: toast.fail },
  );
  return (
    <Modal
      title="Add a person"
      sub="Most accounts are created automatically the first time someone opens Spandrel from the college portal. Use this for people who need access before then."
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={save.busy} disabled={!email.includes("@") || !name.trim()} onClick={() => save.run()}>
            Add person
          </Button>
        </>
      }
    >
      <div className="col gap">
        <TextInput label="Full name" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        <TextInput label="College email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        <Select label="Role" value={role} onChange={setRole} options={ROLES.map((r) => ({ value: r, label: roleName(r) }))} hint={role === "admin" || role === "registrar" ? "This role carries wide powers. Only add people who need them." : undefined} />
        <TextInput label="Portal reference (optional)" value={ext} onChange={(e) => setExt(e.target.value)} hint="Admission or staff number, so the portal link matches this person" />
        {save.error && <Alert kind="bad">{save.error}</Alert>}
      </div>
    </Modal>
  );
}

/* ───────── Bulk change review ───────── */
function BulkReview({ ids, onClose, onDone }: { ids: string[]; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [action, setAction] = useState<"role" | "status">("status");
  const [value, setValue] = useState("suspended");
  const [reason, setReason] = useState("");
  const [plan, setPlan] = useState<any>(null);
  const check = useAction(
    async () => {
      setPlan(await api.post("/adm/users/bulk", { user_ids: ids, action, value, reason, dry_run: true }));
    },
    { onError: toast.fail },
  );
  const apply = useAction(
    async () => {
      const r = await api.post("/adm/users/bulk", { user_ids: ids, action, value, reason, dry_run: false });
      toast.ok(`${r.applied.length} changed${r.skipped.length ? `, ${r.skipped.length} skipped` : ""}`);
      onDone();
    },
    { onError: toast.fail },
  );
  const opts = action === "role" ? ROLES.map((r) => ({ value: r, label: roleName(r) })) : [{ value: "suspended", label: "Suspend" }, { value: "active", label: "Reactivate" }];
  return (
    <Modal
      title={`Change ${ids.length} ${ids.length === 1 ? "person" : "people"} together`}
      sub="You will see exactly who is affected before anything changes."
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          {!plan ? (
            <Button variant="primary" loading={check.busy} disabled={reason.trim().length < 8} onClick={() => check.run()}>
              Review the change
            </Button>
          ) : (
            <Button variant="danger" loading={apply.busy} disabled={!plan.applied.length} onClick={() => apply.run()}>
              Apply to {plan.applied.length}
            </Button>
          )}
        </>
      }
    >
      <div className="col gap">
        <div className="grid g2">
          <Select
            label="What to change"
            value={action}
            onChange={(v) => {
              setAction(v as any);
              setValue(v === "role" ? "student" : "suspended");
              setPlan(null);
            }}
            options={[{ value: "status", label: "Account status" }, { value: "role", label: "Role" }]}
          />
          <Select label="To" value={value} onChange={(v) => { setValue(v); setPlan(null); }} options={opts} />
        </div>
        <TextArea label="Reason (kept in the audit trail)" value={reason} onChange={(e) => { setReason(e.target.value); setPlan(null); }} />
        {plan && (
          <div className="col gap-sm">
            <Alert kind={plan.skipped.length ? "warn" : "ok"} title={`${plan.applied.length} will change, ${plan.skipped.length} will be skipped`} />
            {plan.skipped.length > 0 && (
              <Table compact rows={plan.skipped} cols={[{ key: "u", head: "Person", render: (r: any) => <code>{r.user_id}</code> }, { key: "r", head: "Why skipped", render: (r: any) => r.reason }]} />
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}

/* ───────── Accounts tab ───────── */
function Accounts() {
  const { can } = useSession();
  const [q, setQ] = useState("");
  const [role, setRole] = useState("");
  const [status, setStatus] = useState("");
  const [offset, setOffset] = useState(0);
  const [open, setOpen] = useState<string | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [invite, setInvite] = useState(false);
  const [bulk, setBulk] = useState(false);
  const [view, setView] = useState<"all" | "dormant">("all");
  const dq = useDebounced(q);
  const limit = 25;
  const stats = useAsync(() => api.get("/adm/users/stats"), []);
  const list = useAsync(
    () => (view === "all" ? api.get("/adm/users", { q: dq, role, status, limit, offset }) : api.get("/adm/users/dormant")),
    [dq, role, status, offset, view],
  );
  const rows: any[] = view === "all" ? list.data?.users || [] : list.data?.users || [];
  const admin = can("adm.admin");
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  return (
    <div className="col gap-lg">
      <AsyncView state={stats}>
        {(s) => (
          <div className="grid g4">
            <Stat label="Administrators" value={num(s.administrators)} detail="Fewer is safer" kind={s.administrators > 5 ? "warn" : ""} />
            <Stat label="Never signed in" value={num(s.never_signed_in)} detail="Active accounts nobody has used" />
            <Stat label="Quiet for 90 days" value={num(s.dormant_90d)} detail="Candidates to suspend" kind={s.dormant_90d ? "warn" : "ok"} />
            <Stat label="Joined this week" value={num(s.created_last_7d)} />
          </div>
        )}
      </AsyncView>
      <Card
        title="People"
        actions={
          <div className="row gap-sm">
            {picked.length > 0 && admin && (
              <Button size="sm" onClick={() => setBulk(true)}>
                Change {picked.length} together
              </Button>
            )}
            {admin && (
              <Button size="sm" variant="primary" onClick={() => setInvite(true)}>
                Add a person
              </Button>
            )}
          </div>
        }
      >
        <div className="row gap-sm wrap mb">
          <div style={{ minWidth: 240, flex: 1 }}>
            <TextInput placeholder="Search by name or email" value={q} onChange={(e) => { setQ(e.target.value); setOffset(0); setView("all"); }} />
          </div>
          <Select value={role} onChange={(v) => { setRole(v); setOffset(0); setView("all"); }} placeholder="Any role" options={ROLES.map((r) => ({ value: r, label: roleName(r) }))} />
          <Select value={status} onChange={(v) => { setStatus(v); setOffset(0); setView("all"); }} placeholder="Any status" options={[{ value: "active", label: "Active" }, { value: "suspended", label: "Suspended" }]} />
          <Button size="sm" variant={view === "dormant" ? "primary" : ""} onClick={() => setView(view === "dormant" ? "all" : "dormant")}>
            Quiet for 90 days
          </Button>
        </div>
        <AsyncView state={list}>
          {(d) =>
            rows.length === 0 ? (
              <Empty title={view === "dormant" ? "No one has been quiet that long" : "No one matches"} />
            ) : (
              <>
                <Table
                  rows={rows}
                  rowKey={(r: any) => r.id}
                  onRow={(r: any) => setOpen(r.id)}
                  cols={[
                    ...(admin
                      ? [
                          {
                            key: "pick",
                            head: "",
                            width: 36,
                            render: (r: any) => (
                              <span onClick={(e) => e.stopPropagation()}>
                                <Check checked={picked.includes(r.id)} onChange={() => toggle(r.id)}>
                                  <span className="sr-only">Select</span>
                                </Check>
                              </span>
                            ),
                          },
                        ]
                      : []),
                    { key: "n", head: "Name", render: (r: any) => <b>{r.display_name}</b> },
                    { key: "e", head: "Email", render: (r: any) => <span className="muted">{r.email || "—"}</span> },
                    { key: "r", head: "Role", render: (r: any) => roleName(r.role) },
                    { key: "s", head: "Status", render: (r: any) => <StatusBadge status={r.status} /> },
                    { key: "l", head: "Last seen", render: (r: any) => (r.last_seen ? fmtRel(r.last_seen) : <span className="muted">never</span>) },
                  ]}
                />
                {view === "all" && <Pager offset={offset} limit={limit} total={d.total} onChange={setOffset} />}
              </>
            )
          }
        </AsyncView>
      </Card>
      {open && <PersonDrawer id={open} onClose={() => setOpen(null)} onChanged={() => { list.reload(); stats.reload(); }} />}
      {invite && <Invite onClose={() => setInvite(false)} onDone={(id) => { setInvite(false); list.reload(); stats.reload(); if (id) setOpen(id); }} />}
      {bulk && <BulkReview ids={picked} onClose={() => setBulk(false)} onDone={() => { setBulk(false); setPicked([]); list.reload(); stats.reload(); }} />}
    </div>
  );
}

/* ───────── Roles tab ───────── */
function Roles() {
  const m = useAsync(() => api.get("/adm/roles/matrix"), []);
  const roles = useAsync(() => api.get("/adm/roles"), []);
  const risk = useAsync(() => api.get("/adm/permissions/high-risk"), []);
  const perms = useAsync(() => api.get("/adm/permissions"), []);
  const [a, setA] = useState("staff");
  const [b, setB] = useState("registrar");
  const cmp = useAsync(() => api.get("/adm/roles/compare", { a, b }), [a, b]);
  const [area, setArea] = useState("");
  const [holders, setHolders] = useState<string | null>(null);
  const who = useAsync(() => api.get(`/adm/permissions/${holders}/holders`), [holders], !!holders);
  return (
    <div className="col gap-lg">
      <AsyncView state={roles}>
        {(r) => (
          <div className="grid g4">
            {r.roles.map((x: any) => (
              <Stat key={x.name} label={roleName(x.name)} value={num(x.people)} detail={`${x.permissions} permissions · ${x.kind}`} />
            ))}
          </div>
        )}
      </AsyncView>

      <Card title="Who holds the powerful permissions" sub="Permissions that can change security, models, knowledge or other people’s access">
        <AsyncView state={risk}>
          {(d) => (
            <Table
              compact
              rows={Object.entries<any>(d)}
              rowKey={([k]) => k}
              onRow={([k]) => setHolders(k)}
              cols={[
                { key: "p", head: "Permission", render: ([k]) => <b>{permName(k)}</b> },
                { key: "c", head: "People", num: true, render: ([, v]) => (v.count > 3 ? <Badge kind="warn">{v.count}</Badge> : v.count) },
                { key: "w", head: "Including", render: ([, v]) => <span className="muted small">{v.people.slice(0, 4).join(", ")}{v.count > 4 ? ` and ${v.count - 4} more` : ""}</span> },
              ]}
            />
          )}
        </AsyncView>
      </Card>

      <div className="grid g2">
        <Card title="Compare two roles">
          <div className="grid g2">
            <Select label="Role A" value={a} onChange={setA} options={ROLES.map((r) => ({ value: r, label: roleName(r) }))} />
            <Select label="Role B" value={b} onChange={setB} options={ROLES.map((r) => ({ value: r, label: roleName(r) }))} />
          </div>
          <div className="mt">
            <AsyncView state={cmp}>
              {(c) => (
                <div className="col gap-sm small">
                  <div><b>Only {roleName(c.a)} ({c.only_a.length})</b><div className="muted mt-sm">{c.only_a.map(permName).join(" · ") || "nothing"}</div></div>
                  <div><b>Only {roleName(c.b)} ({c.only_b.length})</b><div className="muted mt-sm">{c.only_b.map(permName).join(" · ") || "nothing"}</div></div>
                  <div className="muted">{c.shared} permissions are shared.</div>
                </div>
              )}
            </AsyncView>
          </div>
        </Card>
        <Card title="Permissions by area">
          <AsyncView state={perms}>
            {(p) => (
              <div className="row wrap gap-sm">
                <button className={`chip ${area === "" ? "on" : ""}`} onClick={() => setArea("")}>All</button>
                {Object.entries<number>(p.by_area).map(([k, n]) => (
                  <button key={k} className={`chip ${area === k ? "on" : ""}`} onClick={() => setArea(k)}>
                    {titleCase(k)} · {n}
                  </button>
                ))}
              </div>
            )}
          </AsyncView>
        </Card>
      </div>

      <Card title="Role by permission" sub="Which built-in role holds each permission">
        <AsyncView state={m}>
          {(d) => {
            const risky = new Set<string>(perms.data?.high_risk || []);
            const rows = d.permissions.filter((p: any) => !area || p.permission.startsWith(area + "."));
            return (
              <Table
                compact
                rows={rows}
                rowKey={(r: any) => r.permission}
                onRow={(r: any) => setHolders(r.permission)}
                cols={[
                  { key: "p", head: "Permission", render: (r: any) => <span>{permName(r.permission)} {risky.has(r.permission) && <Badge kind="warn">powerful</Badge>}</span> },
                  ...d.roles.map((role: string) => ({
                    key: role,
                    head: roleName(role),
                    render: (r: any) => (r[role] ? <span className="text-ok">●</span> : <span className="muted">·</span>),
                  })),
                ]}
              />
            );
          }}
        </AsyncView>
      </Card>

      {holders && (
        <Modal title={permName(holders)} sub={holders} onClose={() => setHolders(null)}>
          <AsyncView state={who}>
            {(w) => (
              <div className="col gap-sm">
                <div className="small muted">
                  {w.count} {w.count === 1 ? "person holds" : "people hold"} this permission · risk: {w.risk}
                  {w.granted_beyond_role > 0 ? ` · ${w.granted_beyond_role} were granted it beyond their role` : ""}
                </div>
                <Table
                  compact
                  rows={w.holders}
                  rowKey={(r: any) => r.user_id}
                  cols={[
                    { key: "n", head: "Person", render: (r: any) => <b>{r.name}</b> },
                    { key: "r", head: "Role", render: (r: any) => roleName(r.role) },
                    { key: "v", head: "Through", render: (r: any) => (r.via === "grant" ? <Badge kind="warn">special grant</Badge> : "their role") },
                  ]}
                />
              </div>
            )}
          </AsyncView>
        </Modal>
      )}
    </div>
  );
}

export default function Accounts_() {
  useTitle("People and roles");
  const [tab, setTab] = useState("people");
  return (
    <div className="page">
      <PageHead
        eyebrow="Administration"
        title="People and roles"
        lead="Who can sign in to Spandrel and what each role is allowed to do. Every change asks for a reason and is kept in the audit trail."
      />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: "people", label: "People" }, { id: "roles", label: "Roles and permissions" }]} />
      <div className="mt">{tab === "people" ? <Accounts /> : <Roles />}</div>
    </div>
  );
}
