// A45 INTG — shared guards for the integration services: roles, the "provider not configured" answer, and env readers. Every outbound adapter takes an injectable transport so tests (and the test environments of INTG049) never touch a real provider.
export * from "./a44-kit.js";
import { fail, mustBeRole, type Actor } from "./a44-kit.js";

export const INTG_ADMINS = ["SUPER_ADMIN", "ICT_ADMIN"] as const;
export const INTG_REGISTRY = [
  "SUPER_ADMIN",
  "ICT_ADMIN",
  "REGISTRAR",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
] as const;
export const INTG_VIEWERS = [
  "SUPER_ADMIN",
  "ICT_ADMIN",
  "QA_OFFICER",
  "AUDITOR",
  "REGISTRAR",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
] as const;
export const mustAdminIntg = (a: Actor) =>
  mustBeRole(a, INTG_ADMINS, "Integration settings are for platform administrators.");
export const mustRegistryIntg = (a: Actor) =>
  mustBeRole(a, INTG_REGISTRY, "This is for the registry and administrators.");
export const mustViewIntg = (a: Actor) =>
  mustBeRole(
    a,
    INTG_VIEWERS,
    "Integration reports are for administrators, the registry, QA and auditors.",
  );
export const notConfigured = (what: string, vars: string): never =>
  fail(503, `${what} is not configured on this server. Set ${vars} to switch it on.`);
export const env = (k: string, e: NodeJS.ProcessEnv = process.env) => (e[k] ?? "").trim();
export const configured = (keys: string[], e: NodeJS.ProcessEnv = process.env) =>
  keys.every((k) => env(k, e).length > 0);
export const asUrl = (v: string) => v.replace(/\/+$/, "");
export type HttpResult = { status: number; body: string };
export type Http = (
  url: string,
  init: { method: string; headers?: Record<string, string>; body?: string },
) => Promise<HttpResult>;
/** Default HTTP transport: 8-second timeout, body capped at 64 KB. */
export const realHttp: Http = async (url, init) => {
  const r = await fetch(url, { ...init, signal: AbortSignal.timeout(8000) });
  return { status: r.status, body: (await r.text()).slice(0, 65_536) };
};
export { activeUsersWithRole } from "./a35-kit.js";
