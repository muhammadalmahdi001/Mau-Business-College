import type { Ctx, PoeService, Role, ServiceMeta } from "./types";
import type { Runtime } from "../runtime/types";
import { INPUT_SCHEMAS } from "./input-schemas";

export class PoeError extends Error {
  constructor(
    public code: string,
    message: string,
    public status: number,
    public details?: unknown,
  ) {
    super(message);
    this.name = "PoeError";
  }
}
export const forbidden = (m: string) => new PoeError("FORBIDDEN", m, 403);
export const invalid = (m: string, d?: unknown) => new PoeError("VALIDATION", m, 422, d);
export const conflict = (m: string) => new PoeError("CONFLICT", m, 409);
export const notFound = (m: string) => new PoeError("NOT_FOUND", m, 404);

export function ensure(cond: unknown, message: string, details?: unknown): asserts cond {
  if (!cond) throw invalid(message, details);
}
export const hasRole = (c: Ctx, ...r: Role[]) => c.actor.roles.some((x) => r.includes(x));

/**
 * Input-shape failures are the caller's fault, not a server fault. A missing body, a missing nested object or a field of the wrong type surfaces inside a service as a TypeError/RangeError;
 * at the service boundary that becomes a typed 422 VALIDATION error that names the service (internal error text is never echoed, POE-OPS-008), so the caller gets an actionable answer and the audit trail records it as VALIDATION rather than INTERNAL.
 * Anything else (PoeError, I/O errors, bugs that are not shape-related) passes through unchanged.
 */
export function asInputError(code: string, e: unknown): unknown {
  if (e instanceof PoeError) return e;
  if (e instanceof TypeError || e instanceof RangeError) {
    return new PoeError(
      "VALIDATION",
      `${code}: the request is missing a required field or a field has the wrong type`,
      422,
      { kind: "input_shape" },
    );
  }
  return e;
}

const label = (n: string) =>
  n
    .replace(/([A-Z])/g, " $1")
    .replace(/_/g, " ")
    .toLowerCase();
/**
 * Field-level request validation generated from each service's declared input type (tools/gen-input-schemas.py). Checks the top-level shape only: the body must be an object,
 * required fields must be present, and scalar/array/enum fields must have the declared type. Returns one entry per bad field; nested content is the service's own business.
 */
export function validateInput(
  code: string,
  input: unknown,
): Array<{ field: string; problem: string }> {
  const schema = INPUT_SCHEMAS[code];
  if (!schema) return [];
  if (input === null || typeof input !== "object" || Array.isArray(input))
    return [{ field: "(body)", problem: "the request must be a JSON object" }];
  const o = input as Record<string, unknown>;
  const out: Array<{ field: string; problem: string }> = [];
  for (const [name, kind, required, options] of schema) {
    const v = o[name];
    if (v === undefined || v === null) {
      if (required) out.push({ field: name, problem: `${label(name)} is required` });
      continue;
    }
    const bad = (what: string) =>
      out.push({ field: name, problem: `${label(name)} must be ${what}` });
    switch (kind) {
      case "s":
        if (typeof v !== "string") bad("text");
        break;
      case "n":
        if (typeof v !== "number" || !Number.isFinite(v)) bad("a number");
        break;
      case "b":
        if (typeof v !== "boolean") bad("true or false");
        break;
      case "sa":
        if (!Array.isArray(v) || v.some((x) => typeof x !== "string")) bad("a list of text values");
        break;
      case "na":
        if (!Array.isArray(v) || v.some((x) => typeof x !== "number" || !Number.isFinite(x)))
          bad("a list of numbers");
        break;
      case "e":
        if (typeof v !== "string" || !(options ?? []).includes(v))
          bad(`one of: ${(options ?? []).join(", ")}`);
        break;
      case "o":
        if (typeof v !== "object" || Array.isArray(v)) bad("an object");
        break;
      case "a":
        if (!Array.isArray(v)) bad("a list");
        break;
      default:
        break;
    }
  }
  return out;
}

/** Every service is wrapped so role checks happen server-side, regardless of the caller (POE-SEC-010), and input-shape failures are typed (see asInputError). */
export function defineService<I, O>(
  meta: ServiceMeta,
  fn: (input: I, ctx: Ctx) => O | Promise<O>,
): PoeService<I, O> {
  return {
    meta,
    execute(input, ctx) {
      if (
        meta.roles !== "any" &&
        !ctx.actor.roles.some((r) => (meta.roles as Role[]).includes(r))
      ) {
        throw forbidden(`${meta.code}: role not permitted`);
      }
      const problems = validateInput(meta.code, input);
      if (problems.length)
        throw new PoeError(
          "VALIDATION",
          `${meta.code}: ${problems.length} problem${problems.length === 1 ? "" : "s"} in the request: ${problems.map((p) => p.problem).join("; ")}`,
          422,
          { kind: "input_schema", fields: problems },
        );
      // Async services return a Promise at runtime; every caller (gateway, rt.call, scheduler, queue) awaits the result.
      try {
        const out = fn(input, ctx);
        if (out && typeof (out as { then?: unknown }).then === "function")
          return (out as Promise<O>).catch((e) => {
            throw asInputError(meta.code, e);
          }) as O;
        return out as O;
      } catch (e) {
        throw asInputError(meta.code, e);
      }
    },
  };
}

/** Stateful services need the subsystem runtime (store, queue, blobs). Without one they fail clearly instead of pretending to work. */
export function needRt(ctx: Ctx): Runtime {
  if (!ctx.rt)
    throw new PoeError(
      "RUNTIME_REQUIRED",
      "this operation needs the PoE runtime (store/queue/blobs); start the subsystem with createApp()",
      503,
    );
  return ctx.rt;
}

/** Lets one service call another that has a narrower role list, acting under a named role for that call only (never widens what the HTTP caller could do directly: the outer service's own role list still applies). */
export function asRole(ctx: Ctx, ...roles: Role[]): Ctx {
  return { ...ctx, actor: { ...ctx.actor, roles } };
}
