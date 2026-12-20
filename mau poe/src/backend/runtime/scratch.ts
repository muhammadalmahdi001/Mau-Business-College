import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Actor, Role } from "../core/types";
import type { PoeApp } from "./app";
import type { Notifier, Runtime } from "./types";

/**
 * A throw-away instance of the whole subsystem, used by the acceptance probes (Batch 6). It has its own store, queue, blobs, keys and
 * clock, so nothing a probe does can reach the live records. `app` and the seeding code are imported on demand because the services
 * that use this module are themselves loaded by `app`.
 */
export interface ScratchOptions {
  demo?: boolean; // load the demo programme, people and portfolio P1 (default true)
  durable?: boolean; // keep a data directory with a real journal and encrypted blob files (default false: in memory)
  start?: Date;
  secret?: string;
  notifier?: Notifier;
  devActor?: boolean;
  features?: Record<string, boolean>;
}
export interface Scratch {
  app: PoeApp;
  rt: Runtime;
  clock: { now: Date };
  dir: string | null;
  secret: string;
  call<T = any>(code: string, input: unknown, actor?: Actor): Promise<T>;
  tick(ms: number): void;
  settle(): Promise<{ rounds: number; jobs: number }>;
  /** Closes the instance and opens a new one on the same data directory (durable only): what a process restart looks like. */
  reopen(over?: Partial<ScratchOptions>): Promise<Scratch>;
  /** Starts the real HTTP server on an ephemeral loopback port. The returned function stops it. */
  listen(): Promise<{ url: string; stop: () => Promise<void> }>;
  close(): void;
}

export const A = (id: string, ...roles: Role[]): Actor => ({ id, roles });
export const ACTORS = {
  admin: A(
    "U-admin",
    "system_admin",
    "institution_admin",
    "registrar",
    "qa_officer",
    "programme_coordinator",
  ),
  admin2: A(
    "U-admin2",
    "system_admin",
    "institution_admin",
    "registrar",
    "qa_officer",
    "programme_coordinator",
  ),
  learner: A("L1", "student"),
  learner2: A("L2", "student"),
  assessor: A("A1", "internal_assessor"),
  assessor2: A("A2", "internal_assessor"),
  verifier: A("V1", "internal_verifier"),
  trainer: A("T1", "trainer"),
  auditor: A("AUD1", "auditor"),
};
export const T0 = new Date("2026-10-22T09:00:00Z");

export async function createScratch(o: ScratchOptions = {}): Promise<Scratch> {
  const { createApp } = await import("./app");
  const { seedDemo } = await import("./demo-seed");
  const secret = o.secret ?? "scratch-secret-".padEnd(40, "x");
  const clock = { now: o.start ? new Date(o.start) : new Date(T0) };
  const dir = o.durable ? mkdtempSync(join(tmpdir(), "poe-scratch-")) : null;
  const servers: Server[] = [];
  const build = async (opts: ScratchOptions, seed: boolean): Promise<Scratch> => {
    const app = createApp({
      secret,
      clock: () => clock.now,
      dataDir: dir ?? undefined,
      notifier: opts.notifier ?? o.notifier,
      allowDevActorHeader: opts.devActor ?? o.devActor ?? false,
      features: opts.features ?? o.features,
      fsync: false,
    });
    if (seed && (opts.demo ?? o.demo ?? true)) await seedDemo(app);
    const self: Scratch = {
      app,
      rt: app.rt,
      clock,
      dir,
      secret,
      call: (code, input, actor = ACTORS.admin) => app.rt.call(code, input, actor) as Promise<any>,
      tick: (ms) => {
        clock.now = new Date(clock.now.getTime() + ms);
      },
      settle: () => app.settle(),
      async reopen(over = {}) {
        app.close();
        return build({ ...opts, ...over }, false);
      },
      async listen() {
        const { createHttpServer } = await import("./server");
        const { pkgRoot } = await import("../core/pkgfiles");
        const root = pkgRoot();
        const srv = createHttpServer(app, {
          maxRequestsPerMinute: 1_000_000,
          staticDir: root ? join(root, "dist") : undefined,
        });
        servers.push(srv);
        await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
        return {
          url: `http://127.0.0.1:${(srv.address() as AddressInfo).port}`,
          stop: () =>
            new Promise<void>((r) => {
              srv.closeAllConnections?.();
              srv.close(() => r());
            }),
        };
      },
      close() {
        for (const s of servers.splice(0)) {
          s.closeAllConnections?.();
          s.close();
        }
        app.close();
        if (dir) {
          try {
            rmSync(dir, { recursive: true, force: true });
          } catch {
            /* already gone */
          }
        }
      },
    };
    return self;
  };
  return build(o, true);
}

