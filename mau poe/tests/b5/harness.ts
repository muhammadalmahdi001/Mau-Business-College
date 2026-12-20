import { createApp, type PoeApp } from "../../src/backend/runtime/app";
import { seedDemo, makePng } from "../../src/backend/runtime/demo-seed";
import { C, C2 } from "../../src/backend/runtime/collections";
import type { Actor, Role } from "../../src/backend/core/types";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
export const tmpDir = (p = "poe-t-") => mkdtempSync(join(tmpdir(), p));

export { C, C2, makePng, assert };
export const T0 = new Date("2026-10-22T09:00:00Z"); // a Thursday, working hours in Nairobi (12:00 local)
export const actor = (id: string, ...roles: Role[]): Actor => ({ id, roles });
export const ADMIN = actor(
  "U-admin",
  "system_admin",
  "institution_admin",
  "registrar",
  "qa_officer",
  "programme_coordinator",
);
export const ADMIN2 = actor(
  "U-admin2",
  "system_admin",
  "institution_admin",
  "registrar",
  "qa_officer",
  "programme_coordinator",
);
export const LEARNER = actor("L1", "student");
export const LEARNER2 = actor("L2", "student");
export const ASSESSOR = actor("A1", "internal_assessor");
export const VERIFIER = actor("V1", "internal_verifier");
export const TRAINER = actor("T1", "trainer");
export const SYSTEM = actor("system:test", "system_admin", "institution_admin");

export interface Env {
  app: PoeApp;
  clock: { now: Date };
  call: <T = any>(code: string, input: unknown, a?: Actor) => Promise<T>;
  tick: (ms: number) => void;
  settle: () => Promise<unknown>;
  close: () => void;
}
/** A fresh in-memory subsystem with the demo data loaded and a clock the test controls. */
export async function boot(
  opts: {
    demo?: boolean;
    start?: Date;
    dataDir?: string;
    notifier?: import("../../src/backend/runtime/types").Notifier;
  } = {},
): Promise<Env> {
  const clock = { now: opts.start ?? new Date(T0) };
  const app = createApp({
    secret: "t".repeat(40),
    clock: () => clock.now,
    dataDir: opts.dataDir,
    notifier: opts.notifier,
  });
  if (opts.demo !== false) await seedDemo(app);
  return {
    app,
    clock,
    call: (code, input, a = ADMIN) => app.rt.call(code, input, a) as Promise<any>,
    tick: (ms) => {
      clock.now = new Date(clock.now.getTime() + ms);
    },
    settle: () => app.settle(),
    close: () => app.close(),
  };
}
/** Runs fn and returns the thrown PoeError (status, code, message) or fails the test if nothing was thrown. */
export async function refused(
  p: Promise<unknown>,
): Promise<{ status: number; code: string; message: string }> {
  try {
    await p;
  } catch (e: any) {
    return { status: e.status ?? 0, code: e.code ?? "", message: String(e.message) };
  }
  throw new assert.AssertionError({ message: "expected the call to be refused, but it succeeded" });
}
export const HOUR = 3_600_000;
export const DAY = 86_400_000;
/** Puts a portfolio into the given state with fixed ids, for tests that need review/verification flows. */
export function putPortfolio(env: Env, id: string, over: Record<string, unknown> = {}) {
  const base = {
    id,
    learnerId: "L1",
    registrationNo: "R-1",
    programmeId: "PRG1",
    qualificationId: "Q1",
    curriculumVersion: "1",
    state: "active",
    unitIds: ["U1", "U2"],
    createdAt: env.clock.now.toISOString(),
    stateHistory: [],
    trainerId: "T1",
  };
  env.app.store.put(C.portfolio, id, { ...base, ...over });
  return { ...base, ...over };
}
/** An actor holding every staff role, for tests of pure domain logic where the role gate is not the subject. */
export const STAFF = actor(
  "U-staff",
  "trainer",
  "internal_assessor",
  "internal_verifier",
  "external_assessor",
  "external_verifier",
  "centre_manager",
  "programme_coordinator",
  "attachment_supervisor",
  "employer_rep",
  "rpl_assessor",
  "qa_officer",
  "registrar",
  "institution_admin",
  "system_admin",
  "auditor",
);
/** Boots a fresh empty subsystem, runs one service as STAFF (or the given actor) and closes it. */
export async function once<T = any>(code: string, input: unknown, a: Actor = STAFF): Promise<T> {
  const env = await boot({ demo: false });
  try {
    return await env.call<T>(code, input, a);
  } finally {
    env.close();
  }
}
