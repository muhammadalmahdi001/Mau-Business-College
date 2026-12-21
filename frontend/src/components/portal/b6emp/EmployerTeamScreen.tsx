// B6 EMP-010 organisation users and supervisor assignments (employer portal).
// Routes called: GET /registry-b6-emp/team, /team/assignments; POST /team/members, /team/members/:id/role, /team/members/:id/remove, /team/assignments, /team/assignments/:id/end
import { useState } from "react";
import { confirmAction } from "../../../lib/confirmAction";
import { Loaded, Tabs, TabPanel, useGet, day, words } from "../ui51";
import { Card, Field } from "../ui56";
import { Banner, DataTable, Empty, Hint, PageHeader, ToneBadge, type Column } from "../ui57";
import { ActionButton, SelectField, tone } from "../b3shared";
import { Item, useDo } from "../b6shared/b6kit";

const BASE = "/registry-b6-emp";
type Member = {
  id: string;
  name: string;
  email: string;
  orgRole: string;
  status: string;
  addedAt: string | null;
  trainees: number;
  isMe: boolean;
  legacy: boolean;
};
type Team = {
  employer: string;
  me: { orgRole: string; canManage: boolean };
  roles: { id: string; label: string; hint?: string }[];
  members: Member[];
  invites: { id: string; email: string; orgRole: string; expiresAt: string }[];
};
type Assign = {
  supervisors: { userId: string; name: string; orgRole: string }[];
  items: {
    id: string;
    trainee: string;
    startDate: string;
    endDate: string;
    status: string;
    legacySupervisor: string | null;
    assigned: { id: string; userId: string; name: string }[];
  }[];
};

