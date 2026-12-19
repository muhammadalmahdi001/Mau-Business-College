// PRD-FLW-01 / FLW-02 / FLW-07 / FLW-09 / FLW-10  (INT-130..INT-133)
// Publishes what VBL has actually decided into the integration event bus, using ONLY VBL's own authenticated read API with a
// service account. No VBL file is touched and no VBL database is opened.
//   * assessment.result   one per decided attempt, kind "competency_decision", official=false (only the portal issues official grades)
//   * evidence.reference  pointer + version + the full 64-hex hash VBL already keeps per evidence version. The evidence CONTENT that
//                         VBL's API returns alongside is discarded here: it is never copied, logged or stored.
//   * competency.reference  VBL competency codes (provisional lab codes until the portal supplies official ones, see /competencies/lookup)
// Everything is idempotent: event ids are derived from VBL ids and timestamps are VBL's own, so a re-run, a backfill or two overlapping
// runs produce byte-identical events and the bus reports duplicates instead of storing them twice.
import { HttpError } from "../sso/sso.mjs";
import { sha256 } from "../../shared/utilities/sig.mjs";

const HEX64 = /^[a-f0-9]{64}$/;
const OUTCOME = { COMPETENT: "competent", NOT_YET_COMPETENT: "not_yet_competent" };
const DECISION = { COMPETENT: "accepted", NOT_YET_COMPETENT: "resubmit" };
const safeCode = (s) =>
  String(s || "")
    .replace(/[^A-Za-z0-9_.:-]/g, "_")
    .slice(0, 64) || undefined;

export class VblPublisher {
  constructor({ cfg, store, bus, audit, log, sso, metrics }) {
    this.cfg = cfg;
    this.s = store;
    this.bus = bus;
    this.audit = audit;
    this.log = log;
    this.sso = sso;
    this.metrics = metrics;
    this.tokens = new Map();
    this.timer = null;
    this.busy = false;
    this.failures = 0;
    this.stats = {
      runs: 0,
      last_run_at: null,
      last_ok_at: null,
      published_results: 0,
      published_evidence: 0,
      published_competencies: 0,
      duplicates: 0,
      skipped: 0,
      errors: 0,
    };
  }
  get accounts() {
    return this.cfg.publisher.vbl.accounts;
  }
  get enabled() {
    return this.cfg.publisher.vbl.enabled && this.accounts.length > 0;
  }

  // ---- VBL access (service account; token cached until a minute before expiry; one re-login on 401) -----------------------------------
  async token(acct, force = false) {
    const hit = this.tokens.get(acct.email),
      now = Math.floor(Date.now() / 1000);
    if (!force && hit && hit.exp - 60 > now) return hit.token;
    const r = await this.sso.call("vbl", "/api/v1/auth/login", {
      method: "POST",
      body: { email: acct.email, password: acct.password },
    });
    if (r.status !== 200 || !r.json?.token || r.json.limited)
      throw new HttpError(
        502,
        `service account sign-in failed (VBL answered ${r.status}${r.json?.limited ? ", MFA enrolment pending" : ""})`,
      );
    this.tokens.set(acct.email, { token: r.json.token, exp: this.sso.tokenExp(r.json.token) });
    return r.json.token;
  }
  async vbl(acct, path) {
    let r = await this.sso.call("vbl", path, { token: await this.token(acct) });
    if (r.status === 401)
      r = await this.sso.call("vbl", path, { token: await this.token(acct, true) });
    if (r.status !== 200)
      throw new HttpError(
        r.status === 403 ? 403 : 502,
        `VBL ${path.split("?")[0]} answered ${r.status}`,
      );
    return r.json;
  }

