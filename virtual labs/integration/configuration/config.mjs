// One place that reads the platform environment. Every value has a safe local default except secrets:
// secrets are never defaulted in production (see assertProduction). Names are MAU_* so they cannot collide with
// VBL_* / VTL_* (each subsystem keeps its own variables untouched; the launcher maps shared secrets onto them).
import { randomBytes } from "node:crypto";
const int = (v, d) => (v === undefined || v === "" || Number.isNaN(+v) ? d : +v);
const LOGIN_MODES = ["gateway", "portal", "both"];
const HOST_RE =
  /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;
// INT-163: {"vbl":["10.0.0.0/8","127.0.0.1"],"portal":["203.0.113.5"]} (only sources that are listed are restricted)
function allowFrom(raw) {
  if (!raw) return { map: {}, invalid: false };
  try {
    const o = JSON.parse(raw);
    if (
      !o ||
      typeof o !== "object" ||
      Array.isArray(o) ||
      Object.values(o).some((v) => !Array.isArray(v) || v.some((x) => typeof x !== "string"))
    )
      throw new Error("shape");
    return { map: o, invalid: false };
  } catch {
    return { map: {}, invalid: true };
  }
}
// INT-192: {"portal_role":"vbl_role"} overrides / additions to the built-in portal-role table
function roleMapFrom(raw) {
  if (!raw) return { map: {}, invalid: false };
  try {
    const o = JSON.parse(raw);
    if (
      !o ||
      typeof o !== "object" ||
      Array.isArray(o) ||
      Object.values(o).some((v) => typeof v !== "string")
    )
      throw new Error("shape");
    return { map: o, invalid: false };
  } catch {
    return { map: {}, invalid: true };
  }
}
function accountsFrom(raw) {
  if (!raw) return { list: [], invalid: false };
  try {
    const a = JSON.parse(raw);
    if (
      !Array.isArray(a) ||
      a.some((x) => typeof x?.email !== "string" || typeof x?.password !== "string")
    )
      throw new Error("shape");
    return { list: a, invalid: false };
  } catch {
    return { list: [], invalid: true };
  }
}
export const isHostName = (h) => HOST_RE.test(h);
export function loadConfig(env = process.env) {
  const prod = env.NODE_ENV === "production" || env.MAU_ENV === "production";
  const accts = accountsFrom(env.MAU_VBL_SERVICE_ACCOUNTS),
    allow = allowFrom(env.MAU_SOURCE_ALLOWLIST),
    rmap = roleMapFrom(env.MAU_PORTAL_ROLE_MAP);
  const dev = (name) =>
    env[name] ||
    (prod ? "" : `dev-${name.toLowerCase()}-${randomBytes(6).toString("hex")}-not-for-production`);
  return {
    env: prod ? "production" : "development",
    gateway: {
      host: env.MAU_GATEWAY_HOST || "127.0.0.1",
      port: int(env.MAU_GATEWAY_PORT, 8080),
      trustProxy: env.MAU_TRUST_PROXY === "1",
      publicUrl: env.MAU_PUBLIC_URL || "",
      maxBody: int(env.MAU_MAX_BODY, 5 * 1024 * 1024),
      injectShell: env.MAU_SHELL_INJECT !== "0",
      requestTimeoutMs: int(env.MAU_PROXY_TIMEOUT_MS, 30000),
    },
    vbl: {
      url: env.MAU_VBL_URL || `http://127.0.0.1:${int(env.MAU_VBL_PORT, 8000)}`,
      port: int(env.MAU_VBL_PORT, 8000),
    },
    vtl: {
      url: env.MAU_VTL_URL || `http://127.0.0.1:${int(env.MAU_VTL_PORT, 4100)}`,
      port: int(env.MAU_VTL_PORT, 4100),
      base: "/vtl",
    },
    store: { path: env.MAU_INTEGRATION_DB || "data/integration/integration.db" },
    secrets: {
      vtlPortalJwt: dev("MAU_VTL_PORTAL_JWT_SECRET"), // shared with VTL as VTL_PORTAL_JWT_SECRET
      vtlPortal: dev("MAU_VTL_PORTAL_SECRET"), // shared with VTL as VTL_PORTAL_SECRET (signed service routes)
      eventSources: {
        vbl: dev("MAU_EVENT_SECRET_VBL"),
        vtl: dev("MAU_EVENT_SECRET_VTL"),
        portal: dev("MAU_EVENT_SECRET_PORTAL"),
      },
      vblWebhook: dev("MAU_VBL_WEBHOOK_SECRET"), // the secret registered on VBL's webhook subscription that targets the gateway
      portalSso: dev("MAU_PORTAL_SSO_SECRET"), // shared with VBL as PORTAL_SSO_SECRET: portal-issued sign-in assertions (INT-135)
      stepup: dev("MAU_STEPUP_SECRET"), // signs step-up grants (INT-162); shared by every gateway replica
      atRestKey: env.MAU_SECRETS_KEY || "", // encrypts stored subscriber / webhook secrets (INT-128); empty = plaintext (dev only)
    },
    loginMode: LOGIN_MODES.includes(env.MAU_LOGIN_MODE) ? env.MAU_LOGIN_MODE : "gateway",
    loginModeInvalid: !!env.MAU_LOGIN_MODE && !LOGIN_MODES.includes(env.MAU_LOGIN_MODE),
    portalLoginUrl: env.MAU_PORTAL_LOGIN_URL || "",
    publisher: {
      vbl: {
        enabled: env.MAU_PUBLISH_VBL === "1",
        intervalMs: int(env.MAU_PUBLISH_INTERVAL_MS, 60000),
        accounts: accts.list,
        accountsInvalid: accts.invalid,
      },
    },
    metrics: { token: env.MAU_METRICS_TOKEN || "" },
    requireUnitRef: env.MAU_REQUIRE_UNIT_REF === "1",
    requireSecretsKey: env.MAU_REQUIRE_SECRETS_KEY === "1",
    handoffTtlSec: int(env.MAU_HANDOFF_TTL_SEC, 60),
    sso: {
      issuer: env.MAU_SSO_ISSUER || "mau-gateway",
      vtlAudience: env.MAU_VTL_AUDIENCE || "virtual-technology-lab",
      ttlSec: int(env.MAU_VTL_TOKEN_TTL_SEC, 8 * 3600),
    },
    limits: {
      loginPerMin: int(env.MAU_LOGIN_RATE, 10),
      apiPerMin: int(env.MAU_API_RATE, 600),
      ingestPerMin: int(env.MAU_INGEST_RATE, 600),
    },
    bus: {
      maxAttempts: int(env.MAU_EVENT_MAX_ATTEMPTS, 6),
      baseDelayMs: int(env.MAU_EVENT_BASE_DELAY_MS, 2000),
      maxDelayMs: int(env.MAU_EVENT_MAX_DELAY_MS, 3600000),
      tickMs: int(env.MAU_EVENT_TICK_MS, 2000),
      pollVtl: env.MAU_POLL_VTL !== "0",
      replayWindowSec: int(env.MAU_REPLAY_WINDOW_SEC, 300),
      pollIntervalMs: int(env.MAU_POLL_INTERVAL_MS, 15000),
    },
    health: {
      intervalMs: int(env.MAU_HEALTH_INTERVAL_MS, 5000),
      timeoutMs: int(env.MAU_HEALTH_TIMEOUT_MS, 2500),
    },
    portalStandIn: env.MAU_PORTAL_STANDIN === "1",
    // ---- batch 2 (INT-149..INT-208): every switch below is optional and off (or behaviour-neutral) by default ----
    abuse: {
      sizeAuth: int(env.MAU_SIZE_AUTH, 65536),
      sizeEvent: int(env.MAU_SIZE_EVENT, int(env.MAU_MAX_BODY, 5 * 1024 * 1024)),
      sizeAdmin: int(env.MAU_SIZE_ADMIN, int(env.MAU_MAX_BODY, 5 * 1024 * 1024)),
      bodyTimeoutMs: int(env.MAU_BODY_TIMEOUT_MS, 20000),
      institutionIngestPerMin: int(env.MAU_INSTITUTION_INGEST_RATE, 0),
      sourceAllow: allow.map,
      sourceAllowInvalid: allow.invalid,
    },
    rateStore: env.MAU_RATE_STORE === "sqlite" ? "sqlite" : "memory",
    stepup: { enabled: env.MAU_STEPUP === "1", ttlSec: int(env.MAU_STEPUP_TTL_SEC, 300) },
    notice: {
      text: env.MAU_NOTICE_TEXT || "",
      version: env.MAU_NOTICE_VERSION || "1",
      enforce: env.MAU_NOTICE_ENFORCE === "1",
    },
    nonceMax: int(env.MAU_NONCE_MAX, 200000),
    signin: {
      concurrency: int(env.MAU_SIGNIN_CONCURRENCY, 8),
      queueMax: int(env.MAU_SIGNIN_QUEUE, 2000),
    },
    oidc: {
      issuer: env.MAU_OIDC_ISSUER || "",
      clientId: env.MAU_OIDC_CLIENT_ID || "",
      clientSecret: env.MAU_OIDC_CLIENT_SECRET || "",
      redirectUri: env.MAU_OIDC_REDIRECT_URI || "",
      scopes: env.MAU_OIDC_SCOPES || "openid profile email",
      roleClaim: env.MAU_OIDC_ROLE_CLAIM || "role",
      institutionClaim: env.MAU_OIDC_INSTITUTION_CLAIM || "institution_code",
      nameClaim: env.MAU_OIDC_NAME_CLAIM || "name",
      skewSec: int(env.MAU_OIDC_SKEW_SEC, 60),
      allowInsecureIssuer: env.MAU_OIDC_ALLOW_HTTP === "1",
    },
    hosts: {
      vbl: (env.MAU_VBL_HOST || "").toLowerCase(),
      vtl: (env.MAU_VTL_HOST || "").toLowerCase(),
      scheme: env.MAU_HOST_SCHEME === "http" ? "http" : "https",
      port: env.MAU_HOST_PORT ? String(int(env.MAU_HOST_PORT, "")) : "",
    },
    auditExport: {
      signingKey: env.MAU_AUDIT_SIGNING_KEY || "",
      archiveDir: env.MAU_AUDIT_ARCHIVE_DIR || "",
    },
    roleMap: rmap.map,
    roleMapInvalid: rmap.invalid,
    logging: {
      file: env.MAU_LOG_FILE || "",
      maxBytes: int(env.MAU_LOG_MAX_BYTES, 10 * 1024 * 1024),
      keep: int(env.MAU_LOG_KEEP, 5),
      accessLog: env.MAU_ACCESS_LOG === "1",
    },
    envFile: env.MAU_ENV_FILE || "",
    proxy: {
      keepAlive: env.MAU_PROXY_KEEPALIVE !== "0",
      maxSockets: int(env.MAU_PROXY_MAX_SOCKETS, 128),
    },
    enrichWebhooks: env.MAU_ENRICH_WEBHOOKS === "1",
    pullVblNotifications: env.MAU_PULL_VBL_NOTIFICATIONS === "1",
    auditCheckTtlSec: int(env.MAU_AUDIT_CHECK_TTL_SEC, 60),
  };
}
export function assertProduction(cfg) {
  if (cfg.env !== "production") return [];
  const miss = [];
  const need = {
    MAU_VTL_PORTAL_JWT_SECRET: cfg.secrets.vtlPortalJwt,
    MAU_VTL_PORTAL_SECRET: cfg.secrets.vtlPortal,
    MAU_EVENT_SECRET_VBL: cfg.secrets.eventSources.vbl,
    MAU_EVENT_SECRET_VTL: cfg.secrets.eventSources.vtl,
    MAU_EVENT_SECRET_PORTAL: cfg.secrets.eventSources.portal,
    MAU_VBL_WEBHOOK_SECRET: cfg.secrets.vblWebhook,
  };
  for (const [k, v] of Object.entries(need))
    if (!v || v.length < 32) miss.push(`${k} must be set to a random value of 32+ characters`);
  if (!cfg.gateway.publicUrl.startsWith("https://"))
    miss.push("MAU_PUBLIC_URL must be an https:// URL in production");
  // INT-128..INT-140 additions. All are opt-in switches, so a configuration that was valid before stays valid.
  if (cfg.loginModeInvalid) miss.push("MAU_LOGIN_MODE must be one of gateway, portal, both");
  if (cfg.loginMode !== "gateway" && (!cfg.secrets.portalSso || cfg.secrets.portalSso.length < 32))
    miss.push(
      "MAU_PORTAL_SSO_SECRET must be set to a random value of 32+ characters when MAU_LOGIN_MODE is portal or both",
    );
  if (cfg.requireSecretsKey && (!cfg.secrets.atRestKey || cfg.secrets.atRestKey.length < 32))
    miss.push(
      "MAU_SECRETS_KEY must be set to a random value of 32+ characters (MAU_REQUIRE_SECRETS_KEY=1)",
    );
  if (cfg.publisher.vbl.accountsInvalid)
    miss.push('MAU_VBL_SERVICE_ACCOUNTS must be a JSON array of {"email","password"}');
  if (cfg.publisher.vbl.enabled && !cfg.publisher.vbl.accounts.length)
    miss.push("MAU_PUBLISH_VBL=1 needs MAU_VBL_SERVICE_ACCOUNTS");
  if (cfg.portalStandIn)
    miss.push("MAU_PORTAL_STANDIN=1 (demo portal stand-in) must not be set in production");
  // INT-162..INT-192 additions (all opt-in)
  if (cfg.abuse.sourceAllowInvalid)
    miss.push('MAU_SOURCE_ALLOWLIST must be JSON like {"vbl":["10.0.0.0/8"]}');
  if (cfg.roleMapInvalid)
    miss.push("MAU_PORTAL_ROLE_MAP must be a JSON object of portal role to VBL role");
  if (cfg.stepup.enabled && (!cfg.secrets.stepup || cfg.secrets.stepup.length < 32))
    miss.push(
      "MAU_STEPUP_SECRET must be set to a random value of 32+ characters when MAU_STEPUP=1",
    );
  if (cfg.notice.enforce && !cfg.notice.text)
    miss.push("MAU_NOTICE_ENFORCE=1 needs MAU_NOTICE_TEXT");
  if (cfg.oidc.issuer) {
    const o = cfg.oidc;
    if (!o.clientId || !o.redirectUri)
      miss.push("MAU_OIDC_ISSUER needs MAU_OIDC_CLIENT_ID and MAU_OIDC_REDIRECT_URI");
    if (!o.issuer.startsWith("https://") && !o.allowInsecureIssuer)
      miss.push("MAU_OIDC_ISSUER must be https:// in production");
    if (!cfg.secrets.portalSso || cfg.secrets.portalSso.length < 32)
      miss.push("OIDC sign-in needs MAU_PORTAL_SSO_SECRET (32+ chars)");
  }
  for (const [k, v] of [
    ["MAU_VBL_HOST", cfg.hosts.vbl],
    ["MAU_VTL_HOST", cfg.hosts.vtl],
  ])
    if (v && !HOST_RE.test(v)) miss.push(`${k} must be a bare host name (no scheme, port or path)`);
  if (cfg.hosts.vbl && cfg.hosts.vbl === cfg.hosts.vtl)
    miss.push("MAU_VBL_HOST and MAU_VTL_HOST must differ");
  return miss;
}
