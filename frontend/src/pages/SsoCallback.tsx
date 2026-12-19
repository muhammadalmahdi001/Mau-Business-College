// A37 IAM019 — landing page the identity provider redirects to. Sends state + code to the server, which verifies the id_token and answers with a session token
// (or 202 when MFA is still needed). Needs a live provider to exercise end to end.
import { useEffect, useState } from "react";
import { portalHomeForRole } from "../lib/role-access";
import { setToken } from "../lib/token-store";
export default function SsoCallback() {
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const state = q.get("state"),
      code = q.get("code");
    if (!state || !code) {
      setError(q.get("error_description") ?? "The sign-in response was incomplete.");
      return;
    }
    fetch("/api/registry-iam37/sso/callback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ state, code }),
    })
      .then(async (r) => ({ r, d: await r.json().catch(() => null) }))
      .then(({ r, d }) => {
        if (r.status === 202) {
          window.location.href = "/login?reason=mfa";
          return;
        }
        if (!r.ok || !d?.token) throw new Error(d?.message ?? "Single sign-on failed.");
        setToken(d.token);
        window.location.href = portalHomeForRole(d.role);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Single sign-on failed."));
  }, []);
  return (
    <div className="container-page py-20 text-center">
      {error ? (
        <p role="alert" className="text-sm text-navy-dark">
          {error}{" "}
          <a className="underline" href="/login">
            Back to sign in
          </a>
        </p>
      ) : (
        <p role="status" className="text-sm">
          Signing you in…
        </p>
      )}
    </div>
  );
}
