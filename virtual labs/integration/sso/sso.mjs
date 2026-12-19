// Unified sign-in. VBL stays the credential authority at this stage (its password, lockout, MFA and session
// logic are used unchanged); the gateway adds NO second password store. After VBL accepts the credentials, the gateway
// issues a portal-shaped HS256 assertion and exchanges it at VTL's own /portal/sso/exchange route, so VTL validates
// signature, issuer, audience, expiry and role (default-deny) with ITS existing code. When the main portal becomes the
// identity provider, only the "who issues the assertion" step moves; both subsystems' verifiers stay as they are.
import { signJwt } from "../../shared/utilities/jwt.mjs";
import { sha256, newId } from "../../shared/utilities/sig.mjs";
import { vtlRoleFor, neutralRole, INTEGRATION_ADMIN } from "../authentication/roles.mjs";

export class HttpError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

import { Gate } from "../security/gate.mjs";
export class Sso {
  constructor({ cfg, store, audit, log, registry, fetchFn = fetch }) {
    this.cfg = cfg;
    this.s = store;
    this.audit = audit;
    this.log = log;
    this.reg = registry;
    this.f = fetchFn;
    this.meCache = new Map();
    this.purgeAt = 0;
    this.gate = new Gate(cfg.signin?.concurrency ?? 8, cfg.signin?.queueMax ?? 2000);
  }