  // ---- one pass over one service account's institution ------------------------------------------------------------------------------------
  async publishAccount(acct) {
    const rep = {
      account: sha256(acct.email.toLowerCase()).slice(0, 12),
      institution_code: null,
      decided_seen: 0,
      results: 0,
      evidence: 0,
      competencies: 0,
      duplicates: 0,
      skipped: [],
    };
    const me = await this.vbl(acct, "/api/v1/auth/me");
    rep.institution_code = me.institution_code || "PLATFORM";
    const inst = rep.institution_code;
    const users = new Map(
      ((await this.vbl(acct, "/api/v1/users?limit=500")).items || []).map((u) => [u.id, u]),
    );
    const comps = new Map(
      ((await this.vbl(acct, "/api/v1/competencies")).items || []).map((c) => [c.id, c]),
    );
    for (const c of comps.values()) {
      // FLW-07: competency references
      const code = safeCode(c.code);
      if (!code) continue;
      const title = String(c.title || "").slice(0, 300);
      try {
        const r = this.bus.publish(
          {
            event_id: `vbl-cmp-${inst}-${code}-${sha256(title).slice(0, 8)}`,
            type: "competency.reference",
            version: "v1",
            source: "vbl",
            occurred_at: c.created_at || new Date().toISOString(),
            institution_code: inst,
            data: { competency_ref: { code, title }, source_system: "vbl", source_code: code },
          },
          "publisher:vbl",
        );
        if (r.duplicate) rep.duplicates++;
        else rep.competencies++;
      } catch (e) {
        rep.skipped.push({ id: code, reason: `competency: ${e.message}` });
      }
    }
    const decided = ((await this.vbl(acct, "/api/v1/assessments/decided?limit=200")).items || [])
      .slice()
      .reverse(); // oldest first so evidence versions register in order
    rep.decided_seen = decided.length;
    rep.truncated = decided.length >= 200;
    const known = (id) => !!this.s.get("SELECT 1 AS x FROM events WHERE event_id=?", id);
    const ensure = (userId, fallbackRole, name) => {
      const u = users.get(userId);
      return this.sso.ensureIdentity(
        {
          user_id: userId,
          institution_code: inst === "PLATFORM" ? null : inst,
          role: u?.role || fallbackRole,
        },
        name || u?.name || null,
      );
    };
    for (const d of decided) {
      const evId = `vbl-dec-${d.id}`;
      if (known(evId)) {
        rep.duplicates++;
        continue;
      }
      try {
        const outcome = OUTCOME[d.outcome];
        if (!outcome) throw new HttpError(422, `unknown VBL outcome "${d.outcome}"`);
        const hist = (
          (await this.vbl(acct, `/api/v1/evidence/${encodeURIComponent(d.evidence_id)}/history`))
            .items || []
        ).find((h) => h.attempt_id === d.id);
        if (!hist?.assessor_id) throw new HttpError(422, "decision has no recorded assessor");
        const student = ensure(d.student_id, "student", d.student_name),
          assessor = ensure(hist.assessor_id, "assessor");
        const ev = await this.vbl(acct, `/api/v1/evidence/${encodeURIComponent(d.evidence_id)}`); // content is in this payload: only version/hash/created_at are read below
        const versions = (ev.versions || [])
          .filter((v) => v.version <= (hist.evidence_version || ev.current_version))
          .sort((a, b) => a.version - b.version);
        if (!versions.length) throw new HttpError(422, "evidence has no versions");
        const compCode = safeCode(comps.get(d.competency_id)?.code);
        const refs = [];
        for (const v of versions) {
          if (!HEX64.test(String(v.hash)))
            throw new HttpError(422, `evidence v${v.version} has no full SHA-256 hash`);
          const eid = `vbl-evd-${d.evidence_id}-v${v.version}`,
            isDecided = v.version === (hist.evidence_version || ev.current_version);
          refs.push(`${d.evidence_id}:v${v.version}`);
          if (known(eid)) continue;
          const data = {
            unified_id: student.unified_id,
            source_evidence_id: d.evidence_id,
            version: v.version,
            sha256: v.hash,
            submitted_at: v.created_at,
            ...(compCode ? { competency_ref: compCode } : {}),
            ...(isDecided
              ? { decision: DECISION[d.outcome], assessor_unified_id: assessor.unified_id }
              : {}),
          };
          this.bus.publish(
            {
              event_id: eid,
              type: "evidence.reference",
              version: "v1",
              source: "vbl",
              occurred_at: v.created_at,
              institution_code: inst,
              data,
            },
            "publisher:vbl",
          );
          rep.evidence++;
        }
        this.bus.publish(
          {
            event_id: evId,
            type: "assessment.result",
            version: "v1",
            source: "vbl",
            occurred_at: d.decided_at,
            institution_code: inst,
            data: {
              unified_id: student.unified_id,
              source_assessment_id: d.id,
              result_kind: "competency_decision",
              outcome,
              assessor_unified_id: assessor.unified_id,
              decided_at: d.decided_at,
              official: false,
              ...(compCode ? { competency_ref: compCode } : {}),
              evidence_refs: refs,
            },
          },
          "publisher:vbl",
        );
        rep.results++;
      } catch (e) {
        rep.skipped.push({ id: d.id, reason: e.message });
      }
    }
    return rep;
  }

  async pollOnce() {
    if (this.busy) return { ok: false, reason: "already_running" };
    this.busy = true;
    this.stats.runs++;
    this.stats.last_run_at = new Date().toISOString();
    const out = { ok: true, accounts: [], errors: [] };
    try {
      for (const acct of this.accounts) {
        try {
          out.accounts.push(await this.publishAccount(acct));
        } catch (e) {
          out.ok = false;
          out.errors.push({
            account: sha256(acct.email.toLowerCase()).slice(0, 12),
            error: e.message,
          });
        }
      }
    } finally {
      this.busy = false;
    }
    for (const a of out.accounts) {
      this.stats.published_results += a.results;
      this.stats.published_evidence += a.evidence;
      this.stats.published_competencies += a.competencies;
      this.stats.duplicates += a.duplicates;
      this.stats.skipped += a.skipped.length;
    }
    this.stats.errors += out.errors.length;
    if (out.ok) {
      this.failures = 0;
      this.stats.last_ok_at = new Date().toISOString();
    } else this.failures++;
    this.metrics?.inc("mau_publisher_runs_total", {
      publisher: "vbl",
      outcome: out.ok ? "ok" : "error",
    });
    this.audit.record("publisher:vbl", "publisher.run", null, {
      ok: out.ok,
      results: out.accounts.reduce((n, a) => n + a.results, 0),
      evidence: out.accounts.reduce((n, a) => n + a.evidence, 0),
      errors: out.errors.length,
    });
    return out;
  }

