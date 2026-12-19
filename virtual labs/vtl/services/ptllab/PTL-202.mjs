import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
import { decodeJwt } from "../../core/lib/jwt.mjs";
import { checkToken } from "./PTL-303.mjs";
const NS = "https://purl.imsglobal.org/spec/lti/claim/";
export default svc({
  id: "PTL-202",
  lab: "PTLLAB",
  title: "LTI 1.3 resource-link launch validation: claims, nonce replay, expiry & role mapping",
  summary:
    "Validates the claims of a decoded LTI 1.3 launch ID token the way a tool must (issuer and audience, expiry and issued-at with clock skew, one-time nonce, message type and version, deployment, resource link and role claims) and maps the IMS role URNs to the VTL role. Give it the raw ID token plus the platform key set (inline JWKS or https URL) and it first verifies the RS256 signature (PTL-303), then validates the claims of the verified payload; without a token it checks supplied claims only and says so.",
  actor: "admin",
  stateful: true,
  untested:
    "signature verification is covered with locally generated keys and a local JWKS endpoint, not against a real LTI platform key set",
  fields: [
    f("claims", "json", {
      iss: "https://portal.college.example",
      aud: "vtl-tool-client",
      sub: "u-7731",
      exp: 1893456000,
      iat: 1893455700,
      nonce: "n-0a9f3c1e77",
      "https://purl.imsglobal.org/spec/lti/claim/message_type": "LtiResourceLinkRequest",
      "https://purl.imsglobal.org/spec/lti/claim/version": "1.3.0",
      "https://purl.imsglobal.org/spec/lti/claim/deployment_id": "dep-1",
      "https://purl.imsglobal.org/spec/lti/claim/target_link_uri":
        "https://vtl.college.example/launch",
      "https://purl.imsglobal.org/spec/lti/claim/resource_link": { id: "rl-55" },
      "https://purl.imsglobal.org/spec/lti/claim/roles": [
        "http://purl.imsglobal.org/vocab/lis/v2/membership#Learner",
      ],
    }),
    f("expected", "json", {
      issuer: "https://portal.college.example",
      clientId: "vtl-tool-client",
      deployments: ["dep-1"],
      targetPrefix: "https://vtl.college.example/",
    }),
    f("nowEpoch", "number", 1893455800),
    f("skewSec", "number", 60),
    f("consumeNonce", "text", "no", "record nonce as used", ["no", "yes"]),
    f("idToken", "area", "", "raw ID token: verified, and its payload used as the claims"),
    f("jwks", "json", {}, "platform JWKS (with idToken)"),
    f("jwksUrl", "text", "", "platform https JWKS URL (with idToken)"),
  ],
  async run(i, ctx) {
    let c = i.claims,
      sig = null;
    if (i.idToken.trim()) {
      try {
        const v = await checkToken({
          token: i.idToken.trim(),
          jwks: i.jwks,
          jwksUrl: i.jwksUrl,
          algs: ["RS256"],
        });
        c = v.payload;
        sig = { verified: true, kid: v.kid, keySource: v.keySource };
      } catch (er) {
        return {
          verdict: "REJECT LAUNCH",
          errors: [`signature: ${er.message}`],
          warnings: [],
          mappedVtlRole: null,
          subject: decodeJwt(i.idToken).payload.sub ?? null,
          signature: { verified: false, reason: er.message },
          nonceRecorded: false,
        };
      }
    }
    const e = i.expected,
      errs = [],
      warn = [];
    const aud = Array.isArray(c.aud) ? c.aud : [c.aud];
    if (c.iss !== e.issuer)
      errs.push(`iss "${c.iss}" is not the registered platform "${e.issuer}"`);
    if (!aud.includes(e.clientId)) errs.push("aud does not contain this tool's client_id");
    if (aud.length > 1 && c.azp !== e.clientId)
      errs.push("multiple audiences require azp = client_id");
    if (!(c.exp > i.nowEpoch - i.skewSec)) errs.push(`token expired ${i.nowEpoch - c.exp}s ago`);
    if (c.iat > i.nowEpoch + i.skewSec)
      errs.push("iat is in the future (clock skew beyond tolerance)");
    if (c.exp - c.iat > 3600)
      warn.push("token lifetime over one hour: platforms should issue short-lived launch tokens");
    if (!c.nonce) errs.push("nonce missing");
    const seen = ctx.sys.get("lti-nonces") || {};
    if (c.nonce && seen[c.nonce]) errs.push("nonce already used: replayed launch");
    const mt = c[NS + "message_type"],
      ver = c[NS + "version"],
      dep = c[NS + "deployment_id"],
      tl = c[NS + "target_link_uri"],
      rl = c[NS + "resource_link"],
      roles = c[NS + "roles"] || [];
    if (!["LtiResourceLinkRequest", "LtiDeepLinkingRequest"].includes(mt))
      errs.push(`unsupported message_type "${mt}"`);
    if (ver !== "1.3.0") errs.push(`LTI version must be 1.3.0, got "${ver}"`);
    if (!e.deployments.includes(dep)) errs.push(`deployment_id "${dep}" is not registered`);
    if (!tl || !tl.startsWith(e.targetPrefix))
      errs.push("target_link_uri is outside this tool (open-redirect risk)");
    if (mt === "LtiResourceLinkRequest" && !rl?.id)
      errs.push("resource_link.id required for a resource link launch");
    if (!Array.isArray(roles) || !roles.length) errs.push("roles claim missing");
    const has = (s) => roles.some((r) => r.includes(s)),
      role = has("Administrator")
        ? "admin"
        : has("Instructor") || has("ContentDeveloper") || has("TeachingAssistant")
          ? "trainer"
          : has("Learner")
            ? "student"
            : null;
    if (!role && roles.length)
      warn.push("no recognised role: launch would be treated as guest (deny)");
    const ok = !errs.length;
    if (ok && i.consumeNonce === "yes") {
      seen[c.nonce] = c.exp;
      for (const [k, v] of Object.entries(seen)) if (v < i.nowEpoch - 86400) delete seen[k];
      ctx.sys.put("lti-nonces", seen);
      ctx.audit("lti.launch", c.sub || "?", { dep });
    }
    return {
      verdict: ok ? "ACCEPT CLAIMS" : "REJECT LAUNCH",
      errors: errs,
      warnings: warn,
      mappedVtlRole: ok ? role : null,
      subject: c.sub || null,
      resourceLink: rl?.id || null,
      secondsUntilExpiry: c.exp - i.nowEpoch,
      nonceRecorded: ok && i.consumeNonce === "yes",
      signature: sig || {
        verified: false,
        reason: "no idToken supplied: claims were taken as given",
      },
      limitation: sig
        ? null
        : "Signature NOT verified: supply idToken + jwks/jwksUrl. Never trust claims until the ID token signature is verified.",
      note: "Instructor and Administrator roles are mapped conservatively: anything unrecognised is denied rather than defaulted to a privileged role.",
    };
  },
});
