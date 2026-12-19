// A34 QA014 — academic-integrity policy review: each version of a policy is reviewed against a checklist; the cycle tells you which policies are never reviewed, changed since review, or due.
import { prisma } from "./prisma.js";
import { policyReviewStatus } from "./a34-qa-rules.js";
import { audit, fail } from "./a34-kit.js";
import { decideReview, latestReview, loadSubject } from "./qa-review-core.js";

type Actor = { id: string; role: string };
export async function submitPolicyReview(
  reviewId: string,
  input: { checklist: Record<string, boolean>; note?: string | null },
  actor: Actor,
) {
  const r = await prisma.qaReview.findUnique({ where: { id: reviewId } });
  if (!r) return fail(404, "Review not found.");
  const p = await prisma.policyDocument.findUnique({ where: { id: r.subjectId } });
  if (!p || p.category !== "academic") fail(409, "Integrity reviews cover academic policies.");
  const out = await decideReview("integrity_policy", reviewId, actor.id, {
    checklist: input.checklist,
    note: input.note ?? null,
  });
  await audit(actor.id, "QA_POLICY_REVIEWED", "QaReview", reviewId, {
    outcome: out.review.outcome,
    version: p!.version,
  });
  return out;
}
export async function policyReviewCycle(now = new Date()) {
  const policies = await prisma.policyDocument.findMany({
    where: { category: "academic" },
    orderBy: { title: "asc" },
    take: 200,
  });
  const out = [];
  for (const p of policies) {
    const last = await latestReview("integrity_policy", "policy", p.id);
    const st = policyReviewStatus({
      version: p.version,
      lastReviewedVersion: last?.subjectVersion ?? null,
      lastReviewedAt: last?.decidedAt ?? null,
      now,
      lastOutcome: last?.outcome ?? null,
    });
    out.push({
      policyId: p.id,
      title: p.title,
      version: p.version,
      status: st.status,
      nextDue: st.nextDue,
      lastReviewedAt: last?.decidedAt ?? null,
    });
  }
  return { policies: out, needingAttention: out.filter((x) => x.status !== "current").length };
}
export async function policyReviewHistory(policyId: string) {
  await loadSubject("policy", policyId);
  return prisma.qaReview.findMany({
    where: { kind: "integrity_policy", subjectType: "policy", subjectId: policyId },
    orderBy: { createdAt: "desc" },
    take: 30,
  });
}
