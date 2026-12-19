// A37 IAM010 — the page an invitation e-mail links to: the invited person chooses their own password.
import { Logo } from "../components/Logo";
import { FormEvent, useState } from "react";
export default function AcceptInvitation() {
  const token = new URLSearchParams(window.location.search).get("token") ?? "";
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch("/api/registry-iam37/invitations/accept", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password, name }),
      });
      const d = await r.json().catch(() => null);
      if (!r.ok) throw new Error(d?.message ?? "Could not accept the invitation.");
      setDone(true);
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Could not accept the invitation.");
    } finally {
      setBusy(false);
    }
  }
  if (!token)
    return (
      <div className="container-page py-16">
        <p role="alert">This invitation link is incomplete. Open the link from your e-mail.</p>
      </div>
    );
  return (
    <div className="container-page flex min-h-[60vh] items-center justify-center py-16">
      <div className="w-full max-w-md border border-line p-8">
        <div className="mb-5 flex justify-center">
          <Logo className="h-20 w-auto" />
        </div>
        <h1 className="font-display text-2xl">Accept your invitation</h1>
        {done ? (
          <p className="mt-4 text-sm" role="status">
            Your account is ready.{" "}
            <a className="underline" href="/login">
              Sign in
            </a>
            .
          </p>
        ) : (
          <form onSubmit={submit} className="mt-6 space-y-4">
            <label className="block text-sm">
              Your name
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="input mt-1.5"
              />
            </label>
            <label className="block text-sm">
              Choose a password
              <input
                required
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="input mt-1.5"
              />
            </label>
            {msg && (
              <p role="alert" className="text-xs text-navy-dark">
                {msg}
              </p>
            )}
            <button
              disabled={busy}
              className="btn-primary w-full justify-center disabled:opacity-60"
            >
              {busy ? "Creating…" : "Create my account"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
