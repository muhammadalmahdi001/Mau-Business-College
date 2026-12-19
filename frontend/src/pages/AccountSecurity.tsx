// A31 IAM024/038 — any signed-in user: devices, recent sign-ins, password history, sign out everywhere.
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { apiFetch } from "../lib/api";
import { confirmAction } from "../lib/confirmAction";
import { clearToken } from "../lib/token-store";

type Act = {
  devices: {
    deviceId: string;
    label: string;
    lastSeen: string;
    signIns: number;
    lastIp: string | null;
  }[];
  recent: {
    id: string;
    kind: string;
    at: string;
    ip: string | null;
    device: string | null;
    flags: string[];
  }[];
  passwordChanges: { kind: string; at: string }[];
  passwordAgeDays: number | null;
};
const KIND: Record<string, string> = {
  login_success: "Signed in",
  login_failed: "Failed sign-in",
  password_changed: "Password changed",
  password_reset: "Password reset",
  sessions_revoked: "Signed out everywhere",
};
const FLAG: Record<string, string> = {
  new_device: "New device",
  new_network: "New network",
  after_failures: "After failed attempts",
  rapid_network_change: "Fast network change",
};

export default function AccountSecurity() {
  const [a, setA] = useState<Act | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      setA(await apiFetch<Act>("/security-events/mine"));
      setErr(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not load.");
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  async function everywhere() {
    if (!(await confirmAction("Sign out on every device? You will need to sign in again."))) return;
    try {
      await apiFetch("/auth/logout-all", { method: "POST" });
      clearToken();
      window.location.href = "/login";
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not sign out.");
    }
  }
  return (
    <main className="mx-auto max-w-3xl p-4 text-sm">
      <Link className="underline" to="/">
        ← Back
      </Link>
      <h1 className="mt-2 text-xl font-semibold">Account security</h1>
      {err && (
        <p role="alert" className="text-red-700">
          {err}
        </p>
      )}
      {!a ? (
        <p className="text-ink/50">Loading…</p>
      ) : (
        <>
          <section className="mt-4">
            <h2 className="font-semibold">Your devices</h2>
            <ul>
              {a.devices.map((d) => (
                <li key={d.deviceId} className="border-b border-line py-1">
                  {d.label} · last seen {new Date(d.lastSeen).toLocaleString()} · {d.signIns}{" "}
                  sign-in{d.signIns === 1 ? "" : "s"}
                </li>
              ))}
              {a.devices.length === 0 && <li className="text-ink/50">No sign-ins recorded yet.</li>}
            </ul>
            <button className="btn-secondary mt-2" onClick={() => void everywhere()}>
              Sign out everywhere
            </button>
          </section>
          <section className="mt-4">
            <h2 className="font-semibold">Recent activity</h2>
            <ul>
              {a.recent.map((r) => (
                <li key={r.id} className="border-b border-line py-1">
                  {KIND[r.kind] ?? r.kind} · {new Date(r.at).toLocaleString()}
                  {r.device ? ` · ${r.device}` : ""}
                  {r.ip ? ` · ${r.ip}` : ""}
                  {r.flags.map((f) => (
                    <span key={f} className="ml-2 rounded bg-amber-100 px-1 text-xs text-amber-900">
                      {FLAG[f] ?? f}
                    </span>
                  ))}
                </li>
              ))}
            </ul>
            <p className="mt-1 text-xs text-ink/60">
              If you do not recognise a sign-in,{" "}
              <Link className="underline" to="/change-password">
                change your password
              </Link>{" "}
              and sign out everywhere.
            </p>
          </section>
          <section className="mt-4">
            <h2 className="font-semibold">Password</h2>
            <p>
              {a.passwordAgeDays == null
                ? "No password change on record."
                : `Last changed ${a.passwordAgeDays} day${a.passwordAgeDays === 1 ? "" : "s"} ago.`}
            </p>
            <ul>
              {a.passwordChanges.map((c) => (
                <li key={c.at}>
                  {KIND[c.kind]} · {new Date(c.at).toLocaleString()}
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </main>
  );
}
