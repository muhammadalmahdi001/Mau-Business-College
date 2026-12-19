// A31 REG014-021 — export audit-ready evidence packs and prove they have not changed.
import { useCallback, useEffect, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection, Badge } from "../../components/portal/Primitives";
import { apiFetch, useCurrentUserName } from "../../lib/api";
import { getToken } from "../../lib/token-store";

type Pack = {
  id: string;
  kinds: string[];
  fromDate: string;
  toDate: string;
  purpose: string;
  sha256: string;
  counts: Record<string, number>;
  createdAt: string;
};
const LABEL: Record<string, string> = {
  learning: "Learning records",
  assessment: "Assessment records",
  moderation: "Moderation records",
  grade_change: "Grade-change records",
  competency: "Competency records",
  trainer_activity: "Trainer activity",
};
const links = [
  { to: "/admin/dashboard", label: "Dashboard" },
  { to: "/admin/audit-packs", label: "Audit packs" },
];

export default function AdminAuditPacks() {
  const userName = useCurrentUserName();
  const [kinds, setKinds] = useState<string[]>([]);
  const [pick, setPick] = useState<string[]>([]);
  const [packs, setPacks] = useState<Pack[]>([]);
  const [f, setF] = useState({ from: "", to: "", purpose: "" });
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [claimed, setClaimed] = useState<Record<string, string>>({});
  const load = useCallback(async () => {
    try {
      const [a, p] = await Promise.all([
        apiFetch<{ kinds: string[] }>("/audit-packs/allowed"),
        apiFetch<Pack[]>("/audit-packs"),
      ]);
      setKinds(a.kinds);
      setPacks(p);
      setErr(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not load.");
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  async function make(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    try {
      const r = await apiFetch<{ sha256: string; truncated: string[] }>("/audit-packs", {
        method: "POST",
        body: JSON.stringify({
          kinds: pick,
          from: new Date(f.from).toISOString(),
          to: new Date(`${f.to}T23:59:59`).toISOString(),
          purpose: f.purpose,
        }),
      });
      setMsg(
        `Pack created. Fingerprint ${r.sha256.slice(0, 16)}…${r.truncated.length ? ` Over the row limit, so some records were cut off in: ${r.truncated.join(", ")}. Choose a shorter period.` : ""}`,
      );
      setErr(null);
      await load();
    } catch (x) {
      setErr(x instanceof Error ? x.message : "Could not create the pack.");
    }
  }
  async function download(id: string) {
    const token = getToken();
    const r = await fetch(`/api/audit-packs/${id}/download`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!r.ok) {
      setErr("Could not download.");
      return;
    }
    const url = URL.createObjectURL(await r.blob());
    const a = document.createElement("a");
    a.href = url;
    a.download = `audit-pack-${id}.json`;
    a.click();
    URL.revokeObjectURL(url);
    await load();
  }
  async function verify(id: string) {
    try {
      const r = await apiFetch<{ storedIntact: boolean; claimedMatches: boolean | null }>(
        `/audit-packs/${id}/verify`,
        { method: "POST", body: JSON.stringify({ sha256: claimed[id] || null }) },
      );
      setMsg(
        r.storedIntact
          ? r.claimedMatches === false
            ? "The stored pack is intact, but the fingerprint you entered does NOT match it."
            : "Verified: the stored pack is unchanged" +
              (r.claimedMatches ? " and matches your fingerprint." : ".")
          : "WARNING: the stored pack no longer matches its fingerprint.",
      );
      setErr(null);
    } catch (x) {
      setErr(x instanceof Error ? x.message : "Could not verify.");
    }
  }
  return (
    <PortalShell role="Admin portal" links={links} userName={userName}>
      <h1 className="text-xl font-semibold">Audit-ready evidence packs</h1>
      {err && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {err}
        </p>
      )}
      {msg && (
        <p role="status" className="mt-2 text-sm text-green-800">
          {msg}
        </p>
      )}
      <PortalSection title="Create a pack">
        <form className="grid gap-2 text-sm sm:grid-cols-2" onSubmit={make}>
          <fieldset className="sm:col-span-2">
            <legend className="text-xs font-semibold">
              Records to include (your role may export {kinds.length})
            </legend>
            {kinds.map((k) => (
              <label key={k} className="mr-4 inline-flex items-center gap-1">
                <input
                  type="checkbox"
                  checked={pick.includes(k)}
                  onChange={() =>
                    setPick(pick.includes(k) ? pick.filter((x) => x !== k) : [...pick, k])
                  }
                />
                {LABEL[k] ?? k}
              </label>
            ))}
            {kinds.length === 0 && (
              <span className="text-ink/50">Your role cannot export evidence packs.</span>
            )}
          </fieldset>
          <label>
            From
            <input
              type="date"
              className="input"
              value={f.from}
              onChange={(e) => setF({ ...f, from: e.target.value })}
              required
            />
          </label>
          <label>
            To
            <input
              type="date"
              className="input"
              value={f.to}
              onChange={(e) => setF({ ...f, to: e.target.value })}
              required
            />
          </label>
          <label className="sm:col-span-2">
            Why do you need it?
            <input
              className="input"
              value={f.purpose}
              onChange={(e) => setF({ ...f, purpose: e.target.value })}
              required
              minLength={10}
            />
          </label>
          <button className="btn-primary sm:col-span-2" disabled={!pick.length}>
            Create pack
          </button>
        </form>
      </PortalSection>
      <PortalSection title="Previous exports">
        <ul className="text-sm">
          {packs.map((p) => (
            <li key={p.id} className="border-b border-line py-2">
              <p>
                {p.kinds.map((k) => LABEL[k] ?? k).join(", ")} ·{" "}
                {new Date(p.fromDate).toLocaleDateString()} –{" "}
                {new Date(p.toDate).toLocaleDateString()}{" "}
                <Badge tone="neutral">
                  {Object.values(p.counts).reduce((a, b) => a + b, 0)} rows
                </Badge>
              </p>
              <p className="text-xs text-ink/60">
                {p.purpose} · {new Date(p.createdAt).toLocaleString()} ·{" "}
                <span className="font-mono">{p.sha256.slice(0, 16)}…</span>
              </p>
              <div className="mt-1 flex flex-wrap gap-1">
                <button className="btn-secondary" onClick={() => void download(p.id)}>
                  Download
                </button>
                <input
                  className="input w-64"
                  aria-label="Fingerprint to check"
                  placeholder="Paste a fingerprint to check"
                  value={claimed[p.id] ?? ""}
                  onChange={(e) => setClaimed({ ...claimed, [p.id]: e.target.value })}
                />
                <button className="btn-secondary" onClick={() => void verify(p.id)}>
                  Verify
                </button>
              </div>
            </li>
          ))}
          {packs.length === 0 && <li className="text-ink/50">No exports yet.</li>}
        </ul>
      </PortalSection>
    </PortalShell>
  );
}
