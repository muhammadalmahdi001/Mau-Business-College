import { confirmAction } from "../../lib/confirmAction"; // A30 UX003
// A19 (ADM031) — user access review: staff accounts with last sign-in, flags, and a recorded keep/deactivate decision.
import { useCallback, useEffect, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection, StatCard, Badge } from "../../components/portal/Primitives";
import { LoadingState } from "../../components/portal/StateViews";
import { apiFetch, apiFetchBlob, openOrDownloadBlob, useCurrentUserName } from "../../lib/api";
import { A18_LINKS } from "../../lib/a18-links";

type Row = {
  id: string;
  email: string;
  role: string;
  isActive: boolean;
  lastLoginAt: string | null;
  daysInactive: number;
  mfaEnabled: boolean;
  flags: string[];
  lastReviewAt: string | null;
  lastDecision: string | null;
};
type Data = {
  staleDays: number;
  summary: {
    accounts: number;
    neverSignedIn: number;
    stale: number;
    noMfa: number;
    reviewDue: number;
  };
  rows: Row[];
};
const links = [
  { to: "/admin/dashboard", label: "Dashboard" },
  { to: "/admin/users", label: "Users & RBAC" },
  { to: "/admin/audit-log", label: "Audit Log" },
  ...A18_LINKS,
];
const LABEL: Record<string, string> = {
  never_signed_in: "Never signed in",
  stale: "No recent sign-in",
  privileged_stale: "Privileged account idle",
  no_mfa: "Privileged, no MFA",
  review_due: "Review due",
};
const field = "border border-line bg-white px-3 py-2 text-sm";

export default function AdminAccessReview() {
  const userName = useCurrentUserName();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [note, setNote] = useState<Record<string, string>>({});
  const [flagged, setFlagged] = useState(true);
  const [days, setDays] = useState(90);
  const [msg, setMsg] = useState("");

  const load = useCallback(() => {
    apiFetch<Data>(`/access-review?staleDays=${days}&flagged=${flagged}`)
      .then((d) => {
        setData(d);
        setError("");
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Could not load the access review."));
  }, [days, flagged]);
  useEffect(() => {
    load();
  }, [load]);

  async function decide(r: Row, decision: "keep" | "deactivate") {
    setMsg("");
    setError("");
    if (
      decision === "deactivate" &&
      !(await confirmAction(`Deactivate ${r.email}? Their sessions end immediately.`))
    )
      return;
    try {
      await apiFetch(`/access-review/${r.id}/decision`, {
        method: "POST",
        body: JSON.stringify({ decision, note: note[r.id] ?? "" }),
      });
      setMsg(
        decision === "keep"
          ? `${r.email} kept; next review in 180 days.`
          : `${r.email} deactivated.`,
      );
      setNote((n) => ({ ...n, [r.id]: "" }));
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not record the decision.");
    }
  }
  async function download() {
    try {
      const { blob, filename } = await apiFetchBlob(`/access-review/export.csv?staleDays=${days}`);
      openOrDownloadBlob(blob, filename ?? "access-review.csv");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not export.");
    }
  }

  return (
    <PortalShell role="Admin portal" links={links} userName={userName}>
      <h1 className="font-display text-2xl">User access review</h1>
      <p className="mt-2 max-w-prose text-sm text-ink/60">
        Staff accounts that have not signed in, privileged accounts without MFA, and accounts due a
        review. Each decision is recorded with your name and the reason. Keeping an account silences
        its sign-in flags for 180 days; deactivating ends its sessions at once.
      </p>
      {error && (
        <p className="mt-4 text-sm text-navy-dark" role="alert">
          {error}
        </p>
      )}
      {msg && <p className="mt-4 text-sm text-forest">{msg}</p>}
      {data && (
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <StatCard label="Staff accounts" value={data.summary.accounts} />
          <StatCard label="Never signed in" value={data.summary.neverSignedIn} />
          <StatCard label="Idle" value={data.summary.stale} />
          <StatCard label="Privileged, no MFA" value={data.summary.noMfa} />
          <StatCard label="Review due" value={data.summary.reviewDue} />
        </div>
      )}
      <div className="mt-6 flex flex-wrap items-end gap-4">
        <label className="text-xs text-ink/60">
          Idle after
          <select
            className={`${field} mt-1 block`}
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
          >
            {[30, 60, 90, 180].map((d) => (
              <option key={d} value={d}>
                {d} days
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={flagged} onChange={(e) => setFlagged(e.target.checked)} />{" "}
          Flagged accounts only
        </label>
        <button type="button" className="btn-primary" onClick={download}>
          Export CSV
        </button>
      </div>
      <div className="mt-6">
        <PortalSection title="Accounts">
          {!data && !error && <LoadingState />}
          {data && data.rows.length === 0 && (
            <p className="text-sm text-ink/50">Nothing needs review.</p>
          )}
          {data && data.rows.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-line text-ink/50">
                    <th className="pb-3 pr-4 font-medium">Account</th>
                    <th className="pb-3 pr-4 font-medium">Last sign-in</th>
                    <th className="pb-3 pr-4 font-medium">Flags</th>
                    <th className="pb-3 font-medium">Decision</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {data.rows.map((r) => (
                    <tr key={r.id}>
                      <td className="py-3 pr-4">
                        <div>{r.email}</div>
                        <div className="font-mono text-xs text-ink/50">
                          {r.role}
                          {r.isActive ? "" : " · deactivated"}
                        </div>
                      </td>
                      <td className="py-3 pr-4 text-ink/60">
                        {r.lastLoginAt
                          ? `${new Date(r.lastLoginAt).toLocaleDateString()} (${r.daysInactive} d ago)`
                          : "Never"}
                      </td>
                      <td className="py-3 pr-4">
                        <div className="flex flex-wrap gap-1">
                          {r.flags.map((f) => (
                            <Badge key={f} tone={f === "review_due" ? "neutral" : "warn"}>
                              {LABEL[f] ?? f}
                            </Badge>
                          ))}
                        </div>
                        {r.lastReviewAt && (
                          <div className="mt-1 text-xs text-ink/50">
                            Last review: {r.lastDecision},{" "}
                            {new Date(r.lastReviewAt).toLocaleDateString()}
                          </div>
                        )}
                      </td>
                      <td className="py-3">
                        {r.isActive && (
                          <div className="flex flex-wrap items-center gap-2">
                            <input
                              className={`${field} w-52`}
                              placeholder="Reason (required to deactivate)"
                              maxLength={500}
                              value={note[r.id] ?? ""}
                              onChange={(e) => setNote((n) => ({ ...n, [r.id]: e.target.value }))}
                            />
                            <button
                              type="button"
                              className="border border-line px-3 py-2 text-sm"
                              onClick={() => decide(r, "keep")}
                            >
                              Keep
                            </button>
                            <button
                              type="button"
                              className="border border-red-300 px-3 py-2 text-sm text-red-700"
                              onClick={() => decide(r, "deactivate")}
                            >
                              Deactivate
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </PortalSection>
      </div>
    </PortalShell>
  );
}
