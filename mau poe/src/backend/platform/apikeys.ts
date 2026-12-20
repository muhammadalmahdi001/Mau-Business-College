import { createHmac, randomBytes } from "node:crypto";
import { PoeError } from "../core/service";
import { ctEqual } from "../core/crypto";
import { ipMatches } from "../runtime/http-utils";
import type { Actor, Role } from "../core/types";
import { ALL_ROLES } from "../core/types";
import type { Runtime } from "../runtime/types";

export const APIKEYS_COL = "platform.apikeys";
/** Roles a machine key can never hold: a key must not be able to administer the system or change who can do what. */
export const FORBIDDEN_KEY_ROLES: Role[] = ["system_admin", "institution_admin"];
const LAST_USED_WRITE_EVERY_MS = 60_000;
const MAX_ACTIVE_KEYS = 50;

export interface ApiKeyDoc {
  id: string;
  name: string;
  prefix: string;
  hash: string;
  roles: Role[];
  actorId: string;
  createdBy: string;
  createdAt: string;
  expiresAt?: string;
  revokedAt?: string;
  revokedBy?: string;
  lastUsedAt?: string;
  lastUsedIp?: string;
  useCount: number;
  ipAllowlist?: string[];
  rotatedFrom?: string;
  note?: string;
}
export type ApiKeyView = Omit<ApiKeyDoc, "hash"> & { status: "active" | "expired" | "revoked" };

/**
 * Keys for machines (the main portal's server, a reporting job). A key looks like `poe_<id>_<secret>`. Only a keyed hash of the
 * secret is stored, so a copy of the database cannot be used to call the API, and the full key is shown once at creation.
 * A key acts as a service account (`svc:<name>`) with exactly the roles it was given, can expire, can be limited to the caller's
 * network, and is revocable at once. Two things are never allowed to a key: the administrator roles, and approving or deciding
 * anything that needs a person (settings approval, accommodation decisions), which check for `svc:` actors.
 */
export class ApiKeyService {
  constructor(private rt: Runtime) {}
  private now() {
    return this.rt.clock();
  }
  private hashOf(secret: string): string {
    return createHmac("sha256", Buffer.from(this.rt.keys.derive("api-key-hash")))
      .update(secret)
      .digest("hex");
  }
  private view(k: ApiKeyDoc): ApiKeyView {
    const { hash: _h, ...rest } = k;
    const exp = k.expiresAt && Date.parse(k.expiresAt) <= this.now().getTime();
    return { ...rest, status: k.revokedAt ? "revoked" : exp ? "expired" : "active" };
  }

