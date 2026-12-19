// A15 (SEC054, SEC018, SEC010) — security configuration check. Pure: takes an environment, returns pass/warn/fail items
// with NO secret values in them, so the result is safe to show an administrator. The same rules the boot check enforces
// (lib/env.ts) plus the settings that only matter once the app is live (TLS, proxy, session length, secrets set).
export type CheckLevel = "pass" | "warn" | "fail";
export type SecurityCheck = { key: string; level: CheckLevel; message: string };

// A20 (ADM017): the values in force right now, so an administrator can read the policy and not only its pass/fail checks.
// They are set through environment variables, not in the app; `source` says whether the value is configured or the default.
export type PolicyItem = {
  key: string;
  label: string;
  value: string;
  source: "configured" | "default";
  envVar: string;
};

export function effectivePolicy(env: NodeJS.ProcessEnv = process.env): PolicyItem[] {
  const int = (k: string) => {
    const n = Number(env[k]);
    return env[k] !== undefined && env[k] !== "" && Number.isInteger(n) && n > 0 ? n : undefined;
  };
  const item = (
    key: string,
    label: string,
    envVar: string,
    valid: number | undefined,
    fallback: number,
    unit: string,
  ): PolicyItem => ({
    key,
    label,
    envVar,
    value: `${valid ?? fallback}${unit}`,
    source: valid === undefined ? "default" : "configured",
  });
  const minLen = int("PASSWORD_MIN_LENGTH");
  const rounds = int("BCRYPT_ROUNDS");
  const ttl = int("SESSION_TTL_MINUTES");
  return [
    item(
      "password_min_length",
      "Minimum password length",
      "PASSWORD_MIN_LENGTH",
      minLen !== undefined && minLen >= 8 ? minLen : undefined,
      10,
      " characters",
    ),
    {
      key: "password_composition",
      label: "Password composition",
      envVar: "(fixed)",
      value: "3 of 4 character classes; common passwords and name/email parts refused",
      source: "default",
    },
    item(
      "password_hash_cost",
      "Password hashing cost",
      "BCRYPT_ROUNDS",
      rounds !== undefined && rounds >= 10 && rounds <= 15 ? rounds : undefined,
      12,
      " rounds",
    ),
    item(
      "lockout_failures",
      "Failed sign-ins before an account locks",
      "LOGIN_MAX_FAILURES",
      int("LOGIN_MAX_FAILURES"),
      5,
      "",
    ),
    item(
      "lockout_minutes",
      "Lockout window",
      "LOGIN_LOCKOUT_MINUTES",
      int("LOGIN_LOCKOUT_MINUTES"),
      15,
      " minutes",
    ),
    item(
      "ip_lockout_failures",
      "Failed sign-ins before an address is blocked",
      "LOGIN_IP_MAX_FAILURES",
      int("LOGIN_IP_MAX_FAILURES"),
      30,
      "",
    ),
    item("session_length", "Session length", "SESSION_TTL_MINUTES", ttl, 720, " minutes"), // routes/auth.ts accepts any positive whole number; the checks above warn above 24 h
  ];
}

const num = (v: string | undefined) => (v === undefined || v === "" ? undefined : Number(v));

