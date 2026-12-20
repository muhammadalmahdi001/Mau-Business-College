import { createHash } from "node:crypto";
import {
  base32Decode,
  base32Encode,
  ctEqual,
  hashPassword,
  hotp,
  randomKey,
  recoveryCodes,
  verifyPassword,
} from "../../core/crypto";
import { defineService, ensure, needRt, notFound } from "../../core/service";
import type { Role } from "../../core/types";
import { C } from "../../runtime/collections";
import sec001 from "./POE-SEC-001";

export interface UserDoc {
  username: string;
  /** Id used as the actor id (and so as learnerId / assessorId in records). Defaults to the lower-cased username. */ actorId?: string;
  roles: Role[];
  passwordHash: string;
  mfa: null | { secretB32: string; enabled: boolean; lastCounter: number; recovery: string[] };
  failed?: { count: number; lockedUntil?: string };
  createdAt: string;
}
type In =
  | { op: "enroll"; username: string }
  | { op: "confirm"; username: string; code: string }
  | { op: "verify"; username: string; code: string }
  | { op: "login"; username: string; password: string; otp?: string; secret: string }
  | { op: "stepup"; lastMfaAt?: string; action: string; maxAgeMin?: number };
const SENSITIVE = /^(decision\.finalise|export\.|config\.|role\.|disposal\.|legal_hold\.)/;
const rh = (c: string) =>
  createHash("sha256").update(c.replace(/-/g, "").toUpperCase()).digest("hex");
const DUMMY = hashPassword("not-a-real-user-password");
const MAX_FAILS = 5;
const LOCK_MIN = 15;

/**
 * Multi-factor authentication through TOTP (RFC 6238, 30 s, 6 digits, +/-1 step tolerance) with single-use recovery codes, a
 * per-account lock after 5 wrong attempts, replay protection (a code that was already used is refused) and a step-up policy for
 * sensitive actions. `login` is the standalone sign-in: password (scrypt) then second factor, then a signed token via POE-SEC-001.
 * When the portal's identity provider already enforces MFA (its tokens carry the proof), only `stepup` is needed here.
 */
export default defineService<In, any>(
  {
    code: "POE-SEC-022",
    name: "Support multifactor authentication through existing infrastructure",
    roles: "any",
  },
  (i, ctx) => {
    if (i.op === "stepup") {
      if (!SENSITIVE.test(i.action)) return { required: false, reason: "action is not sensitive" };
      const age = i.lastMfaAt ? (ctx.now().getTime() - Date.parse(i.lastMfaAt)) / 60000 : Infinity;
      const max = i.maxAgeMin ?? 15;
      return {
        required: age > max,
        reason:
          age > max
            ? `sensitive action needs a second factor within the last ${max} minutes`
            : "recent second factor on record",
      };
    }
    const rt = needRt(ctx);
    const key = i.username.toLowerCase();
    const u = rt.store.get<UserDoc>(C.users, key);
    const now = ctx.now();
    const nowMs = now.getTime();
    const checkCode = (user: UserDoc, code: string): boolean => {
      const m = user.mfa;
      if (!m) return false;
      const secret = base32Decode(m.secretB32);
      const step = Math.floor(nowMs / 30000);
      if (/^\d{6}$/.test(code)) {
        for (const d of [0, -1, 1]) {
          const c = step + d;
          if (ctEqual(hotp(secret, c), code) && c > m.lastCounter) {
            m.lastCounter = c;
            return true;
          }
        }
        return false;
      }
      const h = rh(code);
      const idx = m.recovery.indexOf(h);
      if (idx >= 0) {
        m.recovery.splice(idx, 1);
        return true;
      }
      return false;
    };
    if (i.op === "enroll") {
      if (!u) throw notFound("user not found");
      const secret = randomKey().slice(0, 20);
      const codes = recoveryCodes(8);
      rt.store.put(C.users, key, {
        ...u,
        mfa: {
          secretB32: base32Encode(secret),
          enabled: false,
          lastCounter: 0,
          recovery: codes.map(rh),
        },
      });
      return {
        secretB32: base32Encode(secret),
        otpauthUri: `otpauth://totp/PoE:${encodeURIComponent(key)}?secret=${base32Encode(secret)}&issuer=PoE&algorithm=SHA1&digits=6&period=30`,
        recoveryCodes: codes,
        note: "Shown once. Confirm with a code from the authenticator app to activate.",
      };
    }
    if (i.op === "confirm") {
      if (!u?.mfa) throw notFound("no enrolment in progress");
      if (!checkCode(u, i.code)) return { enabled: false, message: "code did not match" };
      u.mfa.enabled = true;
      rt.store.put(C.users, key, u);
      rt.audit({ actor: key, action: "mfa.enabled", entity: "user", entityId: key });
      return { enabled: true };
    }
    if (i.op === "verify") {
      if (!u?.mfa?.enabled) return { ok: false, message: "MFA is not enabled" };
      const ok = checkCode(u, i.code);
      if (ok) rt.store.put(C.users, key, u);
      return { ok };
    }
    // login
    ensure(i.secret.length >= 32, "signing secret missing");
    const locked = u?.failed?.lockedUntil && Date.parse(u.failed.lockedUntil) > nowMs;
    const pw = verifyPassword(i.password, u?.passwordHash ?? DUMMY); // always runs a hash so unknown users cost the same time
    const fail = (message: string, mfaRequired = false) => {
      if (u) {
        const f = u.failed ?? { count: 0 };
        f.count++;
        if (f.count >= MAX_FAILS) {
          f.lockedUntil = new Date(nowMs + LOCK_MIN * 60000).toISOString();
          f.count = 0;
          rt.audit({ actor: key, action: "login.locked", entity: "user", entityId: key });
        }
        u.failed = f;
        rt.store.put(C.users, key, u);
      }
      return { ok: false, message, mfaRequired };
    };
    if (locked)
      return {
        ok: false,
        message: `account is locked until ${u!.failed!.lockedUntil}; try later or ask an administrator`,
        mfaRequired: false,
      };
    if (!u || !pw.ok) return fail("username or password is wrong");
    if ((u as UserDoc & { suspended?: boolean }).suspended) {
      rt.audit({ actor: key, action: "login.refused_suspended", entity: "user", entityId: key });
      return {
        ok: false,
        message: "this account is suspended; ask an administrator",
        mfaRequired: false,
      };
    }
    if (u.mfa?.enabled) {
      if (!i.otp) return { ok: false, message: "second factor required", mfaRequired: true };
      if (!checkCode(u, i.otp)) return fail("second factor code is wrong", true);
    }
    u.failed = undefined;
    (u as UserDoc & { invited?: boolean }).invited = undefined;
    if (pw.needsRehash) u.passwordHash = hashPassword(i.password);
    rt.store.put(C.users, key, u);
    const t = sec001.execute(
      {
        op: "issue",
        actorId: u.actorId ?? key,
        roles: u.roles,
        secret: i.secret,
        issuer: "poe-standalone",
        audience: "poe",
        ttlSec: 8 * 3600,
      },
      ctx,
    ) as { token: string; expiresAt: string };
    rt.audit({
      actor: key,
      action: "login.ok",
      entity: "user",
      entityId: key,
      data: { mfa: !!u.mfa?.enabled },
    });
    return {
      ok: true,
      token: t.token,
      expiresAt: t.expiresAt,
      actor: { id: u.actorId ?? key, roles: u.roles },
    };
  },
);
