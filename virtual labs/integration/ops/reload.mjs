// @ts-check
// INT-167 (PRD-OPS-08): zero-downtime reload of the settings that can change without dropping a connection.
// The live cfg object is updated IN PLACE (every module holds a reference to it), the limiters are re-tuned, and nothing listening
// is touched: same port, same sockets, in-flight requests finish normally. Secrets are only replaced when the environment (or env file)
// names them explicitly, so a development gateway never rotates its throw-away defaults by accident.
// The result lists setting NAMES only, never values.
import { loadConfig, assertProduction } from "../configuration/config.mjs";
import { HttpError } from "../sso/sso.mjs";

/** @type {[string, string[]][]} */
const SECRETS = [
  ["MAU_VTL_PORTAL_JWT_SECRET", ["secrets", "vtlPortalJwt"]],
  ["MAU_VTL_PORTAL_SECRET", ["secrets", "vtlPortal"]],
  ["MAU_EVENT_SECRET_VBL", ["secrets", "eventSources", "vbl"]],
  ["MAU_EVENT_SECRET_VTL", ["secrets", "eventSources", "vtl"]],
  ["MAU_EVENT_SECRET_PORTAL", ["secrets", "eventSources", "portal"]],
  ["MAU_VBL_WEBHOOK_SECRET", ["secrets", "vblWebhook"]],
  ["MAU_PORTAL_SSO_SECRET", ["secrets", "portalSso"]],
  ["MAU_STEPUP_SECRET", ["secrets", "stepup"]],
];
// groups copied wholesale from the freshly loaded config (small, flat, safe to swap)
/** @type {string[][]} */
const GROUPS = [
  ["limits"],
  ["abuse"],
  ["stepup"],
  ["notice"],
  ["oidc"],
  ["hosts"],
  ["metrics"],
  ["logging"],
  ["health"],
];
/** @type {string[][]} */
const SINGLES = [
  ["loginMode"],
  ["loginModeInvalid"],
  ["portalLoginUrl"],
  ["handoffTtlSec"],
  ["requireUnitRef"],
  ["nonceMax"],
  ["enrichWebhooks"],
  ["pullVblNotifications"],
  ["roleMap"],
  ["bus", "maxAttempts"],
  ["bus", "baseDelayMs"],
  ["bus", "maxDelayMs"],
  ["bus", "replayWindowSec"],
  ["bus", "pollIntervalMs"],
  ["gateway", "requestTimeoutMs"],
  ["publisher", "vbl", "accounts"],
  ["publisher", "vbl", "intervalMs"],
];
// things that need a restart; reported when they differ so an operator is never told "reloaded" when it was not
/** @type {string[][]} */
const RESTART = [
  ["gateway", "host"],
  ["gateway", "port"],
  ["gateway", "trustProxy"],
  ["gateway", "maxBody"],
  ["vbl", "url"],
  ["vtl", "url"],
  ["store", "path"],
  ["rateStore"],
  ["proxy"],
  ["secrets", "atRestKey"],
];
const get = (o, p) => p.reduce((x, k) => (x == null ? x : x[k]), o);
const set = (o, p, v) => {
  const last = p.pop();
  get(o, p)[last] = v;
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function reloadConfig(
  cfg,
  env,
  { limiters = {}, onChange = (/** @type {string[]} */ _c) => {} } = {},
) {
  const next = loadConfig(env),
    problems = assertProduction(next);
  if (problems.length)
    throw new HttpError(
      422,
      "reload refused: the new configuration is not valid for this environment",
      { problems },
    );
  if (next.env !== cfg.env)
    throw new HttpError(
      422,
      "reload refused: the environment (production/development) cannot change while running",
    );
  const changed = [],
    restart_required = [];
  for (const [name, path] of SECRETS)
    if (env[name] && env[name] !== get(cfg, path)) {
      set(cfg, [...path], env[name]);
      changed.push(name);
    }
  for (const path of GROUPS)
    if (!same(cfg[path[0]], next[path[0]])) {
      cfg[path[0]] = next[path[0]];
      changed.push(path.join("."));
    }
  for (const path of SINGLES)
    if (!same(get(cfg, path), get(next, path))) {
      set(cfg, [...path], get(next, path));
      changed.push(path.join("."));
    }
  for (const path of RESTART)
    if (!same(get(cfg, path), get(next, path)) && !(path[0] === "secrets" && !env.MAU_SECRETS_KEY))
      restart_required.push(path.join("."));
  for (const [name, rl] of Object.entries(limiters)) {
    const want = {
      login: cfg.limits.loginPerMin,
      loginUser: cfg.limits.loginPerMin,
      api: cfg.limits.apiPerMin,
      ingest: cfg.limits.ingestPerMin,
      institution: cfg.abuse.institutionIngestPerMin || 1,
    }[name];
    if (want && rl.limit !== want) rl.limit = want;
  }
  onChange(changed);
  return { reloaded: true, changed, restart_required };
}