export default function EmployerTeamScreen() {
  const [tab, setTab] = useState("team");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Your team"
        intro="Add the people who work with our trainees and decide which trainees each supervisor can see."
      />
      <Tabs
        label="Team"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "team", label: "People" },
          { id: "assign", label: "Who supervises whom" },
        ]}
      />
      <TabPanel id={tab}>{tab === "team" ? <People /> : <Assignments />}</TabPanel>
    </div>
  );
}
function People() {
  const q = useGet<Team>(`${BASE}/team`);
  const [pw, setPw] = useState<{ email: string; password: string; note: string } | null>(null);
  return (
    <Loaded q={q}>
      {(d) => (
        <div className="space-y-4">
          {pw && (
            <Banner tone="warn" title={`Temporary password for ${pw.email}`}>
              <p className="font-mono text-base">{pw.password}</p>
              <p>{pw.note}</p>
              <button
                type="button"
                className="mt-1 min-h-[44px] text-sm underline"
                onClick={() => setPw(null)}
              >
                I have passed it on
              </button>
            </Banner>
          )}
          <p className="text-sm text-ink/70">
            {d.employer} — you are {words(d.me.orgRole)}.
          </p>
          {d.me.canManage && <AddMember d={d} reload={q.reload} onPw={setPw} />}
          <MemberTable d={d} reload={q.reload} />
          {d.invites.length > 0 && (
            <Card title="Waiting to join">
              {d.invites.map((i) => (
                <p key={i.id} className="text-sm">
                  {i.email} as {words(i.orgRole)} — expires {day(i.expiresAt)}
                </p>
              ))}
            </Card>
          )}
        </div>
      )}
    </Loaded>
  );
}
function AddMember({
  d,
  reload,
  onPw,
}: {
  d: Team;
  reload: () => void;
  onPw: (p: { email: string; password: string; note: string } | null) => void;
}) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("supervisor");
  const act = useDo(reload);
  const why = !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())
    ? "Enter a valid email address."
    : "";
  const go = async () => {
    const { apiFetch } = await import("../../../lib/api");
    try {
      const r = await apiFetch<{
        newAccount: boolean;
        temporaryPassword: string | null;
        note: string | null;
      }>(`${BASE}/team/members`, {
        method: "POST",
        body: JSON.stringify({ email: email.trim(), orgRole: role }),
      });
      onPw(
        r.temporaryPassword
          ? { email: email.trim(), password: r.temporaryPassword, note: r.note ?? "" }
          : null,
      );
      setEmail("");
      reload();
    } catch (e) {
      await act.run(`${BASE}/team/members`, "POST", { email: email.trim(), orgRole: role });
      void e;
    }
  };
  return (
    <Card title="Add a person">
      {act.view}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Email" type="email" value={email} onChange={setEmail} max={200} />
        <SelectField
          label="Role"
          value={role}
          options={d.roles.filter((r) => r.id !== "owner" || d.me.orgRole === "owner")}
          onChange={setRole}
        />
      </div>
      <Hint>
        {d.roles.find((r) => r.id === role)?.hint ??
          "Supervisors see only the trainees assigned to them."}
      </Hint>
      <ActionButton disabled={!!why} why={why} onClick={() => void go()}>
        Add to team
      </ActionButton>
    </Card>
  );
}
function MemberTable({ d, reload }: { d: Team; reload: () => void }) {
  const act = useDo(reload);
  const cols: Column<Member>[] = [
    {
      key: "n",
      head: "Person",
      cell: (m) => (
        <span>
          {m.name}
          {m.isMe ? " (you)" : ""}
          <span className="block text-xs text-ink/60">{m.email}</span>
        </span>
      ),
    },
    {
      key: "r",
      head: "Role",
      cell: (m) =>
        d.me.canManage && !m.isMe && !m.legacy ? (
          <select
            aria-label={`Role for ${m.name}`}
            className="input"
            value={m.orgRole}
            onChange={(e) =>
              void act.run(
                `${BASE}/team/members/${m.id}/role`,
                "POST",
                { orgRole: e.target.value },
                "Role changed.",
              )
            }
          >
            {d.roles.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label}
              </option>
            ))}
          </select>
        ) : (
          words(m.orgRole)
        ),
    },
    { key: "t", head: "Trainees", cell: (m) => m.trainees },
    {
      key: "s",
      head: "Status",
      cell: (m) => <ToneBadge text={words(m.status)} tone={tone(m.status)} />,
    },
    {
      key: "x",
      head: "",
      cell: (m) =>
        d.me.canManage && !m.isMe && !m.legacy ? (
          <button
            type="button"
            className="min-h-[44px] text-sm text-red-700 underline"
            onClick={async () => {
              if (await confirmAction(`Remove ${m.name} from your team? They lose access at once.`))
                void act.run(`${BASE}/team/members/${m.id}/remove`, "POST", {}, "Removed.");
            }}
          >
            Remove
          </button>
        ) : null,
    },
  ];
  return (
    <>
      {act.view}
      <DataTable
        columns={cols}
        rows={d.members}
        rowKey={(m) => m.id}
        caption="Team members"
        empty="No one else is on your team yet."
      />
    </>
  );
}
function Assignments() {
  const q = useGet<Assign>(`${BASE}/team/assignments`);
  const act = useDo(q.reload);
  const [pick, setPick] = useState<Record<string, string>>({});
  return (
    <Loaded q={q}>
      {(d) => (
        <div className="space-y-3">
          {act.view}
          <Banner tone="neutral" title="Why this matters">
            A supervisor sees only the trainees assigned to them. Owners and managers see all.
          </Banner>
          {d.items.length === 0 && <Empty>No trainees are placed with you at the moment.</Empty>}
          {d.items.map((p) => (
            <Item
              key={p.id}
              title={p.trainee}
              sub={`${day(p.startDate)} to ${day(p.endDate)}`}
              badges={<ToneBadge text={words(p.status)} tone={tone(p.status)} />}
            >
              {p.assigned.length === 0 ? (
                <p className="text-ink/70">
                  No supervisor assigned
                  {p.legacySupervisor ? ` (the placement form names ${p.legacySupervisor})` : ""}.
                </p>
              ) : (
                <ul className="space-y-1">
                  {p.assigned.map((a) => (
                    <li key={a.id} className="flex items-center gap-3">
                      {a.name}
                      <button
                        type="button"
                        className="min-h-[44px] text-sm underline"
                        onClick={() =>
                          void act.run(
                            `${BASE}/team/assignments/${a.id}/end`,
                            "POST",
                            {},
                            "Assignment ended.",
                          )
                        }
                      >
                        End
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <div className="flex flex-wrap items-end gap-3">
                <SelectField
                  label="Add a supervisor"
                  value={pick[p.id] ?? ""}
                  options={[
                    { id: "", label: "Choose…" },
                    ...d.supervisors
                      .filter((s) => !p.assigned.some((a) => a.userId === s.userId))
                      .map((s) => ({ id: s.userId, label: s.name })),
                  ]}
                  onChange={(v) => setPick({ ...pick, [p.id]: v })}
                />
                <ActionButton
                  busy={act.busy}
                  disabled={!pick[p.id]}
                  why="Choose a person."
                  onClick={() =>
                    void act
                      .run(
                        `${BASE}/team/assignments`,
                        "POST",
                        { placementId: p.id, userId: pick[p.id] },
                        "Supervisor assigned.",
                      )
                      .then(() => setPick({ ...pick, [p.id]: "" }))
                  }
                >
                  Assign
                </ActionButton>
              </div>
            </Item>
          ))}
        </div>
      )}
    </Loaded>
  );
}