  async call(service, path, { method = "GET", token, body, headers = {}, timeoutMs = 10000 } = {}) {
    const base = service === "vbl" ? this.cfg.vbl.url : this.cfg.vtl.url;
    try {
      const res = await this.f(base + path, {
        method,
        headers: {
          ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...headers,
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(timeoutMs),
      });
      const text = await res.text();
      let json = null;
      try {
        json = text ? JSON.parse(text) : null;
      } catch {
        /* non-JSON body */
      }
      if (this.reg) this.reg.mark(service, true, {});
      return { status: res.status, json, text };
    } catch (e) {
      if (this.reg) this.reg.mark(service, false, { error: e.cause?.code || e.name });
      throw new HttpError(503, `${service.toUpperCase()} is unavailable`, {
        service,
        code: "service_unavailable",
      });
    }
  }

  // ---- identity -----------------------------------------------------------------------------------------------
  identityByVbl(inst, vblUserId) {
    return this.s.get(
      "SELECT * FROM identities WHERE institution_code=? AND vbl_user_id=?",
      inst,
      vblUserId,
    );
  }
  identityById(id) {
    return this.s.get("SELECT * FROM identities WHERE unified_id=?", id);
  }
  ensureIdentity({ user_id, institution_code, role }, displayName = null) {
    const inst = institution_code || "PLATFORM";
    return this.s.tx(() => {
      let row = this.identityByVbl(inst, user_id);
      if (row) {
        if (row.role !== role)
          this.s.run(
            "UPDATE identities SET role=?, updated_at=? WHERE unified_id=?",
            role,
            new Date().toISOString(),
            row.unified_id,
          );
        return this.identityById(row.unified_id);
      }
      const uid = newId("mp"),
        t = new Date().toISOString();
      this.s.run(
        "INSERT INTO identities(unified_id,institution_code,role,vbl_user_id,vtl_user_id,display_name,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)",
        uid,
        inst,
        role,
        user_id,
        uid,
        displayName,
        t,
        t,
      );
      this.audit.record("gateway", "identity.created", uid, {
        institution: inst,
        vbl_user_id: user_id,
        role,
      });
      return this.identityById(uid);
    });
  }

  // ---- VBL principal (used by every authenticated integration route) -------------------------------------------
  async principal(token) {
    if (!token) throw new HttpError(401, "missing bearer token");
    const key = sha256(token),
      hit = this.meCache.get(key),
      now = Date.now();
    if (hit && hit.until > now) {
      // VBL answer is cached briefly; the identity row is ALWAYS re-read so suspension and edits apply immediately
      const ident = this.identityById(hit.p.unified_id);
      if (!ident || ident.account_status !== "active")
        throw new HttpError(403, `account is ${ident?.account_status || "unknown"}`);
      this.assertNotEnded(token);
      return { ...hit.p, identity: ident };
    }
    const r = await this.call("vbl", "/api/v1/auth/me", { token });
    if (r.status === 401 || r.status === 403) {
      this.meCache.delete(key);
      throw new HttpError(401, "invalid or expired token");
    }
    if (r.status !== 200 || !r.json) throw new HttpError(502, "unexpected answer from VBL");
    const m = r.json,
      ident = this.ensureIdentity(m);
    if (ident.account_status !== "active")
      throw new HttpError(403, `account is ${ident.account_status}`);
    this.assertNotEnded(token);
    const p = {
      unified_id: ident.unified_id,
      vbl_user_id: m.user_id,
      role: m.role,
      institution_code: m.institution_code || "PLATFORM",
      limited: !!m.limited,
      permissions: m.permissions,
      identity: ident,
    };
    this.meCache.set(key, { p, until: now + 15000 });
    this.s.run(
      "INSERT OR IGNORE INTO issued_tokens(token_hash,unified_id,lab,exp) VALUES (?,?,?,?)",
      key,
      ident.unified_id,
      "vbl",
      this.tokenExp(token),
    ); // INT-134: remembered so a suspension can end this session
    if (this.meCache.size > 5000)
      for (const [k, v] of this.meCache) if (v.until < now) this.meCache.delete(k);
    return p;
  }
  // INT-166: a token the gateway has ended is refused at once, on every replica sharing the database (read from the table, never from a per-process cache).
  // Checked AFTER the account state so a suspended account still answers 403 exactly as before.
  assertNotEnded(token) {
    if (this.isVtlRevoked(token))
      throw new HttpError(401, "session ended", { code: "session_ended" });
  }
  forget(token) {
    this.meCache.delete(sha256(token));
  }
  requireAdmin(p) {
    if (p.limited || !INTEGRATION_ADMIN.has(p.role))
      throw new HttpError(403, "administrator role required");
    return p;
  }

  // ---- login / session ----------------------------------------------------------------------------------------
  async mintVtl(ident, vblRole, displayName) {
    const vtlRole = vtlRoleFor(vblRole, ident.vtl_role_override);
    if (!vtlRole)
      return {
        access: false,
        reason: "role_not_mapped",
        detail: `VBL role "${vblRole}" has no VTL access (default-deny)`,
      };
    const iat = Math.floor(Date.now() / 1000),
      claims = {
        iss: this.cfg.sso.issuer,
        aud: this.cfg.sso.vtlAudience,
        sub: ident.vtl_user_id || ident.unified_id,
        name: displayName || ident.display_name || ident.unified_id,
        role: vtlRole,
        iat,
        nbf: iat - 5,
        exp: iat + this.cfg.sso.ttlSec,
        institution_code: ident.institution_code,
        sid: newId("sid"),
      };
    try {
      const r = await this.call("vtl", `${this.cfg.vtl.base}/api/v1/portal/sso/exchange`, {
        method: "POST",
        body: { jwt: signJwt(claims, this.cfg.secrets.vtlPortalJwt) },
      });
      if (r.status !== 200 || !r.json?.token)
        return {
          access: false,
          reason: "vtl_rejected",
          detail: r.json?.error || `VTL answered ${r.status}`,
        };
      this.s.run("DELETE FROM revoked_tokens WHERE token_hash=?", sha256(r.json.token)); // a token VTL re-issues identically (same user, same second) after a fresh, successful sign-in must not stay revoked from the earlier session
      this.s.run(
        "INSERT OR IGNORE INTO issued_tokens(token_hash,unified_id,lab,exp) VALUES (?,?,?,?)",
        sha256(r.json.token),
        ident.unified_id,
        "vtl",
        iat + this.cfg.sso.ttlSec,
      );
      return {
        access: true,
        token: r.json.token,
        role: vtlRole,
        user: r.json.user,
        expires_at: new Date((iat + this.cfg.sso.ttlSec) * 1000).toISOString(),
      };
    } catch (e) {
      if (e.status === 503)
        return {
          access: false,
          reason: "vtl_unavailable",
          detail: "VTL is currently unavailable; VBL access is unaffected",
        };
      throw e;
    }
  }

  async session(vblToken, limited, ip) {
    const p = await this.principal(vblToken);
    const name = await this.displayName(vblToken, p);
    if (name && !p.identity.display_name)
      this.s.run("UPDATE identities SET display_name=? WHERE unified_id=?", name, p.unified_id);
    const vtl = limited
      ? {
          access: false,
          reason: "mfa_enrolment_required",
          detail: "complete MFA enrolment, then sign in again",
        }
      : await this.mintVtl(p.identity, p.role, name);
    this.audit.record(p.unified_id, "session.issued", p.unified_id, {
      vtl_access: vtl.access,
      vtl_reason: vtl.reason || null,
      ip,
    });
    return {
      unified: {
        unified_id: p.unified_id,
        role: p.role,
        neutral_role: neutralRole(p.role),
        institution_code: p.institution_code,
        account_status: p.identity.account_status,
      },
      vbl: { token: vblToken, limited: !!limited },
      vtl,
    };
  }
  async displayName(token, p) {
    if (p.identity.display_name) return p.identity.display_name;
    if (!p.permissions?.includes?.("user.manage")) return null;
    try {
      const r = await this.call("vbl", "/api/v1/users?limit=500", { token });
      return (r.json?.items || []).find((u) => u.id === p.vbl_user_id)?.name || null;
    } catch {
      return null;
    }
  }

  async login({ email, password, code }, ip) {
    const r = await this.gate.run(() =>
      this.call("vbl", "/api/v1/auth/login", {
        method: "POST",
        body: code ? { email, password, code } : { email, password },
        headers: ip ? { "X-Forwarded-For": ip } : {},
      }),
    ); // INT-209: queued, not stampeded
    if (r.status !== 200 || !r.json?.token) {
      this.audit.record("anonymous", "login.denied", null, {
        status: r.status,
        ip,
        email_hash: sha256(String(email).toLowerCase()).slice(0, 16),
      });
      throw new HttpError(
        r.status === 200 ? 502 : r.status,
        r.json?.detail || r.json?.error || "sign-in failed",
        { retryAfter: undefined },
      );
    }
    try {
      return await this.session(r.json.token, r.json.limited, ip);
    } catch (e) {
      await this.call("vbl", "/api/v1/auth/logout", { method: "POST", token: r.json.token }).catch(
        () => {},
      );
      throw e;
    }
  }

  async refresh(vblToken, ip) {
    const r = await this.call("vbl", "/api/v1/auth/refresh", { method: "POST", token: vblToken });
    if (r.status !== 200 || !r.json?.token)
      throw new HttpError(r.status === 200 ? 502 : r.status, "refresh refused");
    this.forget(vblToken);
    return this.session(r.json.token, false, ip);
  }

  tokenExp(tok) {
    try {
      const parts = String(tok).split(".");
      const j = JSON.parse(Buffer.from(parts[0], "base64url"));
      return Number.isFinite(j.exp) ? j.exp : Math.floor(Date.now() / 1000) + this.cfg.sso.ttlSec;
    } catch {
      return Math.floor(Date.now() / 1000) + this.cfg.sso.ttlSec;
    }
  }
  async logout(vblToken, vtlToken) {
    let actor = "anonymous";
    try {
      actor = (await this.principal(vblToken)).unified_id;
    } catch {
      /* already invalid */
    }
    const out = { vbl: "not_signed_in", vtl: vtlToken ? "revoked" : "no_token" };
    if (vblToken) {
      try {
        const r = await this.call("vbl", "/api/v1/auth/logout", {
          method: "POST",
          token: vblToken,
        });
        out.vbl = r.status === 200 ? "revoked" : `refused_${r.status}`;
      } catch {
        out.vbl = "unavailable";
      }
      this.forget(vblToken);
    }
    if (vtlToken)
      this.s.run(
        "INSERT OR IGNORE INTO revoked_tokens(token_hash,revoked_at,exp) VALUES (?,?,?)",
        sha256(vtlToken),
        new Date().toISOString(),
        this.vtlExp(vtlToken),
      );
    this.audit.record(actor, "logout", actor, out);
    this.purge();
    return out;
  }
  vtlExp(tok) {
    try {
      return this.tokenExp(tok);
    } catch {
      return Math.floor(Date.now() / 1000) + 86400;
    }
  }
  // INT-134: end every session the gateway has issued or seen for one identity (both labs). Returns how many tokens were revoked.
  revokeAllFor(unifiedId) {
    const t = new Date().toISOString(),
      rows = this.s.all("SELECT token_hash, exp FROM issued_tokens WHERE unified_id=?", unifiedId);
    for (const r of rows)
      this.s.run(
        "INSERT OR IGNORE INTO revoked_tokens(token_hash,revoked_at,exp) VALUES (?,?,?)",
        r.token_hash,
        t,
        r.exp,
      );
    this.s.run("DELETE FROM issued_tokens WHERE unified_id=?", unifiedId);
    for (const [k, v] of this.meCache) if (v.p.unified_id === unifiedId) this.meCache.delete(k);
    return rows.length;
  }
  // exact expiry (epoch seconds) or null when the token is not in the readable body.sig form; used for expiry warnings, never for trust
  tokenExpExact(tok) {
    try {
      const j = JSON.parse(Buffer.from(String(tok).split(".")[0], "base64url"));
      return Number.isFinite(j.exp) ? j.exp : null;
    } catch {
      return null;
    }
  }
  isVtlRevoked(tok) {
    return (
      !!tok && !!this.s.get("SELECT 1 AS x FROM revoked_tokens WHERE token_hash=?", sha256(tok))
    );
  }
  purge() {
    const now = Date.now();
    if (now < this.purgeAt) return;
    this.purgeAt = now + 60000;
    this.s.run("DELETE FROM revoked_tokens WHERE exp < ?", Math.floor(now / 1000) - 60);
    this.s.run("DELETE FROM issued_tokens WHERE exp < ?", Math.floor(now / 1000) - 60);
  }

  // ---- administrative provisioning (INT-011/012) ---------------------------------------------------------------
  async upsertIdentity(vblToken, b, ip) {
    const p = this.requireAdmin(await this.principal(vblToken));
    const r = await this.call("vbl", "/api/v1/users?limit=500", { token: vblToken });
    if (r.status !== 200)
      throw new HttpError(r.status === 403 ? 403 : 502, "could not read users from VBL");
    const u = (r.json.items || []).find((x) => x.id === b.vbl_user_id);
    if (!u) throw new HttpError(404, "no such user in your institution"); // VBL's own tenant isolation decides what is visible
    const inst = p.institution_code,
      ident = this.ensureIdentity(
        { user_id: u.id, institution_code: inst === "PLATFORM" ? null : inst, role: u.role },
        b.display_name || u.name,
      );
    if (b.vtl_role_override && p.role !== "platform_admin")
      throw new HttpError(403, "only a platform administrator may set a VTL role override");
    const t = new Date().toISOString();
    try {
      this.s.run(
        "UPDATE identities SET portal_user_id=COALESCE(?,portal_user_id), registration_number=COALESCE(?,registration_number), cohort_id=COALESCE(?,cohort_id), programme_id=COALESCE(?,programme_id), account_status=COALESCE(?,account_status), vtl_role_override=COALESCE(?,vtl_role_override), display_name=COALESCE(?,display_name), role=?, updated_at=? WHERE unified_id=?",
        b.portal_user_id ?? null,
        b.registration_number ?? null,
        b.cohort_id ?? null,
        b.programme_id ?? null,
        b.account_status ?? null,
        b.vtl_role_override ?? null,
        u.name ?? null,
        u.role,
        t,
        ident.unified_id,
      );
    } catch (e) {
      throw new HttpError(409, `identity conflict: ${e.message}`);
    }
    this.audit.record(p.unified_id, "identity.updated", ident.unified_id, {
      fields: Object.keys(b).filter((k) => k !== "vbl_user_id"),
      ip,
    });
    return this.identityById(ident.unified_id);
  }
}