export interface MockRequest {
  method: string;
  path: string;
  query: URLSearchParams;
  headers: Record<string, string | string[] | undefined>;
  body: any;
}
export interface MockServer {
  url: string;
  reqs: MockRequest[];
  close: () => Promise<void>;
}
/** A real HTTP server on a loopback port standing in for the host portal's APIs (gradebook, lab, notification service...). Everything the adapters do goes over a real socket. */
export async function mockHttp(
  handler: (r: MockRequest) =>
    | { status?: number; body?: unknown; headers?: Record<string, string>; delayMs?: number }
    | Promise<{
        status?: number;
        body?: unknown;
        headers?: Record<string, string>;
        delayMs?: number;
      }>,
): Promise<MockServer> {
  const reqs: MockRequest[] = [];
  const srv = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", async () => {
      const u = new URL(req.url ?? "/", "http://x");
      let body: any = null;
      try {
        body = JSON.parse(Buffer.concat(chunks).toString() || "null");
      } catch {
        /* not JSON */
      }
      const m: MockRequest = {
        method: req.method ?? "GET",
        path: u.pathname,
        query: u.searchParams,
        headers: req.headers,
        body,
      };
      reqs.push(m);
      const r = await handler(m);
      if (r.delayMs) await new Promise((x) => setTimeout(x, r.delayMs));
      res.writeHead(r.status ?? 200, { "content-type": "application/json", ...(r.headers ?? {}) });
      res.end(JSON.stringify(r.body ?? {}));
    });
  });
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
  return {
    url: `http://127.0.0.1:${(srv.address() as AddressInfo).port}`,
    reqs,
    close: () =>
      new Promise<void>((r) => {
        srv.closeAllConnections?.();
        srv.close(() => r());
      }),
  };
}

/** Registers a host integration in a scratch instance the way an administrator would (POE-INT adapters read `integration:<name>` from configuration). */
export function configureIntegration(
  s: Scratch,
  name: string,
  baseUrl: string,
  extra: Record<string, unknown> = {},
): void {
  s.rt.store.put("admin.config", `integration:${name}`, {
    name,
    baseUrl,
    auth: { kind: "none" },
    allowPrivateNetwork: true,
    enabled: true,
    ...extra,
  });
}

/** Calls the scratch instance's real HTTP surface as the given actor (development actor header is enabled on scratch instances only). */
export async function httpCall(
  url: string,
  actor: Actor,
  path: string,
  init: {
    method?: string;
    body?: unknown;
    raw?: Uint8Array;
    headers?: Record<string, string>;
  } = {},
): Promise<{ status: number; body: any; bytes: Uint8Array; ms: number }> {
  const t0 = performance.now();
  const r = await fetch(url + path, {
    method: init.method ?? (init.body !== undefined ? "POST" : "GET"),
    headers: {
      "x-poe-dev-actor": `${actor.id}:${actor.roles.join(",")}`,
      ...(init.body !== undefined ? { "content-type": "application/json" } : {}),
      ...(init.headers ?? {}),
    },
    body: init.raw
      ? (init.raw as any)
      : init.body !== undefined
        ? JSON.stringify(init.body)
        : undefined,
  });
  const bytes = new Uint8Array(await r.arrayBuffer());
  let body: any = null;
  try {
    body = JSON.parse(Buffer.from(bytes).toString("utf8"));
  } catch {
    /* binary */
  }
  return { status: r.status, body, bytes, ms: performance.now() - t0 };
}
/** POST /api/poe/services/<code> as an actor; returns the unwrapped `data` on success and the error body otherwise. */
export const httpService = (url: string, actor: Actor, code: string, input: unknown) =>
  httpCall(url, actor, `/api/poe/services/${code}`, { body: input });

