import { useEffect, useState } from "react";
import { ApiError, brand, login, readSsoError, ssoStartUrl } from "../api";
import { Button, Checkbox, InlineAlert, Logo, TextField } from "../design";
import { useT } from "../i18n/i18n";
import { useSession } from "../session";

export function LoginPage() {
  const t = useT();
  const { signedIn, expired } = useSession();
  const [u, setU] = useState("");
  const [p, setP] = useState("");
  const [otp, setOtp] = useState("");
  const [needOtp, setNeedOtp] = useState(false);
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<{ title: string; why: string; next: string } | null>(
    readSsoError()
      ? { title: "We could not sign you in", why: readSsoError()!, next: "Try again, or use your POE username and password." }
      : null,
  );
  const [sso, setSso] = useState(false);
  const [b, setB] = useState<{ name: string; tagline: string | null } | null>(null);
  useEffect(() => {
    fetch(ssoStartUrl().replace("/start", "/config"))
      .then((r) => r.json())
      .then((c) => setSso(!!c?.enabled))
      .catch(() => {});
    brand()
      .then(setB)
      .catch(() => {});
  }, []);
  async function submit(e: any) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setErr(null);
    try {
      await login(u.trim(), p, needOtp ? otp.trim() : undefined);
      await signedIn();
    } catch (x) {
      const pe = x instanceof ApiError ? x.plain : null;
      if (pe?.code === "mfa") {
        setNeedOtp(true);
        setErr(null);
      } else
        setErr(
          x instanceof ApiError && x.offline
            ? {
                title: t("error.offline_title"),
                why: t("login.offline"),
                next: t("error.offline_next"),
              }
            : {
                title: t("login.failed_title"),
                why: t("login.failed_why"),
                next: t("login.failed_next"),
              },
        );
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="poe-login" id="main" tabIndex={-1}>
      <div className="poe-login__panel">
        <div className="poe-login__brand">
          <Logo variant="lockup" institution={b?.name ?? "MAU Business College"} />
        </div>
        <h1 className="poe-display poe-login__title">{t("login.title")}</h1>
        <p className="poe-login__purpose">
          {expired ? t("error.session_why") + " " + t("error.session_next") : t("login.purpose")}
        </p>
        <form onSubmit={submit} className="poe-stack-v" noValidate>
          {err ? (
            <InlineAlert tone="danger" title={err.title} live>
              {err.why} {err.next}
            </InlineAlert>
          ) : null}
          <TextField
            label={t("login.username")}
            value={u}
            onChange={setU}
            autoComplete="username"
            required
            autoFocus
          />
          <TextField
            label={t("login.password")}
            value={p}
            onChange={setP}
            type={show ? "text" : "password"}
            autoComplete="current-password"
            required
          />
          <Checkbox label={t("login.show")} checked={show} onChange={setShow} />
          {needOtp ? (
            <TextField
              label={t("login.code")}
              help={t("login.code_help")}
              value={otp}
              onChange={setOtp}
              inputMode="numeric"
              autoComplete="one-time-code"
              required
            />
          ) : null}
          <Button
            type="submit"
            variant="primary"
            size="L"
            fullWidth
            loading={busy}
            disabled={!u || !p}
          >
            {t("login.submit")}
          </Button>
        </form>
        {sso ? (
          <p className="poe-login__purpose" style={{ marginTop: 16 }}>
            <a className="poe-link" href={ssoStartUrl()}>
              Sign in with the main portal
            </a>
          </p>
        ) : null}
      </div>
      <aside className="poe-login__aside" aria-hidden="true">
        <p className="poe-login__quote">{b?.tagline ?? "Skills for a Better Future"}</p>
      </aside>
    </main>
  );
}
