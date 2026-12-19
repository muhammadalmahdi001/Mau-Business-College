// A32 ACL013-016,021,030 — inheritance, denials, delegation, expiry, change approvals, emergency access.
import { useCallback, useEffect, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection, Badge } from "../../components/portal/Primitives";
import { apiFetch, useCurrentUserName } from "../../lib/api";

const links = [
  { to: "/admin/dashboard", label: "Dashboard" },
  { to: "/admin/access-scope", label: "Scoped access" },
  { to: "/admin/access-ops", label: "Access operations" },
];
type Expiring = {
  id: string;
  userId: string;
  scopeType: string;
  scopeId: string;
  permission: string;
  daysLeft: number;
};
type Denial = {
  id: string;
  userId: string;
  scopeType: string;
  scopeId: string;
  permission: string;
  reason: string;
};
type Deleg = { id: string; grantId: string; fromUserId: string; toUserId: string; endsAt: string };
type Change = {
  id: string;
  grantId: string;
  kind: string;
  newPermission: string | null;
  reason: string;
  status: string;
};
type Emerg = {
  id: string;
  userId: string;
  scopeType: string;
  permission: string;
  justification: string;
  expiresAt: string;
  live: boolean;
  needsReview: boolean;
};
type Why = {
  allowed: boolean;
  reason: string;
  via: { scopeType: string; permission: string; inherited: boolean } | null;
};
const send = (path: string, body: unknown, method = "POST") =>
  apiFetch(`/access-ops${path}`, { method, body: JSON.stringify(body) });
const ask = (q: string) => window.prompt(q) ?? "";
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();

