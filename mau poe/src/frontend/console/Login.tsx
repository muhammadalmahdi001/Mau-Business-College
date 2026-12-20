import { useEffect, useState } from "react";
import { finishSso, login, ssoStartUrl, type Session } from "./session";
export function Login({ onDone }: { onDone: (s: Session) => void }) {
  const [u, setU] = useState("");
  const [p, setP] = useState("");
  const [otp, setOtp] = useState("");
  const [mfa, setMfa] = useState(false);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [sso, setSso] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void finishSso().then((r) => {
      if (!live || !r) return;
      if (r.session) onDone(r.session);
      else if (r.error) setErr(r.error);
    });
    void ssoStartUrl().then((u) => live && setSso(u));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const submit = async (e: { preventDefault(): void }) => {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      onDone(await login(u.trim(), p, otp.trim() || undefined));
    } catch (x: any) {
      setErr(x.message);
      if (x.mfaRequired) setMfa(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <main className="login">
      <h1>MAU Business College</h1>
      <h2>Portfolio of Evidence</h2>
      <p className="muted">Sign in with your college account.</p>
      {sso && (
        <>
          <a className="primary sso" href={sso}>
            Sign in with the main portal
          </a>
          <p className="muted">or use your Portfolio of Evidence username and password</p>
        </>
      )}
      <form onSubmit={submit}>
        <div className="field">
          <label htmlFor="u">Username</label>
          <input
            id="u"
            autoComplete="username"
            value={u}
            onChange={(e) => setU(e.target.value)}
            required
          />
        </div>
        <div className="field">
          <label htmlFor="p">Password</label>
          <input
            id="p"
            type="password"
            autoComplete="current-password"
            value={p}
            onChange={(e) => setP(e.target.value)}
            required
          />
        </div>
        {mfa && (
          <div className="field">
            <label htmlFor="o">Authenticator code</label>
            <input
              id="o"
              inputMode="numeric"
              autoComplete="one-time-code"
              value={otp}
              onChange={(e) => setOtp(e.target.value)}
              required
            />
          </div>
        )}
        {err && (
          <p className="err" role="alert">
            {err}
          </p>
        )}
        <button className="primary" type="submit" disabled={busy}>
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </form>
    </main>
  );
}
