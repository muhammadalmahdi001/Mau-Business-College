// A31 IAM023/025 — admin feed of flagged sign-ins, with sign-out-everywhere for the account.
import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "../../lib/api";
import { confirmAction } from "../../lib/confirmAction";

type Row = {
  id: string;
  userId: string;
  email: string;
  role: string;
  at: string;
  ip: string | null;
  device: string | null;
  flags: string[];
};
export default function SuspiciousLoginsPanel() {
  const [rows, setRows] = useState<Row[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      setRows(await apiFetch<Row[]>("/security-events/suspicious"));
      setErr(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not load.");
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  async function revoke(r: Row) {
    if (!(await confirmAction(`Sign ${r.email} out on every device?`))) return;
    try {
      await apiFetch(`/security-events/user/${r.userId}/revoke-sessions`, { method: "POST" });
      setMsg(`${r.email} was signed out everywhere.`);
      setErr(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not revoke.");
    }
  }
  return (
    <section className="text-sm" aria-label="Flagged sign-ins">
      {err && (
        <p role="alert" className="text-red-700">
          {err}
        </p>
      )}
      {msg && (
        <p role="status" className="text-green-800">
          {msg}
        </p>
      )}
      <ul>
        {rows.map((r) => (
          <li key={r.id} className="border-b border-line py-1">
            {r.email} ({r.role}) · {new Date(r.at).toLocaleString()} · {r.device} · {r.ip} ·{" "}
            <strong>{r.flags.join(", ").replace(/_/g, " ")}</strong>{" "}
            <button className="ml-2 underline" onClick={() => void revoke(r)}>
              Sign out everywhere
            </button>
          </li>
        ))}
        {rows.length === 0 && (
          <li className="text-ink/50">No flagged sign-ins in the last 14 days.</li>
        )}
      </ul>
    </section>
  );
}