export function evaluateSecurityConfig(env: NodeJS.ProcessEnv = process.env): {
  overall: CheckLevel;
  production: boolean;
  checks: SecurityCheck[];
} {
  const prod = env.NODE_ENV === "production";
  const checks: SecurityCheck[] = [];
  const add = (key: string, level: CheckLevel, message: string) =>
    checks.push({ key, level, message });
  const bad = (
    cond: boolean,
    key: string,
    okMsg: string,
    badMsg: string,
    badLevel: CheckLevel = prod ? "fail" : "warn",
  ) => add(key, cond ? "pass" : badLevel, cond ? okMsg : badMsg);

  const jwt = env.JWT_SECRET ?? "";
  const placeholder = /replace|change[-_ ]?me|example|your[-_ ]|secret-here|dev-secret/i.test(jwt);
  bad(
    jwt.length >= 32 && !placeholder,
    "JWT_SECRET",
    "Signing secret is set and long enough.",
    "JWT_SECRET is missing, a placeholder, or shorter than 32 characters.",
  );
  const pseud = env.ANALYTICS_PSEUDONYM_SECRET ?? "";
  bad(
    pseud.length >= 32,
    "ANALYTICS_PSEUDONYM_SECRET",
    "Pseudonymisation secret is set.",
    "ANALYTICS_PSEUDONYM_SECRET is not set (32+ characters); pseudonymised exports are blocked in production.",
  );

  const origins = (env.FRONTEND_ORIGIN ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  bad(
    origins.length > 0 && !origins.includes("*"),
    "FRONTEND_ORIGIN",
    "CORS is limited to named origins.",
    "FRONTEND_ORIGIN is empty or a wildcard.",
  );
  const plain = origins.filter((o) => o.startsWith("http://") && !/localhost|127\.0\.0\.1/.test(o));
  bad(
    plain.length === 0,
    "TLS",
    "No plain-http origins are allowed.",
    `${plain.length} allowed origin(s) use plain http — terminate TLS in front of the app.`,
    "warn",
  );

  bad(
    !prod || Boolean(env.TRUST_PROXY),
    "TRUST_PROXY",
    prod
      ? "Proxy hops are configured, so lockouts and rate limits see client IPs."
      : "Not needed outside production.",
    "TRUST_PROXY is unset: every client appears to share the proxy's IP, which breaks per-IP lockouts.",
    "warn",
  );

  const rounds = num(env.BCRYPT_ROUNDS);
  bad(
    rounds === undefined || (Number.isInteger(rounds) && rounds >= 10 && rounds <= 15),
    "BCRYPT_ROUNDS",
    `Password hashing cost is ${rounds ?? "the default (12)"}.`,
    "BCRYPT_ROUNDS must be an integer from 10 to 15.",
    "fail",
  );
  const minLen = num(env.PASSWORD_MIN_LENGTH);
  bad(
    minLen === undefined || (Number.isInteger(minLen) && minLen >= 8),
    "PASSWORD_MIN_LENGTH",
    `Minimum password length is ${minLen ?? 10}.`,
    "PASSWORD_MIN_LENGTH below 8 is ignored; the default of 10 applies.",
    "warn",
  );
  const ttl = num(env.SESSION_TTL_MINUTES);
  bad(
    ttl === undefined || (Number.isInteger(ttl) && ttl > 0 && ttl <= 1440),
    "SESSION_TTL_MINUTES",
    `Sessions last ${ttl ?? 720} minutes.`,
    "Sessions longer than 24 hours (or an invalid value) are not recommended.",
    "warn",
  );
  bad(
    env.AUTH_REVALIDATE_ACCOUNT !== "false",
    "AUTH_REVALIDATE_ACCOUNT",
    "Deactivation and role changes take effect within the cache window.",
    "Account re-validation is off: a deactivated user keeps access until the token expires.",
    "fail",
  );
  bad(
    (num(env.LOGIN_MAX_FAILURES) ?? 5) <= 10,
    "LOGIN_MAX_FAILURES",
    "Account lockout threshold is reasonable.",
    "LOGIN_MAX_FAILURES above 10 weakens brute-force protection.",
    "warn",
  );

  const storage = ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_STORAGE_BUCKET"].filter(
    (k) => Boolean(env[k]?.trim()),
  ).length;
  bad(
    storage === 3 || (!prod && storage === 0),
    "PRIVATE_STORAGE",
    storage === 3
      ? "Private object storage is configured."
      : "Using local disk storage (development).",
    "Private object storage is not (fully) configured.",
  );
  bad(
    !prod || !env.VBL_INTEGRATION_URL || Boolean(env.INTEGRATION_SECRET_ENCRYPTION_KEY),
    "INTEGRATION_SECRET_ENCRYPTION_KEY",
    "Integration credentials are encrypted at rest (or no integration is on).",
    "Integration credentials are stored unencrypted.",
    "warn",
  );
  add(
    "MFA",
    "warn",
    "Multi-factor sign-in is not implemented; administrator accounts rely on password strength and lockout alone.",
  );

  const overall: CheckLevel = checks.some((c) => c.level === "fail")
    ? "fail"
    : checks.some((c) => c.level === "warn")
      ? "warn"
      : "pass";
  return { overall, production: prod, checks };
}