export const percentile = (xs: number[], p: number): number => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))];
};
export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** A valid PNG whose first `noiseRows` rows come from a seeded generator (the rest is flat colour, which keeps the file small while staying unique), so it neither compresses away nor repeats between seeds (unlike the flat-colour demo image). Distinct seeds give distinct bytes and hashes. */
export async function makeNoisePng(
  w: number,
  h: number,
  seed: number,
  noiseRows = h,
): Promise<Uint8Array> {
  const { deflateSync } = await import("node:zlib");
  const { crc32 } = await import("../core/zip");
  let x = (seed * 2654435761 + 1) >>> 0;
  const rnd = () => {
    x ^= x << 13;
    x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5;
    x >>>= 0;
    return x;
  };
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0;
    for (let i = 1; i <= w * 3; i++) raw[y * (w * 3 + 1) + i] = y < noiseRows ? rnd() & 255 : 120;
  }
  const chunk = (t: string, d: Uint8Array) => {
    const o = Buffer.alloc(12 + d.length);
    o.writeUInt32BE(d.length, 0);
    o.write(t, 4, "latin1");
    Buffer.from(d).copy(o, 8);
    o.writeUInt32BE(crc32(o.subarray(4, 8 + d.length)), 8 + d.length);
    return o;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return new Uint8Array(
    Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk("IHDR", ihdr),
      chunk("IDAT", deflateSync(raw)),
      chunk("IEND", new Uint8Array(0)),
    ]),
  );
}
/** Adds learners and their active portfolios to a scratch instance (setup only; the probes then act through the real services). */
export function seedLearners(
  s: Scratch,
  n: number,
  opts: { programmeId?: string; trainerId?: string } = {},
): string[] {
  const ids: string[] = [];
  const now = s.clock.now.toISOString();
  for (let k = 1; k <= n; k++) {
    s.rt.store.put("poe.person", `L${k}`, {
      id: `L${k}`,
      name: `Learner ${k}`,
      kind: "student",
      registrationNo: `R-${k}`,
      programmeId: opts.programmeId ?? "PRG1",
    });
    s.rt.store.put("poe.portfolio", `P${k}`, {
      id: `P${k}`,
      learnerId: `L${k}`,
      registrationNo: `R-${k}`,
      programmeId: opts.programmeId ?? "PRG1",
      qualificationId: "Q1",
      curriculumVersion: "1",
      state: "active",
      unitIds: ["U1", "U2"],
      createdAt: now,
      trainerId: opts.trainerId ?? "T1",
      stateHistory: [],
    });
    ids.push(`P${k}`);
  }
  return ids;
}

/** An actor holding every role, for probes of pure rules where the role gate is not the subject. */
export const STAFF_ALL: Actor = A(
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
/** Submits P1 as its learner and lets automation assign the assessor, leaving the portfolio under review with an open review. */
export async function submitDemo(s: Scratch, portfolioId = "P1", learnerId = "L1"): Promise<void> {
  await s.call("POE-CORE-010", { portfolioId, to: "submitted" }, A(learnerId, "student"));
  await s.settle();
}

/** Takes the demo portfolio all the way to `verified`: submission, automatic assignment, a decision on every criterion by the assigned assessor, then independent verification. */
export async function verifyDemo(
  s: Scratch,
  outcomes: Record<string, string> = {},
  portfolioId = "P1",
): Promise<string[]> {
  await submitDemo(s, portfolioId);
  const ids: string[] = [];
  for (const c of ["C1", "C2", "C3", "C4"])
    ids.push(
      (
        await s.call(
          "POE-AUD-008",
          {
            op: "record",
            portfolioId,
            criterionId: c,
            outcome: outcomes[c] ?? "competent",
            rationale:
              "Observed the task being completed to the standard and the evidence supports it",
          },
          ACTORS.assessor,
        )
      ).decision.id,
    );
  await s.call("POE-CORE-010", { portfolioId, to: "verified" }, ACTORS.verifier);
  await s.settle();
  return ids;
}
