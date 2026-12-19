// B3 — the executive hub: one count from each executive desk, each with the page it leads to.
import { prisma } from "./prisma.js";
import { assertExec, type Actor } from "./exec-common.js";

export async function overview(actor: Actor) {
  assertExec(actor);
  const now = new Date();
  const [
    risksHigh,
    reviewsOverdue,
    incidentsOpen,
    planOverdue,
    regulatoryOverdue,
    reportsWaiting,
    policiesOverdue,
  ] = await Promise.all([
    prisma.govRiskRecord.count({ where: { status: { not: "closed" }, score: { gte: 12 } } }),
    prisma.govRiskRecord.count({ where: { status: { not: "closed" }, reviewDate: { lt: now } } }),
    prisma.govIncidentRecord.count({ where: { status: { not: "resolved" } } }),
    prisma.govTrainingPlanItem.count({
      where: { status: { in: ["planned", "in_progress"] }, dueDate: { lt: now } },
    }),
    prisma.govRegulatoryObligation.count({ where: { status: "open", dueDate: { lt: now } } }),
    prisma.govInstitutionalReport.count({ where: { status: "submitted" } }),
    prisma.govPolicyReview.count({ where: { status: "active", nextReviewAt: { lt: now } } }),
  ]);
  return [
    {
      key: "risks",
      label: "High and extreme risks",
      value: risksHigh,
      tone: risksHigh ? "warn" : "ok",
      path: "/admin/exec-risks",
    },
    {
      key: "reviews",
      label: "Risk reviews overdue",
      value: reviewsOverdue,
      tone: reviewsOverdue ? "warn" : "ok",
      path: "/admin/exec-risks",
    },
    {
      key: "incidents",
      label: "Incidents not resolved",
      value: incidentsOpen,
      tone: incidentsOpen ? "warn" : "ok",
      path: "/admin/exec-risks",
    },
    {
      key: "regulatory",
      label: "Regulatory deadlines missed",
      value: regulatoryOverdue,
      tone: regulatoryOverdue ? "danger" : "ok",
      path: "/admin/regulatory-deadlines",
    },
    {
      key: "reports",
      label: "Reports waiting for approval",
      value: reportsWaiting,
      tone: reportsWaiting ? "warn" : "ok",
      path: "/admin/board-reports",
    },
    {
      key: "policies",
      label: "Policy reviews overdue",
      value: policiesOverdue,
      tone: policiesOverdue ? "warn" : "ok",
      path: "/admin/policy-reviews",
    },
    {
      key: "training",
      label: "Training items overdue",
      value: planOverdue,
      tone: planOverdue ? "warn" : "ok",
      path: "/admin/exec-staff-performance",
    },
  ];
}
