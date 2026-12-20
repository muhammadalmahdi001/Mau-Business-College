import { test } from "node:test";
import assert from "node:assert/strict";
import { ACTORS, createScratch } from "../../src/backend/runtime/scratch";
import { reportDigest, signDigest } from "../../src/backend/core/probe";

/** Load and recovery probes at their smoke size: each builds its own throw-away instance, and every check in the signed report must pass. */
const NAMES: Record<string, string> = {
  "019": "concurrent portfolio access",
  "020": "concurrent evidence uploads",
  "021": "large portfolio generation",
  "022": "failure recovery",
};
for (const n of Object.keys(NAMES))
  test(
    `POE-OPS-${n}: ${NAMES[n]} (smoke profile, signed report)`,
    { timeout: 280000 },
    async () => {
      const sc = await createScratch({ demo: true });
      const r: any = await sc.call(`POE-OPS-${n}`, { profile: "smoke" }, ACTORS.admin);
      assert.equal(
        r.failed,
        0,
        r.checks
          .filter((c: any) => !c.ok)
          .map((c: any) => `${c.name}: ${c.detail}`)
          .join(" || "),
      );
      assert.ok(r.passed >= 3);
      assert.equal(r.reportSha256, reportDigest(r));
      assert.equal(r.signature, signDigest(sc.rt, r.reportSha256));
      sc.close();
    },
  );
