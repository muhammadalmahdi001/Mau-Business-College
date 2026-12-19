import { svc, f } from "../../core/define.mjs";
import { need, hmac, sha } from "../../core/util.mjs";
import { SECRET } from "../../core/auth.mjs";
export default svc({
  id: "AUT-116",
  lab: "AUTLAB",
  title: "Practical-competence certificate issuing & public verification codes",
  summary:
    "Issues a certificate of practical competence only if the learner has a COMPETENT result for every required unit in the handoff outbox, signs it with an HMAC verification code (checksum-protected) and lets anyone verify a code or detect a tampered certificate. It never replaces the official transcript.",
  actor: "admin",
  stateful: true,
  fields: [
    f("action", "text", "issue", "issue | verify | list", ["issue", "verify", "list"]),
    f("learnerId", "text", "student1"),
    f("learnerName", "text", "Student One"),
    f("requiredUnits", "json", ["SAMPLE-UNIT-01"]),
    f("code", "text", ""),
    f("claimedName", "text", ""),
  ],
  run(i, ctx) {
    const S = ctx.shared,
      mk = (id, name, units, at) => {
        const body = `${id}|${name}|${[...units].sort().join(",")}|${at}`,
          mac = hmac(SECRET, body).slice(0, 12).toUpperCase(),
          chk = (parseInt(sha(mac).slice(0, 2), 16) % 36).toString(36).toUpperCase();
        return `VTL-${mac.slice(0, 4)}-${mac.slice(4, 8)}-${mac.slice(8, 12)}-${chk}`;
      };
    if (i.action === "list")
      return {
        certificates: S.keys("cert:").map((k) => {
          const c = S.get(k);
          return {
            code: c.code,
            learner: c.learnerId,
            name: c.name,
            units: c.units,
            issuedAt: c.issuedAt,
          };
        }),
      };
    if (i.action === "verify") {
      need(i.code, "code required");
      const c = S.get(`cert:${i.code}`);
      if (!c)
        return {
          valid: false,
          reason: /^VTL-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-Z]$/.test(i.code)
            ? "well-formed but never issued by this system"
            : "malformed code (typo?)",
        };
      const re = mk(c.learnerId, c.name, c.units, c.issuedAt),
        nameOk = !i.claimedName || i.claimedName.trim().toLowerCase() === c.name.toLowerCase();
      return {
        valid: re === c.code && nameOk,
        signatureIntact: re === c.code,
        nameMatches: nameOk,
        holder: c.name,
        units: c.units,
        issuedAt: c.issuedAt,
        scope: "Confirms practical competence evidence only: not a qualification.",
      };
    }
    need(i.action === "issue", "action issue|verify|list");
    need(i.requiredUnits.length, "requiredUnits needed");
    const msgs = S.keys("outbox:msg:")
        .map((k) => S.get(k))
        .filter((m) => m.payload.learnerId === i.learnerId),
      status = Object.fromEntries(
        i.requiredUnits.map((u) => {
          const ms = msgs
            .filter((m) => m.payload.unitCode === u)
            .sort((a, b) => (a.id < b.id ? -1 : 1));
          return [u, ms.at(-1)?.payload.outcome || "NO RESULT"];
        }),
      ),
      missing = Object.entries(status).filter(([, o]) => o !== "COMPETENT");
    if (missing.length)
      return { issued: false, reason: "learner is not COMPETENT in every required unit", status };
    const prior = S.keys("cert:")
      .map((k) => S.get(k))
      .find(
        (c) =>
          c.learnerId === i.learnerId &&
          [...c.units].sort().join() === [...i.requiredUnits].sort().join(),
      );
    if (prior)
      return {
        issued: false,
        duplicate: true,
        code: prior.code,
        note: "certificate already issued for these units",
      };
    const at = ctx.now().toISOString(),
      code = mk(i.learnerId, i.learnerName, i.requiredUnits, at);
    S.put(`cert:${code}`, {
      code,
      learnerId: i.learnerId,
      name: i.learnerName,
      units: i.requiredUnits,
      issuedAt: at,
      issuedBy: ctx.user.id,
    });
    ctx.audit("certificate.issued", code, { learner: i.learnerId });
    return {
      issued: true,
      code,
      learner: i.learnerName,
      units: i.requiredUnits,
      issuedAt: at,
      verifyWith: "action=verify&code=" + code,
    };
  },
});