export default function AdminAccessOps() {
  const userName = useCurrentUserName();
  const [err, setErr] = useState<string | null>(null);
  const [exp, setExp] = useState<Expiring[]>([]);
  const [den, setDen] = useState<Denial[]>([]);
  const [del, setDel] = useState<Deleg[]>([]);
  const [chg, setChg] = useState<Change[]>([]);
  const [em, setEm] = useState<Emerg[]>([]);
  const [why, setWhy] = useState<Why | null>(null);
  const [f, setF] = useState({
    userId: "",
    scopeType: "unit",
    scopeId: "",
    permission: "view",
    reason: "",
    grantId: "",
    toUserId: "",
    days: "7",
    kind: "extend",
    newPermission: "grade",
    hours: "2",
  });
  const load = useCallback(async () => {
    try {
      const [a, b, c, d, e] = await Promise.all([
        apiFetch<Expiring[]>("/access-ops/expiring?days=30"),
        apiFetch<Denial[]>("/access-ops/denials"),
        apiFetch<Deleg[]>("/access-ops/delegations"),
        apiFetch<Change[]>("/access-ops/changes?status=pending"),
        apiFetch<Emerg[]>("/access-ops/emergency").catch(() => [] as Emerg[]),
      ]);
      setExp(a);
      setDen(b);
      setDel(c);
      setChg(d);
      setEm(e);
      setErr(null);
    } catch (x) {
      setErr(x instanceof Error ? x.message : "Could not load.");
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const act = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      await load();
      setErr(null);
    } catch (x) {
      setErr(x instanceof Error ? x.message : "That did not work.");
    }
  };
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) =>
    setF({ ...f, [k]: e.target.value });
  return (
    <PortalShell role="Admin portal" links={links} userName={userName}>
      <h1 className="text-xl font-semibold">Access operations</h1>
      {err && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {err}
        </p>
      )}
      <PortalSection title="Work with one person's access">
        <div className="grid gap-2 sm:grid-cols-3 text-sm">
          <label>
            Person (user ID)
            <input className="input" value={f.userId} onChange={set("userId")} />
          </label>
          <label>
            Kind of item
            <select className="input" value={f.scopeType} onChange={set("scopeType")}>
              {["programme", "cohort", "unit", "assessment", "content"].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          <label>
            Item ID
            <input className="input" value={f.scopeId} onChange={set("scopeId")} />
          </label>
          <label>
            Permission
            <select className="input" value={f.permission} onChange={set("permission")}>
              {["view", "grade", "moderate", "manage", "*"].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          <label>
            Reason / justification
            <input className="input" value={f.reason} onChange={set("reason")} />
          </label>
          <label>
            Hours (emergency) / days (delegation)
            <input
              className="input"
              value={f.days}
              onChange={(e) => setF({ ...f, days: e.target.value, hours: e.target.value })}
            />
          </label>
          <label>
            Grant ID
            <input className="input" value={f.grantId} onChange={set("grantId")} />
          </label>
          <label>
            Delegate to (user ID)
            <input className="input" value={f.toUserId} onChange={set("toUserId")} />
          </label>
          <label>
            Change kind
            <select className="input" value={f.kind} onChange={set("kind")}>
              {["extend", "upgrade", "downgrade", "revoke"].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
        </div>
        <div className="mt-2 flex flex-wrap gap-2 text-sm">
          <button
            className="btn-primary"
            onClick={() =>
              void act(async () =>
                setWhy(
                  await apiFetch<Why>(
                    `/access-ops/explain?userId=${f.userId}&type=${f.scopeType}&id=${f.scopeId}&need=${f.permission === "*" ? "view" : f.permission}`,
                  ),
                ),
              )
            }
          >
            Why can/can't they?
          </button>
          <button
            className="btn-primary"
            onClick={() =>
              void act(() =>
                send("/denials", {
                  userId: f.userId,
                  scopeType: f.scopeType,
                  scopeId: f.scopeId,
                  permission: f.permission,
                  reason: f.reason,
                }),
              )
            }
          >
            Deny
          </button>
          <button
            className="btn-primary"
            onClick={() =>
              void act(() =>
                send("/delegations", {
                  grantId: f.grantId,
                  toUserId: f.toUserId,
                  endsAt: inDays(Number(f.days)),
                  reason: f.reason,
                }),
              )
            }
          >
            Delegate my access
          </button>
          <button
            className="btn-primary"
            onClick={() =>
              void act(() =>
                send("/changes", {
                  grantId: f.grantId,
                  kind: f.kind,
                  newPermission:
                    f.kind === "upgrade" || f.kind === "downgrade" ? f.permission : null,
                  newExpiresAt: f.kind === "extend" ? inDays(90) : null,
                  reason: f.reason,
                }),
              )
            }
          >
            Request change
          </button>
          <button
            className="btn-primary"
            onClick={() =>
              void act(() =>
                send("/emergency", {
                  userId: f.userId,
                  scopeType: f.scopeType,
                  scopeId: f.scopeId,
                  permission: f.permission,
                  justification: f.reason,
                  expiresAt: new Date(Date.now() + Number(f.hours) * 3_600_000).toISOString(),
                }),
              )
            }
          >
            Grant emergency access
          </button>
          <button
            className="underline"
            onClick={() =>
              void act(() => send(`/inheritance/${f.grantId}`, { inherit: false }, "PUT"))
            }
          >
            Stop grant inheriting
          </button>
          <button
            className="underline"
            onClick={() =>
              void act(() => send(`/inheritance/${f.grantId}`, { inherit: true }, "PUT"))
            }
          >
            Let grant inherit
          </button>
        </div>
        {why && (
          <p className="mt-2 text-sm">
            <Badge tone={why.allowed ? "ok" : "danger"}>
              {why.allowed ? "allowed" : "blocked"}
            </Badge>{" "}
            {why.reason}
            {why.via
              ? ` (${why.via.permission} on ${why.via.scopeType}${why.via.inherited ? ", inherited" : ""})`
              : ""}
          </p>
        )}
      </PortalSection>
      <PortalSection title="Access ending within 30 days">
        <div className="text-sm">
          <button
            className="underline"
            onClick={() => void act(() => send("/expiring/remind", {}))}
          >
            Send reminders
          </button>
        </div>
        <ul className="text-sm">
          {exp.map((x) => (
            <li key={x.id} className="border-b border-line py-1">
              {x.userId} · {x.permission} on {x.scopeType} · {x.daysLeft} day(s) left
              <button
                className="ml-2 underline"
                onClick={async () => {
                  const r = ask("Why renew?");
                  if (r)
                    await act(() =>
                      send(`/grants/${x.id}/renew`, { expiresAt: inDays(180), reason: r }),
                    );
                }}
              >
                Renew 6 months
              </button>
            </li>
          ))}
          {exp.length === 0 && <li className="text-ink/50">Nothing ending soon.</li>}
        </ul>
      </PortalSection>
      <PortalSection title="Explicit denials">
        <ul className="text-sm">
          {den.map((d) => (
            <li key={d.id} className="border-b border-line py-1">
              {d.userId} · {d.permission} on {d.scopeType} {d.scopeId} — {d.reason}
              <button
                className="ml-2 underline"
                onClick={() => void act(() => send(`/denials/${d.id}`, {}, "DELETE"))}
              >
                Lift
              </button>
            </li>
          ))}
          {den.length === 0 && <li className="text-ink/50">None.</li>}
        </ul>
      </PortalSection>
      <PortalSection title="Delegations in force">
        <ul className="text-sm">
          {del.map((d) => (
            <li key={d.id} className="border-b border-line py-1">
              {d.fromUserId} → {d.toUserId} until {d.endsAt.slice(0, 10)}
              <button
                className="ml-2 underline"
                onClick={() => void act(() => send(`/delegations/${d.id}`, {}, "DELETE"))}
              >
                End
              </button>
            </li>
          ))}
          {del.length === 0 && <li className="text-ink/50">None.</li>}
        </ul>
      </PortalSection>
      <PortalSection title="Change requests">
        <ul className="text-sm">
          {chg.map((c) => (
            <li key={c.id} className="border-b border-line py-1">
              {c.kind}
              {c.newPermission ? ` → ${c.newPermission}` : ""} · {c.reason}
              <button
                className="ml-2 underline"
                onClick={() => void act(() => send(`/changes/${c.id}/decide`, { approve: true }))}
              >
                Approve
              </button>
              <button
                className="ml-2 underline"
                onClick={async () => {
                  const n = ask("Why refused?");
                  if (n)
                    await act(() => send(`/changes/${c.id}/decide`, { approve: false, note: n }));
                }}
              >
                Refuse
              </button>
            </li>
          ))}
          {chg.length === 0 && <li className="text-ink/50">Nothing waiting.</li>}
        </ul>
      </PortalSection>
      <PortalSection title="Emergency access">
        <ul className="text-sm">
          {em.map((e) => (
            <li key={e.id} className="border-b border-line py-1">
              {e.userId} · {e.permission} on {e.scopeType} · until{" "}
              {e.expiresAt.slice(0, 16).replace("T", " ")}{" "}
              {e.live && <Badge tone="warn">live</Badge>}{" "}
              {e.needsReview && <Badge tone="danger">needs review</Badge>}
              {e.live && (
                <button
                  className="ml-2 underline"
                  onClick={() => void act(() => send(`/emergency/${e.id}/close`, {}))}
                >
                  Close now
                </button>
              )}
              {e.needsReview && (
                <button
                  className="ml-2 underline"
                  onClick={async () => {
                    const n = ask("Review: what was done, was it justified?");
                    if (n) await act(() => send(`/emergency/${e.id}/review`, { note: n }));
                  }}
                >
                  Review
                </button>
              )}
            </li>
          ))}
          {em.length === 0 && <li className="text-ink/50">None.</li>}
        </ul>
      </PortalSection>
    </PortalShell>
  );
}
