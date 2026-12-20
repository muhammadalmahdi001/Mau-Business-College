import { createApp } from "../../src/backend/runtime/app";
import { seedDemo } from "../../src/backend/runtime/demo-seed";
import { seedDemoF2 } from "../../src/backend/runtime/demo-seed-f2";
import { seedDemoF3 } from "../../src/backend/runtime/demo-seed-f3";
import { seedDemoF4All } from "../../src/backend/runtime/demo-seed-f4";
import { handleBff } from "../../src/backend/bff";
import { ALL_SPECS } from "../../src/backend/bff/f5/registry";
import { sampleIds } from "../../src/backend/bff/f5/lookups";
import { C, C2 } from "../../src/backend/runtime/collections";
import { F4B } from "../../src/backend/bff/f4b/store";
import type { Persona } from "../../src/backend/bff/personas";

/* Shared set-up for the batch F5 tests: a demo app, one signed-in actor per role family, and a way to run every feature. */

export const ACTORS: Record<Persona, any> = {
  learner: { id: "L1", roles: ["student"] },
  trainer: { id: "T1", roles: ["trainer", "attachment_supervisor", "employer_rep"] },
  assessor: { id: "A1", roles: ["internal_assessor", "rpl_assessor"] },
  verifier: { id: "V1", roles: ["internal_verifier"] },
  coordinator: { id: "C1", roles: ["programme_coordinator"] },
  admin: { id: "R1", roles: ["registrar", "qa_officer", "institution_admin", "system_admin"] },
};

export async function boot() {
  const app = createApp({
    secret: "test-secret-test-secret-test-secret",
    dataDir: undefined as never,
  } as never);
  await seedDemo(app);
  await seedDemoF2(app).catch(() => undefined);
  await seedDemoF3(app).catch(() => undefined);
  await seedDemoF4All(app).catch(() => undefined);
  return app;
}

export const get = (app: any, path: string, a: any) =>
  handleBff(
    app,
    {
      method: "GET",
      path: "/api/poe/v1" + path.split("?")[0],
      query: new URLSearchParams(path.split("?")[1] ?? ""),
      readJson: async () => null,
    },
    a,
  ) as Promise<any>;
export const post = (app: any, path: string, body: unknown, a: any) =>
  handleBff(
    app,
    {
      method: "POST",
      path: "/api/poe/v1" + path,
      query: new URLSearchParams(),
      readJson: async () => body,
    },
    a,
  ) as Promise<any>;

/** Replaces placeholders in a sample with ids found in the demo data. */
export function resolve(value: any, ids: Record<string, string | undefined>): any {
  if (typeof value === "string") return value in ids ? ids[value] : value;
  if (Array.isArray(value)) return value.map((v) => resolve(v, ids));
  if (value && typeof value === "object")
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, resolve(v, ids)]));
  return value;
}

export function placeholders(app: any, portfolioId: string): Record<string, string | undefined> {
  const store = app.store;
  const first = (coll: string, pred?: (d: any) => boolean) =>
    store.list(coll, pred)[0]?.doc?.id as string | undefined;
  return {
    __first__: first(C.decision, (d: any) => d.portfolioId === portfolioId),
    __task__: first(C2.tasks),
    __placement__: first(F4B.placement),
    __tool__: store.list("f5.rec", (r: any) => r.kind === "tool")[0]?.doc?.key,
  };
}

export interface RunResult {
  code: string;
  status: number;
  tone?: string;
  headline?: string;
  error?: string;
}

/** Runs every feature once with its own sample values, as the first role that may use it. */
export async function runAll(app: any): Promise<RunResult[]> {
  const out: RunResult[] = [];
  const ctx = { actor: ACTORS.coordinator, app } as any;
  const s = sampleIds(ctx);
  const now = new Date().toISOString();
  app.store.put(C.decision, "DEC-F5", {
    id: "DEC-F5",
    portfolioId: s.portfolio,
    unitId: s.unit,
    criterionId: s.criteria[0],
    outcome: "competent",
    decidedBy: s.assessor,
    decidedAt: now,
    status: "final",
    rationale: "Accepted evidence shows accurate measuring",
    prevHash: "",
    hash: "x",
  });
  app.store.put(C2.tasks, "T-F5", {
    id: "T-F5",
    title: "Mark out a frame",
    unitId: s.unit,
    criterionIds: s.criteria,
    method: "observation",
    kind: "practical",
  });
  // A tool must exist before the approval, validation and register features can be tried.
  const first = ALL_SPECS.find((f) => f.code === "POE-ASMT-019")!;
  await post(app, "/f5/run/POE-ASMT-019", { values: first.sample(s) }, ACTORS.trainer);
  for (const f of ALL_SPECS) {
    const persona = f.personas[0];
    const ids = placeholders(app, s.portfolio);
    const values = resolve(f.sample(s), ids);
    const r = await post(app, `/f5/run/${f.code}`, { values }, ACTORS[persona]);
    out.push({
      code: f.code,
      status: r.status,
      tone: r.body?.summary?.tone,
      headline: r.body?.summary?.headline,
      error: typeof r.body?.error === "string" ? r.body.error : JSON.stringify(r.body?.error ?? ""),
    });
  }
  return out;
}