  // FLW-10: one-time import of history. VBL's API only exposes the 200 most recent decisions per call, so history older than that cannot
  // be reached through the API; the report says so (`truncated`) rather than pretending completeness. Safe to run any number of times.
  async backfill() {
    const r = await this.pollOnce();
    return {
      ...r,
      note: r.accounts?.some((a) => a.truncated)
        ? "VBL returned its maximum of 200 recent decisions; older ones are not reachable through the read API"
        : "complete for what VBL exposes",
    };
  }

  // FLW-09: compare what VBL says is decided with what the gateway holds. Read-only.
  async reconcile() {
    const out = { checked_at: new Date().toISOString(), accounts: [] };
    for (const acct of this.accounts) {
      const me = await this.vbl(acct, "/api/v1/auth/me"),
        inst = me.institution_code || "PLATFORM";
      const decided = (await this.vbl(acct, "/api/v1/assessments/decided?limit=200")).items || [];
      const have = new Map(
        this.s
          .all(
            "SELECT rkey, payload FROM records WHERE kind='assessment' AND source='vbl' AND institution_code=?",
            inst,
          )
          .map((r) => [JSON.parse(r.payload).source_assessment_id, r.rkey]),
      );
      const ids = new Set(decided.map((d) => d.id));
      const dup = this.s
        .all(
          "SELECT json_extract(payload,'$.source_assessment_id') AS sid, COUNT(*) n FROM records WHERE kind='assessment' AND source='vbl' AND institution_code=? GROUP BY sid HAVING n>1",
          inst,
        )
        .map((r) => r.sid);
      const missingEvidence = decided
        .filter(
          (d) =>
            !this.s.get(
              "SELECT 1 AS x FROM records WHERE kind='evidence' AND rkey LIKE ?",
              `vbl:${d.evidence_id}:v%`,
            ),
        )
        .map((d) => d.evidence_id);
      out.accounts.push({
        institution_code: inst,
        vbl_decided: decided.length,
        gateway_results: have.size,
        window_truncated: decided.length >= 200,
        missing_in_gateway: [...ids].filter((i) => !have.has(i)),
        unexpected_in_gateway: [...have.keys()].filter((i) => !ids.has(i)),
        duplicate_results: dup,
        missing_evidence_references: missingEvidence,
        consistent: [...ids].every((i) => have.has(i)) && !dup.length && !missingEvidence.length,
      });
    }
    return out;
  }

  // INT-159: refresh only the accounts that belong to one institution (a verified VBL webhook says "something changed there").
  async refreshInstitution(inst) {
    const out = { ok: true, institution_code: inst, accounts: [], errors: [] };
    for (const acct of this.accounts) {
      try {
        const known = this.instOf?.get(acct.email),
          code =
            known ?? ((await this.vbl(acct, "/api/v1/auth/me")).institution_code || "PLATFORM");
        (this.instOf ||= new Map()).set(acct.email, code);
        if (inst !== "UNMAPPED" && code !== inst) continue;
        out.accounts.push(await this.publishAccount(acct));
      } catch (e) {
        out.ok = false;
        out.errors.push({
          account: sha256(acct.email.toLowerCase()).slice(0, 12),
          error: e.message,
        });
      }
    }
    for (const a of out.accounts) {
      this.stats.published_results += a.results;
      this.stats.published_evidence += a.evidence;
      this.stats.published_competencies += a.competencies;
      this.stats.duplicates += a.duplicates;
      this.stats.skipped += a.skipped.length;
    }
    return out;
  }

  // Backoff on failure (x2 per consecutive failure, capped at 10x) so a down VBL is not hammered; resets on the first good run.
  start() {
    if (!this.enabled || this.timer) return;
    const every = this.cfg.publisher.vbl.intervalMs;
    const tick = async () => {
      try {
        await this.pollOnce();
      } catch (e) {
        this.failures++;
        this.log.warn("vbl publisher run failed", { error: e.message });
      }
      this.timer = setTimeout(tick, every * Math.min(10, 2 ** Math.min(this.failures, 4)));
      this.timer.unref();
    };
    this.timer = setTimeout(tick, 2000);
    this.timer.unref();
  }
  stop() {
    clearTimeout(this.timer);
    this.timer = null;
  }
}
