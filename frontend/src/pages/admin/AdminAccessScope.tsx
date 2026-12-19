// A31 ACL004-008/011/012/020/022/023/024 — scoped access: grant, approve, review, inspect, watch for refused attempts.
import { useCallback, useEffect, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection, Badge } from "../../components/portal/Primitives";
import { apiFetch, useCurrentUserName } from "../../lib/api";
import { confirmAction } from "../../lib/confirmAction";

type Grant = {
  id: string;
  userId: string;
  email: string;
  scopeType: string;
  scopeId: string;
  permission: string;
  status: string;
  expiresAt: string | null;
  note: string | null;
  daysSinceReview?: number;
};
type Eff = {
  email: string;
  role: string;
  restrictedTypes: string[];
  scopes: { scopeType: string; scopeId: string; permissions: string[] }[];
  pendingApproval: number;
};
type Burst = { userId: string; email: string; count: number; lastAt: string };
const links = [
  { to: "/admin/dashboard", label: "Dashboard" },
  { to: "/admin/access-scope", label: "Scoped access" },
];

export default function AdminAccessScope() {
  const userName = useCurrentUserName();
  const [grants, setGrants] = useState<Grant[]>([]);
  const [due, setDue] = useState<Grant[]>([]);
  const [bursts, setBursts] = useState<Burst[]>([]);
  const [eff, setEff] = useState<Eff | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [f, setF] = useState({
    userId: "",
    scopeType: "programme",
    scopeId: "",
    permission: "view",
    expiresAt: "",
    note: "",
  });
  const [lookup, setLookup] = useState("");
  const load = useCallback(async () => {
    try {
      const [g, d] = await Promise.all([
        apiFetch<Grant[]>("/access-scope/grants"),
        apiFetch<Grant[]>("/access-scope/review").catch(() => [] as Grant[]),
      ]);
      setGrants(g);
      setDue(d);
      setBursts(await apiFetch<Burst[]>("/access-scope/denials").catch(() => [] as Burst[]));
      setErr(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not load.");
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const act = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "That did not work.");
    }
  };
  async function create(e: React.FormEvent) {
    e.preventDefault();
    await act(() =>
      apiFetch("/access-scope/grants", {
        method: "POST",
        body: JSON.stringify({
          ...f,
          expiresAt: f.expiresAt ? new Date(f.expiresAt).toISOString() : null,
          note: f.note || null,
        }),
      }).then(() => setF({ ...f, scopeId: "", note: "" })),
    );
  }
  async function inspect() {
    try {
      setEff(await apiFetch<Eff>(`/access-scope/effective/${encodeURIComponent(lookup.trim())}`));
      setErr(null);
    } catch (e) {
      setEff(null);
      setErr(e instanceof Error ? e.message : "Not found.");
    }
  }
  return (
    <PortalShell role="Admin portal" links={links} userName={userName}>
      <h1 className="text-xl font-semibold">Scoped access</h1>
      <p className="text-sm text-ink/60">
        Someone with no grants keeps their role's normal reach. Once they hold grants for a level
        (for example programmes), they are limited to those.
      </p>
      {err && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {err}
        </p>
      )}
      <PortalSection title="Grant access">
        <form className="grid gap-2 sm:grid-cols-3 text-sm" onSubmit={create}>
          <label>
            User ID
            <input
              className="input"
              value={f.userId}
              onChange={(e) => setF({ ...f, userId: e.target.value })}
              required
            />
          </label>
          <label>
            Level
            <select
              className="input"
              value={f.scopeType}
              onChange={(e) => setF({ ...f, scopeType: e.target.value })}
            >
              {["programme", "cohort", "unit", "assessment", "content"].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          <label>
            Item ID
            <input
              className="input"
              value={f.scopeId}
              onChange={(e) => setF({ ...f, scopeId: e.target.value })}
              required
            />
          </label>
          <label>
            Permission
            <select
              className="input"
              value={f.permission}
              onChange={(e) => setF({ ...f, permission: e.target.value })}
            >
              {["view", "grade", "moderate", "manage"].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          <label>
            Expires
            <input
              type="date"
              className="input"
              value={f.expiresAt}
              onChange={(e) => setF({ ...f, expiresAt: e.target.value })}
            />
          </label>
          <label>
            Note
            <input
              className="input"
              value={f.note}
              onChange={(e) => setF({ ...f, note: e.target.value })}
            />
          </label>
          <button className="btn-primary sm:col-span-3">Grant</button>
        </form>
        <p className="mt-1 text-xs text-ink/60">
          Programme “manage” and assessment “moderate” need a second person to approve.
        </p>
      </PortalSection>
      <PortalSection title="Grants">
        <ul className="text-sm">
          {grants.map((g) => (
            <li key={g.id} className="border-b border-line py-1">
              {g.email} · {g.permission} on {g.scopeType} {g.scopeId}{" "}
              <Badge tone={g.status === "active" ? "ok" : "warn"}>
                {g.status.replace("_", " ")}
              </Badge>
              {g.status === "pending_approval" && (
                <>
                  <button
                    className="ml-2 underline"
                    onClick={() =>
                      void act(() =>
                        apiFetch(`/access-scope/grants/${g.id}/approve`, { method: "POST" }),
                      )
                    }
                  >
                    Approve
                  </button>
                  <button
                    className="ml-2 underline"
                    onClick={() =>
                      void act(() =>
                        apiFetch(`/access-scope/grants/${g.id}/reject`, { method: "POST" }),
                      )
                    }
                  >
                    Reject
                  </button>
                </>
              )}
              {(g.status === "active" || g.status === "pending_approval") && (
                <button
                  className="ml-2 underline"
                  onClick={async () => {
                    if (await confirmAction("Remove this access?"))
                      await act(() =>
                        apiFetch(`/access-scope/grants/${g.id}`, { method: "DELETE" }),
                      );
                  }}
                >
                  Remove
                </button>
              )}
            </li>
          ))}
          {grants.length === 0 && <li className="text-ink/50">No grants yet.</li>}
        </ul>
      </PortalSection>
      <PortalSection title="Due for review (6 months+)">
        <ul className="text-sm">
          {due.map((g) => (
            <li key={g.id} className="border-b border-line py-1">
              {g.email} · {g.permission} on {g.scopeType} {g.scopeId} · {g.daysSinceReview} days
              <button
                className="ml-2 underline"
                onClick={() =>
                  void act(() =>
                    apiFetch(`/access-scope/review/${g.id}`, {
                      method: "POST",
                      body: JSON.stringify({ keep: true }),
                    }),
                  )
                }
              >
                Keep
              </button>
              <button
                className="ml-2 underline"
                onClick={() =>
                  void act(() =>
                    apiFetch(`/access-scope/review/${g.id}`, {
                      method: "POST",
                      body: JSON.stringify({ keep: false }),
                    }),
                  )
                }
              >
                Remove
              </button>
            </li>
          ))}
          {due.length === 0 && <li className="text-ink/50">Nothing due.</li>}
        </ul>
      </PortalSection>
      <PortalSection title="What can this person do?">
        <div className="flex gap-2">
          <input
            className="input"
            aria-label="User ID"
            placeholder="User ID"
            value={lookup}
            onChange={(e) => setLookup(e.target.value)}
          />
          <button className="btn-secondary" onClick={() => void inspect()}>
            Inspect
          </button>
        </div>
        {eff && (
          <div className="mt-2 text-sm">
            <p>
              {eff.email} · {eff.role}
              {eff.restrictedTypes.length
                ? ` · limited at: ${eff.restrictedTypes.join(", ")}`
                : " · no scope limits (role default)"}
              {eff.pendingApproval ? ` · ${eff.pendingApproval} waiting approval` : ""}
            </p>
            <ul>
              {eff.scopes.map((s) => (
                <li key={s.scopeType + s.scopeId}>
                  {s.scopeType} {s.scopeId}: {s.permissions.join(", ")}
                </li>
              ))}
            </ul>
          </div>
        )}
      </PortalSection>
      <PortalSection title="Repeated refused access (last 24h)">
        <ul className="text-sm">
          {bursts.map((b) => (
            <li key={b.userId}>
              {b.email}: {b.count} refused attempts, last {new Date(b.lastAt).toLocaleTimeString()}
            </li>
          ))}
          {bursts.length === 0 && <li className="text-ink/50">None.</li>}
        </ul>
      </PortalSection>
    </PortalShell>
  );
}
