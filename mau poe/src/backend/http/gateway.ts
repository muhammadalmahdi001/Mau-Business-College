import { SERVICES_BY_CODE } from "../services";
import { PoeError } from "../core/service";
import type { Actor, Ctx } from "../core/types";

export interface GatewayRequest {
  method: string;
  path: string;
  body: unknown;
  actor: Actor | null;
}
export interface GatewayResponse {
  status: number;
  body: unknown;
}
export interface GatewayOptions {
  now?: () => Date;
  rt?: import("../runtime/types").Runtime;
  audit?: (e: { at: string; actor: string; code: string; ok: boolean; error?: string }) => void;
  maxBodyBytes?: number;
}

/**
 * Framework-agnostic gateway. The host supplies the authenticated actor from the EXISTING LMS identity provider (POE-SEC-001);
 * this module never authenticates anyone itself. Routes: GET /poe/services, GET /poe/services/:code, POST /poe/services/:code.
 */
export function createGateway(opts: GatewayOptions = {}) {
  const now = opts.now ?? (() => new Date());
  return async function handle(req: GatewayRequest): Promise<GatewayResponse> {
    if (!req.actor) return { status: 401, body: { error: "UNAUTHENTICATED" } };
    const m = /^\/poe\/services(?:\/(POE-[A-Z]+-\d{3}))?$/.exec(req.path);
    if (!m) return { status: 404, body: { error: "NOT_FOUND" } };
    const code = m[1];
    if (req.method === "GET" && !code)
      return {
        status: 200,
        body: Object.values(SERVICES_BY_CODE)
          .filter(
            (s) => s.meta.roles === "any" || s.meta.roles.some((r) => req.actor!.roles.includes(r)),
          )
          .map((s) => ({ code: s.meta.code, name: s.meta.name })),
      };
    const svc = code ? SERVICES_BY_CODE[code] : undefined;
    if (!svc) return { status: 404, body: { error: "UNKNOWN_SERVICE" } };
    if (req.method === "GET")
      return {
        status: 200,
        body: {
          code: svc.meta.code,
          name: svc.meta.name,
          roles: svc.meta.roles,
          covers: svc.meta.covers ?? [],
        },
      };
    if (req.method !== "POST") return { status: 405, body: { error: "METHOD_NOT_ALLOWED" } };
    if (opts.maxBodyBytes && JSON.stringify(req.body ?? null).length > opts.maxBodyBytes)
      return { status: 413, body: { error: "PAYLOAD_TOO_LARGE" } };
    const ctx: Ctx = { actor: req.actor, now, rt: opts.rt };
    try {
      const out = await svc.execute(req.body, ctx);
      opts.audit?.({ at: now().toISOString(), actor: req.actor.id, code: svc.meta.code, ok: true });
      return { status: 200, body: { data: out } };
    } catch (e) {
      const pe = e instanceof PoeError ? e : null;
      opts.audit?.({
        at: now().toISOString(),
        actor: req.actor.id,
        code: svc.meta.code,
        ok: false,
        error: pe?.code ?? "INTERNAL",
      });
      if (pe)
        return {
          status: pe.status,
          body: { error: pe.code, message: pe.message, details: pe.details },
        };
      return { status: 400, body: { error: "BAD_REQUEST", message: "malformed input" } }; // internal details intentionally not echoed (POE-OPS-008)
    }
  };
}
