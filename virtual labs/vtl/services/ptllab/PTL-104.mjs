import { svc, f } from "../../core/define.mjs";
import { need, sha } from "../../core/util.mjs";
export default svc({
  id: "PTL-104",
  lab: "PTLLAB",
  title: "Idempotency-key guard: duplicate/conflicting retry detection with TTL",
  summary:
    "Checks an Idempotency-Key + request fingerprint against the persisted key store: first use is recorded, an identical retry returns the stored outcome, the same key with a different payload is rejected as a conflict, and expired keys are reclaimed.",
  actor: "admin",
  stateful: true,
  fields: [
    f("key", "text", "MSG-00001"),
    f("payload", "json", {
      learnerId: "student1",
      unitCode: "SAMPLE-UNIT-01",
      outcome: "COMPETENT",
    }),
    f("ttlHours", "number", 72),
    f("purgeExpired", "text", "yes", "yes | no", ["yes", "no"]),
  ],
  auto: { every: "1h", input: { key: "", purgeExpired: "yes" } },
  run(i, ctx) {
    const S = ctx.sys,
      now = ctx.now();
    let purged = 0;
    if (i.purgeExpired === "yes")
      for (const k of S.keys("idem:")) {
        const r = S.get(k);
        if (new Date(r.expiresAt) < now) {
          S.del(k);
          purged++;
        }
      }
    if (!i.key)
      return { checked: false, purgedExpired: purged, activeKeys: S.keys("idem:").length };
    need(/^[\w.:-]{1,128}$/.test(i.key), "key: 1-128 chars of letters, digits . : _ -");
    need(i.ttlHours >= 1 && i.ttlHours <= 24 * 30, "ttlHours 1-720");
    const fp = sha(JSON.stringify(i.payload, Object.keys(i.payload).sort())).slice(0, 16),
      rec = S.get(`idem:${i.key}`);
    if (!rec) {
      S.put(`idem:${i.key}`, {
        fingerprint: fp,
        firstSeenAt: now.toISOString(),
        expiresAt: new Date(+now + i.ttlHours * 36e5).toISOString(),
        hits: 1,
      });
      return {
        outcome: "FIRST_USE",
        action: "process the request",
        fingerprint: fp,
        purgedExpired: purged,
      };
    }
    rec.hits++;
    S.put(`idem:${i.key}`, rec);
    if (rec.fingerprint !== fp)
      return {
        outcome: "CONFLICT",
        httpStatus: 422,
        reason: "this Idempotency-Key was already used with a DIFFERENT payload",
        storedFingerprint: rec.fingerprint,
        yourFingerprint: fp,
        purgedExpired: purged,
      };
    return {
      outcome: "DUPLICATE_RETRY",
      httpStatus: 200,
      action: "return the stored result, do not process again",
      firstSeenAt: rec.firstSeenAt,
      hits: rec.hits,
      purgedExpired: purged,
    };
  },
});
