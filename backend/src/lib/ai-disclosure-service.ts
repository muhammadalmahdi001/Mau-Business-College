// A38 PRV022 — AI data-use disclosure. For every AI-assisted feature (the support assistant, similar-question matching…) the college publishes: who provides it, exactly which data it uses, how long
// that is kept, and whether the learner may opt out. Learners read the disclosures and opt out per feature; features call `optedOut()` before using a person's data (the support chatbot does).
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { disclosureProblem } from "./a38-prv-rules.js";
const WRITE = ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "QA_OFFICER"];
export async function save(
  actor: { id: string; role: string },
  d: {
    feature: string;
    provider: string;
    dataSent: string[];
    retention: string;
    optOutAllowed: boolean;
    publish?: boolean;
  },
  now = new Date(),
) {
  if (!WRITE.includes(actor.role)) return fail(403, "Not allowed.");
  const bad = disclosureProblem(d);
  if (bad) return fail(400, bad);
  const prev = await prisma.aiDisclosure.findUnique({ where: { feature: d.feature } }),
    changed =
      !prev ||
      JSON.stringify([prev.provider, prev.dataSent, prev.retention]) !==
        JSON.stringify([d.provider.trim(), d.dataSent, d.retention.trim()]);
  const data = {
    provider: d.provider.trim(),
    dataSent: d.dataSent as never,
    retention: d.retention.trim(),
    optOutAllowed: d.optOutAllowed,
    publishedAt: d.publish ? now : (prev?.publishedAt ?? null),
    updatedById: actor.id,
  };
  const row = await prisma.aiDisclosure.upsert({
    where: { feature: d.feature },
    create: { feature: d.feature, ...data },
    update: { ...data, version: changed ? (prev?.version ?? 0) + 1 : prev!.version },
  });
  await audit(actor.id, "PRIVACY_AI_DISCLOSURE_SAVED", "AiDisclosure", row.id, {
    feature: d.feature,
    version: row.version,
  });
  return row;
}
export async function published(userId: string) {
  const rows = await prisma.aiDisclosure.findMany({
      where: { publishedAt: { not: null } },
      orderBy: { feature: "asc" },
      take: 50,
    }),
    outs = await prisma.aiOptOut.findMany({ where: { userId }, take: 100 });
  return rows.map((r) => ({
    feature: r.feature,
    provider: r.provider,
    dataUsed: r.dataSent as string[],
    keptFor: r.retention,
    canOptOut: r.optOutAllowed,
    version: r.version,
    optedOut: outs.some((o) => o.feature === r.feature),
  }));
}
export async function optOut(userId: string, feature: string) {
  const d = await prisma.aiDisclosure.findUnique({ where: { feature } });
  if (!d) return fail(404, "No such feature.");
  if (!d.optOutAllowed)
    return fail(
      409,
      "This feature cannot be switched off for individuals; ask the privacy team about your concern.",
    );
  await prisma.aiOptOut.upsert({
    where: { userId_feature: { userId, feature } },
    create: { userId, feature },
    update: {},
  });
  await audit(userId, "PRIVACY_AI_OPT_OUT", "AiOptOut", feature);
  return { feature, optedOut: true };
}
export async function optIn(userId: string, feature: string) {
  await prisma.aiOptOut.deleteMany({ where: { userId, feature } });
  return { feature, optedOut: false };
}
export const optedOut = async (userId: string, feature: string) =>
  (await prisma.aiOptOut.count({ where: { userId, feature } })) > 0;
export async function undisclosed(actor: { role: string }, features: string[]) {
  if (!WRITE.includes(actor.role)) return fail(403, "Not allowed.");
  const have = new Set(
    (
      await prisma.aiDisclosure.findMany({
        where: { publishedAt: { not: null } },
        select: { feature: true },
        take: 100,
      })
    ).map((d) => d.feature),
  );
  return features.filter((f) => !have.has(f));
}
