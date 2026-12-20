import { useState } from "react";
import { api } from "../../api/client";
import { useAsync, useTitle } from "../../lib/hooks";
import { fmtDateTime, fmtRel, initials } from "../../lib/format";
import { PERMISSION_LABEL, ROLE_LABEL } from "../../lib/labels";
import { useSession } from "../../state/session";
import { AsyncView, Badge, Card, Empty, PageHead, Segmented, StatusBadge, Table, TextInput } from "../../ui/kit";

const ROLES = ["student", "trainer", "staff", "registrar", "admin"];
const ROLE_BLURB: Record<string, string> = {
  student: "Learns with the tutor, uses the assistant and reads approved knowledge.",
  trainer: "Everything a learner can do, plus builds courses, question banks and sees cohort analytics.",
  staff: "Uses documents, research and data analysis tools for college work.",
  registrar: "Manages knowledge, approvals and academic records.",
  admin: "Runs the platform: settings, models, access and audit.",
};

export default function People() {
  useTitle("People & access");
  const { can, me } = useSession();
  const [role, setRole] = useState("all");
  const [q, setQ] = useState("");
  const users = useAsync(() => api.get<any[]>("/admin/users", { role: role === "all" ? undefined : role }), [role]);
  const tenants = useAsync(() => api.get<any[]>("/admin/tenants"), [], can("platform.admin"));
  const rows = (users.data || []).filter((u) => `${u.display_name} ${u.email}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="page">
      <PageHead
        eyebrow="Administration"
        title="People & access"
        lead="Who can sign in to Spandrel, and what each role is allowed to do. Accounts are created automatically from the college portal."
      />
      <div className="col gap-lg">
        <Card
          title="People"
          actions={
            <div className="row gap-sm">
              <TextInput
                placeholder="Search by name or email"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                style={{ width: 240 }}
              />
              <Segmented
                value={role}
                onChange={setRole}
                options={[
                  { value: "all", label: "Everyone" },
                  ...ROLES.map((r) => ({ value: r, label: ROLE_LABEL[r] })),
                ]}
              />
            </div>
          }
        >
          <AsyncView state={users}>
            {() => (
              <Table
                rows={rows}
                rowKey={(r) => r.id}
                cols={[
                  {
                    key: "n",
                    head: "Name",
                    render: (r) => (
                      <div className="row gap-sm">
                        <span className="avatar">{initials(r.display_name)}</span>
                        <div>
                          <b>{r.display_name}</b>
                          {r.id === me?.user_id && <span className="muted small"> · you</span>}
                          <div className="muted small">{r.email}</div>
                        </div>
                      </div>
                    ),
                  },
                  { key: "r", head: "Role", render: (r) => <Badge>{ROLE_LABEL[r.role] || r.role}</Badge> },
                  { key: "s", head: "Status", render: (r) => <StatusBadge status={r.status} /> },
                  {
                    key: "l",
                    head: "Last seen",
                    render: (r) =>
                      r.last_seen ? (
                        <span title={fmtDateTime(r.last_seen)}>{fmtRel(r.last_seen)}</span>
                      ) : (
                        <span className="muted">Never</span>
                      ),
                  },
                ]}
                empty="No one matches."
              />
            )}
          </AsyncView>
        </Card>
        <Card title="What each role can do" sub="Access follows the role assigned by the college portal">
          <div className="grid g3">
            {ROLES.map((r) => {
              const perms = me?.role === "admin" && r === "admin" ? me.permissions : null;
              return (
                <div key={r} className="cite-card">
                  <div className="row between">
                    <b>{ROLE_LABEL[r]}</b>
                    <Badge kind={r === "admin" ? "warn" : ""}>
                      {(users.data || []).filter((u) => u.role === r).length} people
                    </Badge>
                  </div>
                  <div className="muted small mt-sm">{ROLE_BLURB[r]}</div>
                  {perms && (
                    <div className="row wrap gap-sm mt">
                      {perms.map((p: string) => (
                        <span key={p} className="tag">
                          {PERMISSION_LABEL[p] || p}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </Card>
        {can("platform.admin") && (
          <Card title="Institution">
            <AsyncView state={tenants}>
              {(t) =>
                t.length ? (
                  <Table
                    compact
                    rows={t}
                    rowKey={(r) => r.id}
                    cols={[
                      { key: "n", head: "Name", render: (r) => <b>{r.name}</b> },
                      { key: "s", head: "Status", render: (r) => <StatusBadge status={r.status} /> },
                      { key: "c", head: "Since", render: (r) => fmtDateTime(r.created_at) },
                    ]}
                  />
                ) : (
                  <Empty title="No institutions" />
                )
              }
            </AsyncView>
          </Card>
        )}
      </div>
    </div>
  );
}
