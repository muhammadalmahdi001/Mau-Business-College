import { FormEvent, useEffect, useState } from "react";
import { Logo } from "../components/Logo";
import { Photo } from "../components/Photo";
import { portalHomeForRole } from "../lib/role-access";
import { setToken } from "../lib/token-store";

// A37 IAM028 — proof-of-work solver: find s such that SHA-256(nonce:s) has `difficulty` leading zero bits (the server verifies the same rule).
async function solvePow(nonce: string, difficulty: number): Promise<string> {
  const enc = new TextEncoder();
  for (let i = 0; ; i++) {
    const s = i.toString(36);
    const h = new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(`${nonce}:${s}`)));
    let bits = 0;
    for (const b of h) {
      if (b === 0) {
        bits += 8;
        continue;
      }
      bits += Math.clz32(b) - 24;
      break;
    }
    if (bits >= difficulty) return s;
    if (i % 2000 === 0) await new Promise((r) => setTimeout(r)); // keep the page responsive
  }
}
type Step =
  | { kind: "password" }
  | { kind: "code"; challenge: string }
  | { kind: "setup"; challenge: string; secret?: string; uri?: string }
  | { kind: "recovery"; codes: string[]; token: string; role: string; must: boolean };

export default function Login() {
  const [step, setStep] = useState<Step>({ kind: "password" }); // A36/A37: second step of sign-in (the server answers 202 when a code or MFA set-up is needed)
  const [code, setCode] = useState("");
  const [providers, setProviders] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => {
    fetch("/api/registry-iam37/sso/providers")
      .then((r) => (r.ok ? r.json() : []))
      .then(setProviders)
      .catch(() => undefined);
  }, []); // A37 IAM019
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  // A4 (IAM020): say why the user was sent back here instead of silently showing a blank sign-in form.
  const reason = new URLSearchParams(window.location.search).get("reason");
  const reasonText =
    reason === "expired"
      ? "Your session expired. Please sign in again."
      : reason === "revoked"
        ? "Your session was ended (password change, sign-out on another device, or account suspension). Please sign in again."
        : null;

  function finishWith(data: { token: string; role: string; mustChangePassword?: boolean }) {
    setToken(data.token);
    window.location.href = data.mustChangePassword
      ? "/change-password"
      : portalHomeForRole(data.role);
  }
  async function post(path: string, body: unknown) {
    const res = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => null);
    return { res, data };
  }
  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      if (step.kind === "code") {
        // second factor
        const { res, data } = await post("/api/registry-iam/mfa/verify-login", {
          challenge: step.challenge,
          code: code.trim(),
        });
        if (!res.ok) throw new Error(data?.message ?? "That code is not right.");
        return finishWith(data);
      }
      if (step.kind === "setup") {
        // forced MFA enrolment
        const { res, data } = await post("/api/registry-iam/mfa/forced-setup/finish", {
          challenge: step.challenge,
          code: code.trim(),
        });
        if (!res.ok) throw new Error(data?.message ?? "That code is not right.");
        setStep({
          kind: "recovery",
          codes: data.recoveryCodes ?? [],
          token: data.token,
          role: data.role,
          must: !!data.mustChangePassword,
        });
        return;
      }
      if (step.kind === "recovery")
        return finishWith({ token: step.token, role: step.role, mustChangePassword: step.must });
      let abuse: { id: string; solution: string } | undefined;
      for (let attempt = 0; attempt < 3; attempt++) {
        const { res, data } = await post("/api/auth/login", {
          email,
          password,
          ...(abuse ? { abuse } : {}),
        });
        if (res.status === 429 && data?.challengeRequired) {
          // A37 IAM028: solve the puzzle and retry
          setError("Checking that you are a person…");
          abuse = {
            id: data.challenge.id,
            solution: await solvePow(data.challenge.nonce, data.challenge.difficulty),
          };
          setError(null);
          continue;
        }
        if (res.status === 202 && data?.mfaRequired) {
          setStep({ kind: "code", challenge: data.challenge });
          setCode("");
          return;
        }
        if (res.status === 202 && data?.mfaSetupRequired) {
          const b = await post("/api/registry-iam/mfa/forced-setup/begin", {
            challenge: data.challenge,
          });
          if (!b.res.ok) throw new Error(b.data?.message ?? "Could not start two-step set-up.");
          setStep({
            kind: "setup",
            challenge: data.challenge,
            secret: b.data?.secret,
            uri: b.data?.otpauthUrl ?? b.data?.uri,
          });
          setCode("");
          return;
        }
        if (!res.ok) {
          if (data?.message) throw new Error(data.message);
          if ([502, 503, 504].includes(res.status))
            throw new Error(
              "The sign-in service is temporarily unavailable. Please try again later or contact support.",
            );
          if (res.status === 401)
            throw new Error("The email, student number, or password is incorrect.");
          throw new Error(
            `Signing in could not be completed (HTTP ${res.status}). Please try again or contact support.`,
          );
        }
        return finishWith(data);
      }
    } catch (err) {
      // KFX-055 — only a network failure (fetch rejects with TypeError) gets the connection hint.
      setError(
        err instanceof TypeError
          ? "Could not reach the server. Check your connection and try again."
          : err instanceof Error
            ? err.message
            : "Something went wrong.",
      );
    } finally {
      setLoading(false);
    }
  }
  async function startSso(providerId: string) {
    // A37 IAM019
    setError(null);
    try {
      const { res, data } = await post("/api/registry-iam37/sso/start", { providerId });
      if (!res.ok) throw new Error(data?.message ?? "Could not start single sign-on.");
      window.location.href = data.url;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start single sign-on.");
    }
  }

  return (
    <div className="grid min-h-[calc(100vh-6rem)] lg:grid-cols-2">
      <Photo slot="login" tone="bottom" eager className="hidden text-white lg:block">
        <div className="absolute inset-x-0 bottom-0 p-12">
          <p className="max-w-[20ch] font-display text-3xl font-medium !text-white">
            Pick up where you left off.
          </p>
          <p className="mt-3 max-w-sm text-white/85">
            Your courses, grades, timetable and messages from your trainers are all in your account.
          </p>
        </div>
      </Photo>
      <div className="flex items-center justify-center px-6 py-16">
        <div className="w-full max-w-md border border-line bg-white p-8 shadow-sm sm:p-10">
          <div className="mb-6 flex justify-center">
            <Logo className="h-24 w-auto" />
          </div>
          <p className="kicker">Student &amp; staff sign in</p>
          <h1 className="mt-3 font-display text-3xl font-medium">Welcome back</h1>

          <form onSubmit={handleSubmit} className="mt-8 space-y-5">
            {step.kind === "password" && (
              <>
                <label className="block">
                  <span className="text-sm font-medium text-ink/80">
                    Email, student number, or admission number
                  </span>
                  <input
                    required
                    autoComplete="username"
                    autoCapitalize="none"
                    spellCheck={false}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="input mt-1.5"
                  />
                </label>
                <label className="block">
                  <span className="text-sm font-medium text-ink/80">Password</span>
                  <input
                    required
                    type="password"
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="input mt-1.5"
                  />
                </label>
              </>
            )}
            {step.kind === "code" && (
              <label className="block">
                <span className="text-sm font-medium text-ink/80">
                  Code from your authenticator app (or a recovery code)
                </span>
                <input
                  required
                  autoFocus
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  className="input mt-1.5"
                />
              </label>
            )}
            {step.kind === "setup" && (
              <div className="space-y-3 text-sm">
                <p>
                  Your role needs two-step sign-in. Add this key to an authenticator app, then enter
                  the 6-digit code it shows.
                </p>
                {step.secret && (
                  <p className="break-all border border-line p-2 font-mono text-xs">
                    {step.secret}
                  </p>
                )}
                {step.uri && (
                  <a className="underline" href={step.uri}>
                    Open in my authenticator app
                  </a>
                )}
                <label className="block">
                  <span className="text-sm font-medium text-ink/80">6-digit code</span>
                  <input
                    required
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    className="input mt-1.5"
                  />
                </label>
              </div>
            )}
            {step.kind === "recovery" && (
              <div className="space-y-2 text-sm">
                <p className="font-medium">
                  Save these recovery codes now. Each works once if you lose your phone.
                </p>
                <ul className="grid grid-cols-2 gap-1 font-mono text-xs">
                  {step.codes.map((c) => (
                    <li key={c}>{c}</li>
                  ))}
                </ul>
              </div>
            )}

            {reasonText && !error && (
              <p role="status" className="text-sm text-navy-dark">
                {reasonText}
              </p>
            )}
            {error && (
              <p
                role="alert"
                className="border border-gold-dark bg-gold/10 p-3 text-xs text-navy-dark"
              >
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={loading}
              className="btn-primary w-full justify-center disabled:opacity-60"
            >
              {loading
                ? "Signing in…"
                : step.kind === "password"
                  ? "Sign in"
                  : step.kind === "recovery"
                    ? "I have saved them — continue"
                    : "Verify"}
            </button>
          </form>

          {step.kind === "password" && providers.length > 0 && (
            <div className="mt-5 space-y-2 border-t border-line pt-4">
              {providers.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => startSso(p.id)}
                  className="btn-secondary w-full justify-center"
                >
                  Sign in with {p.name}
                </button>
              ))}
            </div>
          )}
          <p className="mt-6 text-center text-sm">
            <a href="/forgot-password" className="font-medium text-navy underline">
              Forgot your password?
            </a>
          </p>
          <p className="mt-3 text-center text-xs text-ink/50">
            Trouble signing in? Contact your programme's helpdesk.
          </p>
        </div>
      </div>
    </div>
  );
}
