// A40 PERF007 — content delivery network integration. Reads CDN_URL against the origin, returns the cache-header plan for the CDN (fingerprinted assets for a year, shell revalidated, API never cached) and, given a CDN response's headers for a URL, checks them with the A39 static-asset rules. Black: needs a deployed CDN.
import { assetHeaderProblems } from "./a39-perf-rules.js";
import { CDN_PLAN, cdnProblems, type Finding } from "./a40-perf-rules.js";
import { fail } from "./a35-kit.js";
import { history, mustAdmin, store, type Actor } from "./infra-readiness-kit.js";
export const plan = () => CDN_PLAN;
export function check(
  actor: Actor,
  env: Record<string, string | undefined> = process.env,
  now = new Date(),
) {
  mustAdmin(actor);
  const p = cdnProblems({ cdnUrl: env.CDN_URL, originUrl: env.FRONTEND_URL });
  return store(
    actor,
    "PERF007",
    p.length
      ? p.map((t): Finding => ({ level: "warn", text: t }))
      : [{ level: "ok", text: "CDN_URL is https and differs from the origin." }],
    JSON.stringify(CDN_PLAN, null, 2),
    now,
  );
}
export function checkResponse(
  actor: Actor,
  url: string,
  headers: Record<string, string | undefined>,
  now = new Date(),
) {
  mustAdmin(actor);
  if (!/^https?:\/\//.test(url)) return fail(400, "Give the full asset URL.");
  const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v])),
    p = assetHeaderProblems(url, lower);
  return store(
    actor,
    "PERF007",
    p.length
      ? p.map((t): Finding => ({ level: "warn", text: t }))
      : [{ level: "ok", text: "Headers on the CDN response look right." }],
    undefined,
    now,
  );
}
export const runs = (actor: { role: string }) => history(actor, "PERF007");
