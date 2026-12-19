// A39 ADM018 — privacy-policy configuration. The policy text, contact address and effective date are versioned. A draft is published by a second person; publishing supersedes the version in force from its effective date, and "requires re-acceptance" tells the sign-in flow to ask learners to accept again (mustAccept). current() is public so the footer link and the privacy centre can show it.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { lineDiff } from "./a39-bkp-rules.js";
import { mustReaccept, policyDocProblem, policyInForce } from "./a39-adm-rules.js";
const EDIT = ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL"],
  READ = [...EDIT, "AUDITOR", "QA_OFFICER", "REGISTRAR"];
export async function draft(
  actor: { id: string; role: string },
  p: {
    title: string;
    body: string;
    contactEmail: string;
    effectiveFrom: Date;
    requiresReaccept?: boolean;
  },
  now = new Date(),
) {
  if (!EDIT.includes(actor.role)) return fail(403, "Not allowed.");
  const bad = policyDocProblem(p, now);
  if (bad) return fail(400, bad);
  const last = await prisma.privacyPolicyVersion.findFirst({ orderBy: { version: "desc" } });
  const row = await prisma.privacyPolicyVersion.create({
    data: {
      version: (last?.version ?? 0) + 1,
      title: p.title.trim(),
      body: p.body,
      contactEmail: p.contactEmail.trim(),
      effectiveFrom: p.effectiveFrom,
      requiresReaccept: p.requiresReaccept ?? false,
      createdById: actor.id,
    },
  });
  await audit(actor.id, "PRIVACY_POLICY_DRAFTED", "PrivacyPolicyVersion", row.id, {
    version: row.version,
  });
  return { id: row.id, version: row.version, status: row.status };
}
export async function publish(actor: { id: string; role: string }, id: string, now = new Date()) {
  if (!["SUPER_ADMIN", "PRINCIPAL"].includes(actor.role))
    return fail(403, "The principal or a super administrator publishes the policy.");
  const p = await prisma.privacyPolicyVersion.findUnique({ where: { id } });
  if (!p) return fail(404, "No such version.");
  if (p.status === "published") return fail(409, "Already published.");
  if (p.createdById === actor.id) return fail(403, "A second person must publish the policy.");
  const row = await prisma.privacyPolicyVersion.update({
    where: { id },
    data: { status: "published", publishedById: actor.id, publishedAt: now },
  });
  await audit(actor.id, "PRIVACY_POLICY_PUBLISHED", "PrivacyPolicyVersion", id, {
    version: row.version,
  });
  return { id, version: row.version, effectiveFrom: row.effectiveFrom };
}
export async function current(now = new Date()) {
  const rows = await prisma.privacyPolicyVersion.findMany({
    where: { status: "published" },
    orderBy: { effectiveFrom: "desc" },
    take: 20,
  });
  const p = policyInForce(rows, now);
  return p
    ? {
        version: p.version,
        title: p.title,
        body: p.body,
        contactEmail: p.contactEmail,
        effectiveFrom: p.effectiveFrom,
        requiresReaccept: p.requiresReaccept,
      }
    : null;
}
export async function versions(actor: { role: string }) {
  if (!READ.includes(actor.role)) return fail(403, "Not allowed.");
  return prisma.privacyPolicyVersion.findMany({
    orderBy: { version: "desc" },
    select: {
      id: true,
      version: true,
      title: true,
      status: true,
      effectiveFrom: true,
      requiresReaccept: true,
      publishedAt: true,
    },
    take: 50,
  });
}
export async function diff(actor: { role: string }, aId: string, bId: string) {
  if (!READ.includes(actor.role)) return fail(403, "Not allowed.");
  const [a, b] = await Promise.all([
    prisma.privacyPolicyVersion.findUnique({ where: { id: aId } }),
    prisma.privacyPolicyVersion.findUnique({ where: { id: bId } }),
  ]);
  if (!a || !b) return fail(404, "Version not found.");
  return {
    from: a.version,
    to: b.version,
    ...lineDiff(a.body, b.body),
    contactChanged: a.contactEmail !== b.contactEmail,
  };
}
/** acceptedVersion comes from the learner's consent record; true when they must accept again. */
export async function mustAccept(acceptedVersion: number | null, now = new Date()) {
  const c = await current(now);
  return { mustAccept: mustReaccept(acceptedVersion, c), version: c?.version ?? null };
}
