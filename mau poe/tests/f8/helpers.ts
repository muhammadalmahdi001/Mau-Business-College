import { createApp, type PoeApp } from "../../src/backend/runtime/app";
import { seedDemo } from "../../src/backend/runtime/demo-seed";
import { handleBff } from "../../src/backend/bff";
import type { Actor, Role } from "../../src/backend/core/types";

export const secret = "test-secret-test-secret-test-secret-1234";
export const who = (id: string, ...roles: Role[]): Actor => ({ id, roles });
export const QA = who("qa1", "qa_officer");
export const QA2 = who("qa2", "qa_officer");
export const ADMIN = who("admin1", "institution_admin");
export const SYSADMIN = who("sys1", "system_admin");
export const COORD = who("coord1", "programme_coordinator");
export const VERIFIER = who("ver1", "internal_verifier");

/** A clock the test moves by hand, so effective dates and expiries are exact. */
export function makeClock(start = "2026-11-02T08:00:00.000Z") {
  let t = Date.parse(start);
  const clock = () => new Date(t);
  return {
    clock,
    advance: (ms: number) => {
      t += ms;
    },
    set: (iso: string) => {
      t = Date.parse(iso);
    },
  };
}

export async function boot(
  opts: { seed?: boolean; clock?: () => Date; fetchImpl?: typeof fetch } = {},
): Promise<PoeApp> {
  const app = createApp({
    secret,
    clock: opts.clock,
    fetchImpl: opts.fetchImpl,
    allowDevActorHeader: true,
  } as never);
  if (opts.seed !== false) await seedDemo(app);
  return app;
}

export interface Reply<T = any> {
  status: number;
  body: T;
}
export async function bff<T = any>(
  app: PoeApp,
  actor: Actor,
  method: "GET" | "POST",
  path: string,
  body?: unknown,
): Promise<Reply<T>> {
  const [p, q = ""] = path.split("?");
  return (await handleBff(
    app,
    {
      method,
      path: `/api/poe/v1${p}`,
      query: new URLSearchParams(q),
      readJson: async () => body ?? null,
    },
    actor,
  )) as Reply<T>;
}

/** Walks a setting from nothing to live: create, submit as `author`, approve as `approver`. Returns the version id. */
export async function goLive(
  app: PoeApp,
  kind: any,
  scope: string,
  content: any,
  author: Actor,
  approver: Actor,
  name = "Test setting",
): Promise<string> {
  const v = app.settings.create(author, { kind, scope, name, content });
  await app.settings.submit(author, v.id);
  await app.settings.approve(approver, v.id);
  return v.id;
}
