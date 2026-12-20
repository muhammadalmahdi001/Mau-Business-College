import { createApp, type PoeApp } from "./app";
import { C } from "./collections";
import { suspendedIds } from "../bff/admin";
import { hashPassword } from "../core/crypto";
import { seedDemo, seedDemoUsers } from "./demo-seed";
import { seedDemoF2, seedDemoUsersF2 } from "./demo-seed-f2";
import { seedDemoF3, seedDemoUsersF3 } from "./demo-seed-f3";
import { seedDemoF4All } from "./demo-seed-f4";

/**
 * Removes the trial data and the demo sign-in accounts from an installation.
 *
 * How it knows what is demo data: it loads the demo seeds into two throw-away in-memory instances, one with and one without the seeds,
 * and takes the difference. Only records that the seeds create (same collection, same id) are candidates, so real records are never
 * matched by a guess. Volatile bookkeeping (jobs, events, sessions, history) is left alone, and files are released through the blob store.
 * Refuses to run when a real account is attached to a person the demo created, because that would remove a real person's records.
 */
const VOLATILE = new Set([
  "audit.chain",
  "queue.jobs",
  "queue.keys",
  "bus.events",
  "bus.cursors",
  "identity.sessions",
  "health.history",
  "notify.sent",
  "backup.runs",
  "blob.meta",
  "blob.remote-delete",
  "sched.entries",
  "auto.rules",
]);
const SECRET = "purge-demo-scratch-secret-0123456789-abcdefghij";

export const DEMO_USERNAME = /^demo-/;

export interface PurgePlan {
  users: string[];
  records: Array<{ collection: string; id: string }>;
  blockers: string[];
  byCollection: Record<string, number>;
}

export async function demoFingerprint(): Promise<Array<{ collection: string; id: string }>> {
  const plain = createApp({ secret: SECRET });
  const seeded = createApp({ secret: SECRET });
  try {
    await seedDemo(seeded);
    seedDemoUsers(seeded, "scratch-password-1", hashPassword);
    await seedDemoF2(seeded);
    seedDemoUsersF2(seeded, "scratch-password-1", hashPassword);
    await seedDemoF3(seeded);
    seedDemoUsersF3(seeded, "scratch-password-1", hashPassword);
    await seedDemoF4All(seeded);
    const base = plain.store.export();
    const more = seeded.store.export();
    const out: Array<{ collection: string; id: string }> = [];
    for (const [col, rows] of Object.entries(more)) {
      if (VOLATILE.has(col) || col === C.users) continue;
      for (const id of Object.keys(rows)) if (!base[col]?.[id]) out.push({ collection: col, id });
    }
    return out;
  } finally {
    plain.close();
    seeded.close();
  }
}

export async function planPurge(app: PoeApp): Promise<PurgePlan> {
  const fp = await demoFingerprint();
  const users = app.store
    .list<{ username: string; actorId?: string }>(C.users)
    .filter((u) => DEMO_USERNAME.test(u.doc.username))
    .map((u) => u.doc.username);
  const personIds = new Set(
    fp.filter((f) => f.collection === C.person || f.collection === C.staff).map((f) => f.id),
  );
  const blockers = app.store
    .list<{ username: string; actorId?: string }>(C.users)
    .filter(
      (u) => !DEMO_USERNAME.test(u.doc.username) && u.doc.actorId && personIds.has(u.doc.actorId),
    )
    .map(
      (u) =>
        `account "${u.doc.username}" acts as ${u.doc.actorId}, a person created by the demo data; give it a real person record first`,
    );
  const records = fp.filter((f) => app.store.get(f.collection, f.id));
  const gone = new Set(
    records
      .filter(
        (r) =>
          r.collection === C.portfolio || r.collection === C.person || r.collection === C.staff,
      )
      .map((r) => r.id),
  );
  for (const m of app.store.list<{ portfolioId?: string; uploadedBy?: string }>(C.fileMeta))
    if (
      (m.doc.portfolioId && gone.has(m.doc.portfolioId)) ||
      (m.doc.uploadedBy && gone.has(m.doc.uploadedBy))
    )
      if (!records.some((r) => r.collection === C.fileMeta && r.id === m.id))
        records.push({ collection: C.fileMeta, id: m.id });
  const byCollection: Record<string, number> = {};
  for (const r of records) byCollection[r.collection] = (byCollection[r.collection] ?? 0) + 1;
  return { users, records, blockers, byCollection };
}

export async function purgeDemo(
  app: PoeApp,
  opts: { confirm: boolean },
): Promise<
  PurgePlan & { executed: boolean; filesReleased: number; sessionsRemoved: number; backup?: string }
> {
  const plan = await planPurge(app);
  if (!opts.confirm || plan.blockers.length)
    return { ...plan, executed: false, filesReleased: 0, sessionsRemoved: 0 };
  let backup: string | undefined;
  try {
    const b: any = await app.rt.call("POE-AUTO-009", { verify: true }, {
      id: "system",
      roles: ["system_admin"],
    } as never);
    if (!b?.verified) throw new Error("the backup did not verify");
    backup = b.file;
  } catch (e: any) {
    throw new Error(`no purge without a verified backup first: ${e.message}`);
  }
  const demoUsers = app.store
    .list<{ username: string; actorId?: string }>(C.users)
    .map((u) => u.doc)
    .filter((u) => plan.users.includes(u.username));
  let released = 0;
  for (const r of plan.records)
    if (r.collection === C.fileMeta) {
      const m = app.store.get<{ blobKey?: string }>(C.fileMeta, r.id);
      if (m?.blobKey) {
        try {
          app.rt.blobs.release(m.blobKey);
          released++;
        } catch {
          /* already gone or held */
        }
      }
    }
  app.store.transaction((tx) => {
    for (const r of plan.records) tx.delete(r.collection, r.id);
  });
  let sessions = 0;
  for (const s of app.store.list<{ username?: string; actor?: string }>("identity.sessions"))
    if (plan.users.some((u) => s.doc.username === u || s.doc.actor === u)) {
      app.store.delete("identity.sessions", s.id);
      sessions++;
    }
  // Tokens already issued to demo accounts stay valid for up to 8 hours unless the actor is suspended, so suspend them as well.
  const ids = new Set(suspendedIds(app.store));
  for (const u of demoUsers) ids.add(u.actorId ?? u.username);
  app.store.put(C.config, "suspended-actors", { ids: [...ids] });
  for (const u of plan.users) app.store.delete(C.users, u);
  app.rt.audit({
    actor: "system",
    action: "demo.purged",
    entity: "installation",
    entityId: "demo",
    data: { users: plan.users.length, records: plan.records.length },
  });
  return { ...plan, executed: true, filesReleased: released, sessionsRemoved: sessions, backup };
}
