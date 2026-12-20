import { createHash, randomUUID } from "node:crypto";
import { defineService, ensure } from "../../core/service";
/**
 * Standards-based interoperability where it actually applies: xAPI (Experience API 1.0.3) statements for learning-activity events, which learning-record stores and many LMSs accept. This builds spec-conformant statements
 * (actor with mbox or account, verb IRI + display, object Activity with id IRI and definition, optional result and context, timestamp, deterministic UUID per source event so replays do not duplicate) and validates them.
 * It does NOT claim other standards (Open Badges, CLR, LTI) — those are not implemented, and registering them as "supported" would be false (see INT-020).
 */
const VERBS: Record<string, { id: string; display: string }> = {
  submitted: { id: "http://adlnet.gov/expapi/verbs/completed", display: "completed" },
  attempted: { id: "http://adlnet.gov/expapi/verbs/attempted", display: "attempted" },
  passed: { id: "http://adlnet.gov/expapi/verbs/passed", display: "passed" },
  failed: { id: "http://adlnet.gov/expapi/verbs/failed", display: "failed" },
  commented: { id: "http://adlnet.gov/expapi/verbs/commented", display: "commented" },
  experienced: { id: "http://adlnet.gov/expapi/verbs/experienced", display: "experienced" },
};
const isIri = (s: unknown) => typeof s === "string" && /^[a-z][a-z0-9+.-]*:[^\s]+$/i.test(s);
export function validateStatement(s: any): string[] {
  const p: string[] = [];
  if (!s || typeof s !== "object") return ["statement must be an object"];
  if (!s.actor) p.push("actor is required");
  else {
    const a = s.actor;
    const ids = ["mbox", "mbox_sha1sum", "openid", "account"].filter((k) => a[k]);
    if (ids.length !== 1) p.push("actor needs exactly one inverse functional identifier");
    if (a.mbox && !/^mailto:[^\s@]+@[^\s@]+$/.test(a.mbox))
      p.push("actor.mbox must be a mailto: IRI");
    if (a.account && (!a.account.homePage || !a.account.name))
      p.push("actor.account needs homePage and name");
  }
  if (!s.verb || !isIri(s.verb.id)) p.push("verb.id must be an IRI");
  if (!s.object || !isIri(s.object.id)) p.push("object.id must be an IRI");
  if (s.id && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s.id))
    p.push("id must be a UUID");
  if (s.timestamp && Number.isNaN(Date.parse(s.timestamp))) p.push("timestamp must be ISO 8601");
  if (
    s.result?.score?.scaled !== undefined &&
    (s.result.score.scaled < -1 || s.result.score.scaled > 1)
  )
    p.push("result.score.scaled must be between -1 and 1");
  return p;
}
export default defineService<
  | {
      op: "build";
      event: {
        sourceEventId: string;
        verb: keyof typeof VERBS | string;
        actor: { email?: string; account?: { homePage: string; name: string } };
        objectId: string;
        objectName: string;
        objectDescription?: string;
        timestamp: string;
        scoreScaled?: number;
        success?: boolean;
        completion?: boolean;
        registration?: string;
        parentId?: string;
      };
    }
  | { op: "validate"; statement: unknown },
  any
>(
  {
    code: "POE-INT-018",
    name: "Support standards-based interoperability when actually applicable",
    roles: ["system_admin", "institution_admin", "registrar", "programme_coordinator"],
  },
  (i) => {
    if (i.op === "validate") {
      const p = validateStatement(i.statement);
      return { valid: !p.length, problems: p };
    }
    const e = i.event;
    const verb =
      VERBS[e.verb] ??
      (isIri(e.verb) ? { id: e.verb, display: e.verb.split("/").pop() ?? "did" } : null);
    ensure(
      !!verb,
      `unknown verb '${e.verb}'; use one of ${Object.keys(VERBS).join(", ")} or an IRI`,
    );
    ensure(
      !!e.actor.email || !!e.actor.account,
      "the learner needs an email or an account identifier",
    );
    const h = createHash("sha256").update(`poe|${e.sourceEventId}`).digest();
    h[6] = (h[6] & 0x0f) | 0x50;
    h[8] = (h[8] & 0x3f) | 0x80;
    const x = h.subarray(0, 16).toString("hex");
    const id = `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20, 32)}`;
    const st: any = {
      id,
      actor: {
        objectType: "Agent",
        ...(e.actor.email ? { mbox: `mailto:${e.actor.email}` } : { account: e.actor.account }),
      },
      verb: { id: verb!.id, display: { "en-US": verb!.display } },
      object: {
        objectType: "Activity",
        id: e.objectId,
        definition: {
          name: { "en-US": e.objectName },
          ...(e.objectDescription ? { description: { "en-US": e.objectDescription } } : {}),
        },
      },
      timestamp: new Date(e.timestamp).toISOString(),
    };
    if (e.scoreScaled !== undefined || e.success !== undefined || e.completion !== undefined)
      st.result = {
        ...(e.scoreScaled !== undefined ? { score: { scaled: e.scoreScaled } } : {}),
        ...(e.success !== undefined ? { success: e.success } : {}),
        ...(e.completion !== undefined ? { completion: e.completion } : {}),
      };
    if (e.registration || e.parentId)
      st.context = {
        ...(e.registration ? { registration: e.registration } : {}),
        ...(e.parentId
          ? { contextActivities: { parent: [{ id: e.parentId, objectType: "Activity" }] } }
          : {}),
      };
    const p = validateStatement(st);
    ensure(!p.length, p.join("; "));
    void randomUUID;
    return { statement: st };
  },
);
