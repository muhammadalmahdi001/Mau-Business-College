import { FormEvent, useEffect, useState } from "react";
import { api, errorText } from "../api/client";
import { useSession } from "../state/session";
import { Alert, Button, Segmented, TextArea, TextInput } from "../ui/kit";
import { Check } from "../ui/kit";

/** Sign-in: the college portal hands over a single-sign-on assertion; staff can also use an access token issued by an administrator. */
export default function SignIn() {
  const { signIn, status, error } = useSession();
  const [mode, setMode] = useState("portal");
  const [value, setValue] = useState("");
  const [remember, setRemember] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // Portal hand-off: /?assertion=… or /#token=… — consumed once and removed from the address bar.
  useEffect(() => {
    const url = new URL(window.location.href);
    const assertion = url.searchParams.get("assertion");
    const hash = new URLSearchParams(url.hash.replace(/^#/, ""));
    const tok = hash.get("token") || url.searchParams.get("token");
    if (!assertion && !tok) return;
    (async () => {
      setBusy(true);
      try {
        const token = assertion ? await api.loginWithAssertion(assertion) : tok!;
        window.history.replaceState({}, "", url.pathname);
        await signIn(token, false);
      } catch (e) {
        setErr(errorText(e));
        window.history.replaceState({}, "", url.pathname);
      } finally {
        setBusy(false);
      }
    })();
    // eslint-disable-next-line
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!value.trim()) return;
    setBusy(true);
    setErr(null);
    try {
      const token = mode === "portal" ? await api.loginWithAssertion(value.trim()) : value.trim();
      await signIn(token, remember);
    } catch (x) {
      setErr(errorText(x));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="signin">
      <div className="hero">
        <img src="/logo-sm.png" alt="Spandrel — a calm figure held within an orbit" />
        <h1>Spandrel</h1>
        <p>
          The institutional intelligence workspace for MAU Business College — answers you can trace, research you can
          defend, data you can trust.
        </p>
      </div>
      <div className="formside">
        <form className="box col gap-lg" onSubmit={submit}>
          <div>
            <div className="eyebrow row gap-sm">
              <span className="star" />
              Welcome back
            </div>
            <h2 style={{ fontSize: 28, marginTop: 6 }}>Sign in</h2>
          </div>
          <Segmented
            value={mode}
            onChange={(v) => {
              setMode(v);
              setValue("");
              setErr(null);
            }}
            options={[
              { value: "portal", label: "College portal" },
              { value: "token", label: "Access token" },
            ]}
          />
          {mode === "portal" ? (
            <TextArea
              label="Portal sign-in code"
              hint="Normally this happens automatically when you open Spandrel from the college portal. If you were given a code, paste it here."
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder="Paste the sign-in code from the portal"
              mono
              autoFocus
            />
          ) : (
            <TextInput
              label="Access token"
              hint="Issued by a platform administrator for staff, service accounts and testing."
              type="password"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder="Paste your access token"
              autoFocus
              autoComplete="off"
            />
          )}
          <Check checked={remember} onChange={setRemember}>
            Keep me signed in on this device
          </Check>
          {(err || (status === "error" && error)) && (
            <Alert kind="bad" title="Could not sign you in">
              {err || error}
            </Alert>
          )}
          <Button variant="primary" type="submit" loading={busy || status === "loading"} disabled={!value.trim()} block>
            Continue
          </Button>
          <p className="muted small">
            Your session ends automatically after a period of inactivity. Everything you do is recorded in the college
            audit trail.
          </p>
        </form>
      </div>
    </div>
  );
}
