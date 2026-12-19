// A45 AI065 — student consent and disclosure settings: the institution decides which AI features need the learner's agreement (with a version and a plain summary of how data is used); a learner accepts or withdraws each one, a changed version asks again, and the gateway refuses a feature that needs consent which has not been given.
import { prisma } from "./prisma.js";
import {
  consentState,
  consentBlocks,
  consentMessage,
  consentProblem,
  CONSENT_FEATURES,
  type ConsentReq,
} from "./a45-aitrust-rules.js";
import { fail, audit, mustAdminAi, mustViewAi, type Actor } from "./a45-ai-kit.js";

export async function setRequirement(
  actor: Actor,
  i: { feature: string; required: boolean; summary?: string | null; bumpVersion?: boolean },
) {
  mustAdminAi(actor);
  if (!(CONSENT_FEATURES as readonly string[]).includes(i.feature))
    fail(400, `Feature must be one of ${CONSENT_FEATURES.join(", ")}.`);
  if (i.required && (!i.summary || i.summary.trim().length < 20))
    fail(
      400,
      "Describe in plain words how this feature uses the learner's data (at least 20 characters).",
    );
  const cur = await prisma.a45AiTrustConsentRequirement.findUnique({
    where: { feature: i.feature },
  });
  const version = (cur?.version ?? 0) + (cur ? (i.bumpVersion ? 1 : 0) : 1);
  const row = await prisma.a45AiTrustConsentRequirement.upsert({
    where: { feature: i.feature },
    create: {
      feature: i.feature,
      required: i.required,
      version: 1,
      summary: i.summary ?? null,
      updatedById: actor.id,
    },
    update: {
      required: i.required,
      version,
      summary: i.summary ?? cur?.summary ?? null,
      updatedById: actor.id,
      updatedAt: new Date(),
    },
  });
  await audit(actor.id, "ai.consent.requirement", "A45AiTrustConsentRequirement", row.id, {
    feature: i.feature,
    required: i.required,
    version: row.version,
  });
  return row;
}
export async function decide(
  userId: string,
  feature: string,
): Promise<{ allowed: boolean; state: ReturnType<typeof consentState>; message?: string }> {
  const [req, row] = await Promise.all([
    prisma.a45AiTrustConsentRequirement.findUnique({ where: { feature } }).catch(() => null),
    prisma.a45AiTrustConsent.findFirst({ where: { userId, feature } }).catch(() => null),
  ]);
  const state = consentState(
    req ? ({ feature, required: req.required, version: req.version } as ConsentReq) : null,
    row ? { feature, version: row.version, granted: row.granted } : null,
  );
  return consentBlocks(state)
    ? { allowed: false, state, message: consentMessage(feature, state) }
    : { allowed: true, state };
}
export async function respond(
  actor: Actor,
  i: { feature: string; version: number; granted: boolean },
) {
  const req = await prisma.a45AiTrustConsentRequirement.findUnique({
    where: { feature: i.feature },
  });
  if (!req) return fail(404, "That feature does not ask for consent.");
  const bad = consentProblem({ feature: i.feature, version: i.version }, req.version);
  if (bad) fail(409, bad);
  const hit = await prisma.a45AiTrustConsent.findFirst({
    where: { userId: actor.id, feature: i.feature },
  });
  const row = hit
    ? await prisma.a45AiTrustConsent.update({
        where: { id: hit.id },
        data: { version: i.version, granted: i.granted, decidedAt: new Date() },
      })
    : await prisma.a45AiTrustConsent.create({
        data: { userId: actor.id, feature: i.feature, version: i.version, granted: i.granted },
      });
  await audit(
    actor.id,
    i.granted ? "ai.consent.grant" : "ai.consent.withdraw",
    "A45AiTrustConsent",
    row.id,
    { feature: i.feature, version: i.version },
  );
  return row;
}
export async function mine(actor: Actor) {
  const reqs = await prisma.a45AiTrustConsentRequirement.findMany({ take: 50 });
  const rows = await prisma.a45AiTrustConsent.findMany({ where: { userId: actor.id }, take: 50 });
  return reqs.map((r) => {
    const c = rows.find((x) => x.feature === r.feature);
    const state = consentState(
      { feature: r.feature, required: r.required, version: r.version },
      c ? { feature: r.feature, version: c.version, granted: c.granted } : null,
    );
    return {
      feature: r.feature,
      required: r.required,
      version: r.version,
      summary: r.summary,
      state,
      mustAnswer: consentBlocks(state),
    };
  });
}
export async function report(actor: Actor) {
  mustViewAi(actor);
  const reqs = await prisma.a45AiTrustConsentRequirement.findMany({
    where: { required: true },
    take: 50,
  });
  const out = [];
  for (const r of reqs) {
    const [granted, withdrawn] = await Promise.all([
      prisma.a45AiTrustConsent.count({
        where: { feature: r.feature, granted: true, version: r.version },
      }),
      prisma.a45AiTrustConsent.count({ where: { feature: r.feature, granted: false } }),
    ]);
    out.push({ feature: r.feature, version: r.version, granted, withdrawn });
  }
  return out;
}
