// B3 ROOT-026 — coverage report for the business-record gate, checked against the real source files when they are present.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { prisma } from "./prisma.js";
import {
  assertBusinessRecordAccess,
  gateOverview,
  recentDenials,
} from "./business-record-gate-service.js";
import { COVERAGE, mismatches, summarise, verify } from "./hr-gate-coverage-rules.js";
import { DOMAIN_ROLES } from "./business-record-gate-rules.js";
import type { Actor } from "./hr-common.js";

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (file: string): string | null => {
  try {
    return readFileSync(join(SRC, file), "utf8");
  } catch {
    return null;
  }
};

// B4 fix: the route lets AUDITOR and ICT_ADMIN in, but the hr_personnel gate refused them (403 in a live run).
// The coverage report holds no personal data (control names, roles and counts), so oversight roles read it directly.
const OVERSIGHT = ["AUDITOR", "ICT_ADMIN"];
async function mayRead(actor: Actor) {
  if (!OVERSIGHT.includes(actor.role)) await assertBusinessRecordAccess(actor, "hr_personnel");
}

export async function coverageReport(actor: Actor) {
  await mayRead(actor);
  const checks = verify(COVERAGE, read);
  const bad = new Set(mismatches(checks).map((m) => m.id));
  const overview = await gateOverview();
  const masked = await prisma.auditLog.count({
    where: {
      action: "B3_STAFF_LIST_MASKED",
      createdAt: { gte: new Date(Date.now() - 30 * 86_400_000) },
    },
  });
  return {
    summary: summarise(COVERAGE),
    sourceChecked: checks.some((c) => c.actual !== null),
    entries: COVERAGE.map((c) => ({
      ...c,
      roles: DOMAIN_ROLES[c.domain],
      verified: checks.find((x) => x.id === c.id)?.actual ?? null,
      mismatch: bad.has(c.id),
    })),
    deniedLast30Days: overview.reduce((s, d) => s + d.deniedLast30Days, 0),
    maskedViewsLast30Days: masked,
  };
}

export async function recentRefusals(actor: Actor) {
  await mayRead(actor);
  return recentDenials(50);
}
