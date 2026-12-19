// A44 EXTN001 — plugin architecture: extensions declare a manifest (hooks, permissions, settings); first-party code registers handlers for those hooks; dispatch calls only installed extensions that hold the permission, isolates failures and time limits, and records them.
import { prisma } from "./prisma.js";
import {
  HOOKS,
  manifestProblems,
  manifestHash,
  compatibility,
  type Manifest,
} from "./a44-extn-rules.js";
import { fail, audit, j, mustBeAdmin, mustBeDev, asArray, asObj, type Actor } from "./a44-kit.js";
import { record } from "./extension-audit-history-service.js";

type Handler = (
  payload: unknown,
  ctx: { extension: string; config: Record<string, unknown> },
) => Promise<unknown> | unknown;
const handlers = new Map<string, Map<string, Handler>>();
export const hookPoints = () =>
  Object.entries(HOOKS).map(([hook, v]) => ({ hook, needs: v.needs }));
export function registerHandler(extensionKey: string, hook: string, fn: Handler) {
  if (!HOOKS[hook]) throw new Error(`Unknown hook ${hook}`);
  const m = handlers.get(hook) ?? new Map<string, Handler>();
  m.set(extensionKey, fn);
  handlers.set(hook, m);
}
export async function register(actor: Actor, manifest: Manifest) {
  mustBeAdmin(actor);
  const p = manifestProblems(manifest);
  if (p.length) fail(400, p[0]);
  if (await prisma.a44Extension.findUnique({ where: { key: manifest.key } }))
    fail(409, "An extension with this key is already registered. Upgrade it instead.");
  const row = await prisma.a44Extension.create({
    data: {
      key: manifest.key,
      name: manifest.name,
      version: manifest.version,
      manifest: j(manifest),
      permissions: j([]),
      config: j({}),
      reviewNotes: j([]),
      createdById: actor.id,
    },
  });
  await record(manifest.key, "register", actor.id, {
    version: manifest.version,
    hash: manifestHash(manifest),
    compatibility: compatibility(manifest),
  });
  await audit(actor.id, "extn.register", "A44Extension", row.id, { key: manifest.key });
  return { id: row.id, key: row.key, status: row.status, compatibility: compatibility(manifest) };
}
export async function list(actor: Actor, status?: string) {
  mustBeDev(actor);
  const rows = await prisma.a44Extension.findMany({
    where: status ? { status } : {},
    orderBy: { name: "asc" },
    take: 200,
  });
  return rows.map((r) => ({
    key: r.key,
    name: r.name,
    version: r.version,
    status: r.status,
    verdict: r.reviewVerdict,
    hooks: asArray<string>(asObj(r.manifest).hooks),
  }));
}
export async function get(actor: Actor, key: string) {
  mustBeDev(actor);
  const r = await prisma.a44Extension.findUnique({ where: { key } });
  return r ?? fail(404, "Extension not found.");
}
/** Calls every installed extension that holds the hook's permission. One failing extension never stops the others. */
export async function dispatch(hook: string, payload: unknown, timeoutMs = 2000) {
  const need = HOOKS[hook]?.needs;
  if (!need)
    return {
      hook,
      called: 0,
      results: [] as { extension: string; ok: boolean; value?: unknown; error?: string }[],
    };
  const installed = await prisma.a44Extension.findMany({
    where: { status: "installed" },
    take: 100,
  });
  const results: { extension: string; ok: boolean; value?: unknown; error?: string }[] = [];
  for (const e of installed) {
    const man = e.manifest as unknown as Manifest;
    if (!man.hooks?.includes(hook) || !asArray<string>(e.permissions).includes(need)) continue;
    const fn = handlers.get(hook)?.get(e.key);
    if (!fn) continue;
    try {
      const value = await Promise.race([
        Promise.resolve(fn(payload, { extension: e.key, config: asObj(e.config) })),
        new Promise((_, rej) => setTimeout(() => rej(new Error("timed out")), timeoutMs)),
      ]);
      results.push({ extension: e.key, ok: true, value });
    } catch (err) {
      results.push({ extension: e.key, ok: false, error: (err as Error).message });
      await record(e.key, "hook_error", null, { hook, error: (err as Error).message });
    }
  }
  return { hook, called: results.length, results };
}
export const clearHandlers = () => handlers.clear();
