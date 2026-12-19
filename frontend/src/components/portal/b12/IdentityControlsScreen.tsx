// B12 — Identity controls. Routes: GET/POST /registry-b12/context-rules, /context-rules/:id/toggle; GET/POST /permissions; GET/PUT /policy; GET /database-access
import { useState } from "react";
import { Loaded, Notice, TabPanel, Tabs, useAction, useGet, words } from "../ui51";
import { PageHeader } from "../ui57";
import { Card } from "../ui56";
import { ActionButton, SelectField } from "../b3shared";
import { Pill, TextBox } from "../b9/b9ui";
import { Stats, Tbl } from "../b10/b10ui";

const BASE = "/registry-b12";
const ROLES = [
  "TRAINER",
  "STUDENT",
  "FINANCE_OFFICER",
  "ACCOUNTANT",
  "REGISTRAR",
  "HR_OFFICER",
  "ICT_ADMIN",
  "AUDITOR",
  "QA_OFFICER",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
];
type Rule = {
  id: string;
  name: string;
  pathPrefix: string;
  roles: string[];
  allowCidr: string;
  fromHour: number;
  toHour: number;
  active: boolean;
}[];
function Context() {
  const q = useGet<Rule>(`${BASE}/context-rules`);
  const act = useAction(() => q.reload());
  const [name, setName] = useState("");
  const [path, setPath] = useState("/");
  const [roles, setRoles] = useState<string[]>([]);
  const [cidr, setCidr] = useState("");
  const [from, setFrom] = useState("0");
  const [to, setTo] = useState("24");
  return (
    <div className="space-y-3">
      <Card title="Limit an area by place or time">
        <div className="space-y-3">
          <TextBox label="Rule name" value={name} onChange={setName} />
          <TextBox
            label="Area"
            value={path}
            onChange={setPath}
            hint="Everything under this path, for example /ledger or /finance"
          />
          <fieldset className="text-sm">
            <legend className="font-medium">
              Roles it applies to (none ticked means everyone)
            </legend>
            <div className="flex flex-wrap gap-3">
              {ROLES.map((r) => (
                <label key={r}>
                  <input
                    type="checkbox"
                    checked={roles.includes(r)}
                    onChange={(e) =>
                      setRoles((a) => (e.target.checked ? [...a, r] : a.filter((x) => x !== r)))
                    }
                  />{" "}
                  {words(r)}
                </label>
              ))}
            </div>
          </fieldset>
          <TextBox
            label="Allowed networks"
            value={cidr}
            onChange={setCidr}
            hint="Optional. For example 10.0.0.0/8, 192.168.1.0/24"
          />
          <TextBox label="Allowed from hour (Nairobi, 0–23)" value={from} onChange={setFrom} />
          <TextBox label="Allowed until hour (1–24)" value={to} onChange={setTo} />
          <ActionButton
            onClick={() =>
              void act.run(
                `${BASE}/context-rules`,
                "POST",
                {
                  name,
                  pathPrefix: path,
                  roles,
                  allowCidr: cidr,
                  fromHour: Number(from),
                  toHour: Number(to),
                },
                "Rule added. It applies within seconds.",
              )
            }
            disabled={name.trim().length < 3 || !path.startsWith("/")}
            why="Name the rule and give an area."
            busy={act.busy}
          >
            Add rule
          </ActionButton>
        </div>
      </Card>
      <Notice msg={act.msg} err={act.err} />
      <Loaded q={q}>
        {(rows) => (
          <Tbl
            caption="Context rules"
            empty="No context rules yet."
            rows={rows}
            cols={[
              {
                head: "Rule",
                cell: (r) => (
                  <span>
                    <strong>{r.name}</strong>
                    <br />
                    <span className="text-xs">{r.pathPrefix}</span>
                  </span>
                ),
              },
              {
                head: "Roles",
                cell: (r) => (r.roles.length ? r.roles.map(words).join(", ") : "Everyone"),
              },
              {
                head: "Limit",
                cell: (r) =>
                  [
                    r.allowCidr && `from ${r.allowCidr}`,
                    (r.fromHour !== 0 || r.toHour !== 24) && `${r.fromHour}:00–${r.toHour}:00`,
                  ]
                    .filter(Boolean)
                    .join(", "),
              },
              {
                head: "State",
                cell: (r) => (
                  <Pill text={r.active ? "On" : "Off"} tone={r.active ? "ok" : "neutral"} />
                ),
              },
              {
                head: "Action",
                cell: (r) => (
                  <ActionButton
                    kind="plain"
                    onClick={() =>
                      void act.run(
                        `${BASE}/context-rules/${r.id}/toggle`,
                        "POST",
                        { active: !r.active },
                        r.active ? "Switched off." : "Switched on.",
                      )
                    }
                    busy={act.busy}
                  >
                    {r.active ? `Switch off ${r.name}` : `Switch on ${r.name}`}
                  </ActionButton>
                ),
              },
            ]}
          />
        )}
      </Loaded>
    </div>
  );
}
type Den = { id: string; roleName: string; resourceType: string; action: string }[];
function Permissions() {
  const q = useGet<Den>(`${BASE}/permissions`);
  const act = useAction(() => q.reload());
  const [role, setRole] = useState("TRAINER");
  const [res, setRes] = useState("");
  const [action, setAction] = useState("READ");
  const perm = `${res
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")}.${action}`;
  return (
    <div className="space-y-3">
      <p className="text-sm">
        Every request is named RESOURCE.ACTION, taken from the first part of its address (for
        example a request to /ledger/entries is LEDGER.READ). A denial here overrides the role lists
        on the server. Changing it asks you to confirm your identity.
      </p>
      <Card title="Deny a permission">
        <div className="space-y-3">
          <SelectField
            label="Role"
            value={role}
            onChange={setRole}
            options={ROLES.map((r) => ({ id: r, label: words(r) }))}
          />
          <TextBox
            label="Resource"
            value={res}
            onChange={setRes}
            hint="The first word of the address, for example ledger"
          />
          <SelectField
            label="Action"
            value={action}
            onChange={setAction}
            options={["READ", "CREATE", "UPDATE", "DELETE"].map((a) => ({ id: a, label: a }))}
          />
          <p className="text-sm">
            This will deny <strong>{perm}</strong> to {words(role)}.
          </p>
          <ActionButton
            onClick={() =>
              void act.run(
                `${BASE}/permissions`,
                "POST",
                { roleName: role, permission: perm, denied: true },
                "Denied.",
              )
            }
            disabled={res.trim().length < 2}
            why="Name the resource."
            busy={act.busy}
          >
            Deny permission
          </ActionButton>
        </div>
      </Card>
      <Notice msg={act.msg} err={act.err} />
      <Loaded q={q}>
        {(rows) => (
          <Tbl
            caption="Denied permissions"
            empty="Nothing is denied."
            rows={rows}
            cols={[
              { head: "Role", cell: (r) => words(r.roleName) },
              { head: "Permission", cell: (r) => `${r.resourceType}.${r.action}` },
              {
                head: "Action",
                cell: (r) => (
                  <ActionButton
                    kind="plain"
                    onClick={() =>
                      void act.run(
                        `${BASE}/permissions`,
                        "POST",
                        {
                          roleName: r.roleName,
                          permission: `${r.resourceType}.${r.action}`,
                          denied: false,
                        },
                        "Allowed again.",
                      )
                    }
                    busy={act.busy}
                  >{`Allow ${r.resourceType}.${r.action} for ${words(r.roleName)}`}</ActionButton>
                ),
              },
            ]}
          />
        )}
      </Loaded>
    </div>
  );
}
type Pol = {
  export: { maxRows: number; dropColumns: string[] };
  stepUp: { requireForAll: boolean };
};
function SignIn() {
  const q = useGet<Pol>(`${BASE}/policy`);
  const act = useAction(() => q.reload());
  return (
    <Loaded q={q}>
      {(p) => (
        <div className="space-y-3">
          <Stats
            items={[
              { label: "Sign-in token", value: "Kept in memory" },
              { label: "Stay-signed-in credential", value: "Hidden from scripts" },
              {
                label: "Confirm-it-is-you",
                value: p.stepUp.requireForAll ? "Everyone" : "Authenticator users",
              },
            ]}
          />
          <p className="text-sm">
            The token a page uses lasts for a short time and is never written to browser storage. A
            second, longer-lived credential sits in a cookie scripts cannot read; it is swapped for
            a new token each time and ends the whole session if an old one is replayed.
          </p>
          <p className="text-sm">
            Risky actions (changing permissions or accounts, destroying backups, revoking records,
            large data exports) ask for an authenticator code. People without an authenticator are
            asked for their password only if you switch this on.
          </p>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={p.stepUp.requireForAll}
              onChange={(e) =>
                void act.run(
                  `${BASE}/policy`,
                  "PUT",
                  { ...p.export, requireForAll: e.target.checked },
                  e.target.checked
                    ? "Everyone is now asked."
                    : "Only authenticator users are asked.",
                )
              }
            />
            Ask everyone, using their password when they have no authenticator
          </label>
          <Notice msg={act.msg} err={act.err} />
        </div>
      )}
    </Loaded>
  );
}
type Db = {
  connectedAs: string;
  restricted: boolean;
  findings: string[];
  roles: {
    name: string;
    superuser: boolean;
    createDb: boolean;
    createRole: boolean;
    canSignIn: boolean;
  }[];
};
function Database() {
  const q = useGet<Db>(`${BASE}/database-access`);
  return (
    <Loaded q={q}>
      {(d) => (
        <div className="space-y-3">
          <Stats
            items={[
              { label: "The application connects as", value: d.connectedAs },
              {
                label: "Least privilege",
                value: d.restricted ? "In place" : "Not in place",
                tone: d.restricted ? "ok" : "danger",
              },
            ]}
          />
          {d.findings.map((f) => (
            <Notice key={f} err={f} />
          ))}
          <Tbl
            caption="Database roles"
            empty="No application roles found."
            rows={d.roles}
            cols={[
              { head: "Role", cell: (r) => r.name },
              { head: "Can sign in", cell: (r) => (r.canSignIn ? "Yes" : "No") },
              {
                head: "Superuser",
                cell: (r) => (
                  <Pill text={r.superuser ? "Yes" : "No"} tone={r.superuser ? "danger" : "ok"} />
                ),
              },
              {
                head: "Can create objects or roles",
                cell: (r) => (r.createDb || r.createRole ? "Yes" : "No"),
              },
            ]}
          />
          <p className="text-xs text-ink/65">
            Run the application as mau_app (read and write data, no structure changes); use
            mau_readonly for reporting tools. See docs/B12_BATCH_NOTES.md for the commands.
          </p>
        </div>
      )}
    </Loaded>
  );
}
export default function IdentityControlsScreen() {
  const [tab, setTab] = useState("context");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Identity controls"
        intro="Where and when areas can be used, permission denials, sign-in token design, and database access."
      />
      <Tabs
        label="Identity controls"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "context", label: "Place and time rules" },
          { id: "perm", label: "Permissions" },
          { id: "signin", label: "Sign-in security" },
          { id: "db", label: "Database access" },
        ]}
      />
      <TabPanel id={tab}>
        {tab === "context" ? (
          <Context />
        ) : tab === "perm" ? (
          <Permissions />
        ) : tab === "signin" ? (
          <SignIn />
        ) : (
          <Database />
        )}
      </TabPanel>
    </div>
  );
}
