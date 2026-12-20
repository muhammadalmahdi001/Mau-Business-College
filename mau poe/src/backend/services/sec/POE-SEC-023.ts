import { defineService, ensure, forbidden, needRt, notFound } from "../../core/service";
import { openBytes, sealBytes } from "../../core/crypto";
import { C } from "../../runtime/collections";
interface Secret {
  name: string;
  sealed: string;
  version: number;
  createdAt: string;
  rotatedAt?: string;
  createdBy: string;
  lastReadAt?: string;
  reads: number;
  owner: string;
  hint: string;
}
type In =
  | { op: "put"; name: string; value: string; owner?: string }
  | { op: "list" }
  | { op: "use"; name: string; purpose: string }
  | { op: "rotate"; name: string; value: string }
  | { op: "delete"; name: string; reason: string };
/** Vault for integration credentials. Values are sealed with AES-256-GCM under a key derived for that secret name (never stored), list shows only masked hints, and `use` (service-to-service, system_admin only) returns the plaintext for a stated purpose and is audited. Humans cannot read a secret back. */
export default defineService<In, any>(
  {
    code: "POE-SEC-023",
    name: "Protect secrets and integration credentials",
    roles: ["system_admin", "institution_admin"],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const col = C.secrets;
    const key = (n: string) => rt.keys.derive(`vault:${n}`);
    const nameOk = (n: string) => /^[a-z][a-z0-9_.-]{2,60}$/.test(n);
    const mask = (v: string) =>
      v.length <= 8
        ? "*".repeat(v.length)
        : `${v.slice(0, 2)}${"*".repeat(Math.min(12, v.length - 4))}${v.slice(-2)}`;
    if (i.op === "list")
      return {
        secrets: rt.store.list<Secret>(col).map(({ doc: s }) => ({
          name: s.name,
          hint: s.hint,
          version: s.version,
          createdAt: s.createdAt,
          rotatedAt: s.rotatedAt,
          lastReadAt: s.lastReadAt,
          reads: s.reads,
          owner: s.owner,
        })),
      };
    ensure(nameOk(i.name), "secret names are 3-61 chars: lowercase letters, digits, . _ -");
    const cur = rt.store.get<Secret>(col, i.name);
    const now = ctx.now().toISOString();
    if (i.op === "put" || i.op === "rotate") {
      ensure(i.value.length >= 8 && i.value.length <= 4096, "value must be 8-4096 characters");
      if (i.op === "put") ensure(!cur, "already exists; use rotate");
      else if (!cur) throw notFound("secret not found");
      const sealed = Buffer.from(
        sealBytes(key(i.name), new TextEncoder().encode(i.value), new TextEncoder().encode(i.name)),
      ).toString("base64");
      rt.store.put(col, i.name, {
        name: i.name,
        sealed,
        version: (cur?.version ?? 0) + 1,
        createdAt: cur?.createdAt ?? now,
        rotatedAt: cur ? now : undefined,
        createdBy: cur?.createdBy ?? ctx.actor.id,
        reads: cur?.reads ?? 0,
        owner: i.op === "put" ? (i.owner ?? "subsystem") : cur!.owner,
        hint: mask(i.value),
      } satisfies Secret);
      rt.audit({
        actor: ctx.actor.id,
        action: i.op === "put" ? "secret.created" : "secret.rotated",
        entity: "secret",
        entityId: i.name,
      });
      return { stored: true, version: (cur?.version ?? 0) + 1, hint: mask(i.value) };
    }
    if (!cur) throw notFound("secret not found");
    if (i.op === "delete") {
      ensure(i.reason.trim().length >= 5, "give a reason");
      rt.store.delete(col, i.name);
      rt.audit({
        actor: ctx.actor.id,
        action: "secret.deleted",
        entity: "secret",
        entityId: i.name,
        data: { reason: i.reason },
      });
      return { deleted: true };
    }
    if (!ctx.actor.id.startsWith("system:"))
      throw forbidden("secrets are only read by the subsystem itself, never shown to people");
    ensure(i.purpose.trim().length >= 3, "state the purpose");
    const plain = new TextDecoder().decode(
      openBytes(
        key(i.name),
        new Uint8Array(Buffer.from(cur.sealed, "base64")),
        new TextEncoder().encode(i.name),
      ),
    );
    rt.store.put(col, i.name, { ...cur, lastReadAt: now, reads: cur.reads + 1 });
    rt.audit({
      actor: ctx.actor.id,
      action: "secret.used",
      entity: "secret",
      entityId: i.name,
      data: { purpose: i.purpose },
    });
    return { value: plain };
  },
);