  list(): ApiKeyView[] {
    return this.rt.store
      .list<ApiKeyDoc>(APIKEYS_COL)
      .map((x) => this.view(x.doc))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  create(
    by: Actor,
    input: {
      name: string;
      roles: string[];
      expiresInDays?: number;
      ipAllowlist?: string[];
      note?: string;
      rotatedFrom?: string;
    },
  ): { key: string; info: ApiKeyView } {
    const name = String(input.name ?? "").trim();
    if (!/^[A-Za-z0-9][A-Za-z0-9 ._-]{2,59}$/.test(name))
      throw new PoeError(
        "VALIDATION",
        "name must be 3-60 letters, digits, spaces, dots, dashes or underscores",
        422,
      );
    const roles = [...new Set((input.roles ?? []).map(String))];
    if (!roles.length)
      throw new PoeError("VALIDATION", "choose at least one role for this key", 422);
    for (const r of roles) {
      if (!(ALL_ROLES as string[]).includes(r))
        throw new PoeError("VALIDATION", `'${r}' is not a role`, 422);
      if ((FORBIDDEN_KEY_ROLES as string[]).includes(r))
        throw new PoeError("VALIDATION", `a key cannot hold the ${r} role`, 422);
    }
    const days = input.expiresInDays;
    if (days !== undefined && (!Number.isInteger(days) || days < 1 || days > 730))
      throw new PoeError("VALIDATION", "expiry must be 1 to 730 days", 422);
    const ips = (input.ipAllowlist ?? []).map((s) => String(s).trim()).filter(Boolean);
    for (const ip of ips)
      if (!/^[0-9a-fA-F:.]+(\/\d{1,2})?$/.test(ip))
        throw new PoeError("VALIDATION", `'${ip}' is not an IP address or CIDR range`, 422);
    if (
      this.rt.store.list<ApiKeyDoc>(
        APIKEYS_COL,
        (k) => !k.revokedAt && !(k.expiresAt && Date.parse(k.expiresAt) <= this.now().getTime()),
      ).length >= MAX_ACTIVE_KEYS
    )
      throw new PoeError(
        "LIMIT",
        `at most ${MAX_ACTIVE_KEYS} active keys; revoke one you no longer use`,
        409,
      );
    const id = `k${String(this.rt.store.nextSeq("platform.apikey")).padStart(6, "0")}`;
    const secret = randomBytes(32).toString("base64url");
    const at = this.now().toISOString();
    const doc: ApiKeyDoc = {
      id,
      name,
      prefix: secret.slice(0, 6),
      hash: this.hashOf(secret),
      roles: roles as Role[],
      actorId: `svc:${name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")}`,
      createdBy: by.id,
      createdAt: at,
      expiresAt: days
        ? new Date(this.now().getTime() + days * 86_400_000).toISOString()
        : undefined,
      useCount: 0,
      ipAllowlist: ips.length ? ips : undefined,
      rotatedFrom: input.rotatedFrom,
      note: input.note?.slice(0, 300),
    };
    this.rt.store.put(APIKEYS_COL, id, doc);
    this.rt.audit({
      actor: by.id,
      action: "apikey.created",
      entity: "apikey",
      entityId: id,
      data: { name, roles, expires: doc.expiresAt ?? null, ips: ips.length },
    });
    return { key: `poe_${id}_${secret}`, info: this.view(doc) };
  }

  revoke(by: Actor, id: string): ApiKeyView {
    const k = this.rt.store.get<ApiKeyDoc>(APIKEYS_COL, id);
    if (!k) throw new PoeError("NOT_FOUND", "that key does not exist", 404);
    if (k.revokedAt) return this.view(k);
    const next = { ...k, revokedAt: this.now().toISOString(), revokedBy: by.id };
    this.rt.store.put(APIKEYS_COL, id, next);
    this.rt.audit({ actor: by.id, action: "apikey.revoked", entity: "apikey", entityId: id });
    return this.view(next);
  }

  /** Issues a replacement with the same roles and limits and lets the old key work for `graceHours` more, so the caller can switch without an outage. */
  rotate(
    by: Actor,
    id: string,
    graceHours = 24,
  ): { key: string; info: ApiKeyView; old: ApiKeyView } {
    const k = this.rt.store.get<ApiKeyDoc>(APIKEYS_COL, id);
    if (!k) throw new PoeError("NOT_FOUND", "that key does not exist", 404);
    if (k.revokedAt) throw new PoeError("CONFLICT", "a revoked key cannot be rotated", 409);
    if (!Number.isFinite(graceHours) || graceHours < 0 || graceHours > 168)
      throw new PoeError("VALIDATION", "grace period must be 0 to 168 hours", 422);
    const created = this.create(by, {
      name: `${k.name.replace(/ rotated$/, "").slice(0, 50)} rotated`,
      roles: k.roles,
      ipAllowlist: k.ipAllowlist,
      note: k.note,
      rotatedFrom: k.id,
      expiresInDays: k.expiresAt
        ? Math.max(1, Math.ceil((Date.parse(k.expiresAt) - Date.parse(k.createdAt)) / 86_400_000))
        : undefined,
    });
    const until = new Date(this.now().getTime() + graceHours * 3_600_000).toISOString();
    const old = { ...k, expiresAt: k.expiresAt && k.expiresAt < until ? k.expiresAt : until };
    this.rt.store.put(APIKEYS_COL, id, old);
    this.rt.audit({
      actor: by.id,
      action: "apikey.rotated",
      entity: "apikey",
      entityId: id,
      data: { replacement: created.info.id, graceHours },
    });
    return { ...created, old: this.view(old) };
  }

  /** Checks a bearer token. Returns the service account to act as, or null. Never throws, and takes the same time for a wrong id as for a wrong secret. */
  authenticate(token: string, ip: string): Actor | null {
    const m = /^poe_(k\d{6,})_([A-Za-z0-9_-]{40,50})$/.exec(token);
    if (!m) return null;
    const k = this.rt.store.get<ApiKeyDoc>(APIKEYS_COL, m[1]);
    const expected = k?.hash ?? "0".repeat(64);
    const ok = ctEqual(this.hashOf(m[2]), expected);
    if (!k || !ok) return null;
    const nowMs = this.now().getTime();
    if (k.revokedAt || (k.expiresAt && Date.parse(k.expiresAt) <= nowMs)) return null;
    if (k.ipAllowlist?.length && !ipMatches(ip, k.ipAllowlist)) {
      this.rt.audit({
        actor: k.actorId,
        action: "apikey.refused_ip",
        entity: "apikey",
        entityId: k.id,
        data: { ip },
      });
      return null;
    }
    // Writing on every request would turn each API call into a journal append; usage is recorded at most once a minute per key.
    if (!k.lastUsedAt || nowMs - Date.parse(k.lastUsedAt) >= LAST_USED_WRITE_EVERY_MS)
      this.rt.store.put(APIKEYS_COL, k.id, {
        ...k,
        lastUsedAt: this.now().toISOString(),
        lastUsedIp: ip,
        useCount: k.useCount + 1,
      });
    return { id: k.actorId, roles: k.roles };
  }
}

/** True for actors that are machine keys. Decisions that need a person's judgement refuse them. */
export const isServiceActor = (a: Pick<Actor, "id">): boolean => a.id.startsWith("svc:");
