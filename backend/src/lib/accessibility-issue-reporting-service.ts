// A42 ACC019 — accessibility issue reporting. Anyone signed in can report a barrier on a page or lesson; it is triaged to a severity from its category and wording, linked to the compliance register, assigned to staff who notify the reporter when it is resolved.
import { prisma } from "./prisma.js";
import { ISSUE_CATEGORIES, issueMove, issueProblem, triage } from "./a42-acc-rules.js";
import {
  fail,
  audit,
  notify,
  activeUsersWithRole,
  mustViewA11y,
  mustManageA11y,
  cleanText,
  pageOf,
  type Actor,
} from "./a42-kit.js";
import * as tracker from "./accessibility-compliance-tracker-service.js";
export const categories = () => ISSUE_CATEGORIES;
export async function report(
  actor: Actor,
  i: {
    page: string;
    category: string;
    description: string;
    assistiveTech?: string;
    courseId?: string;
    severity?: string;
  },
) {
  const bad = issueProblem(i);
  if (bad) return fail(400, bad);
  const day = await prisma.a11yIssueReport.count({
    where: { reporterId: actor.id, createdAt: { gte: new Date(Date.now() - 86_400_000) } },
  });
  if (day >= 20)
    return fail(429, "You have sent 20 reports today. Please wait before sending more.");
  const severity =
    ["SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER"].includes(actor.role) && i.severity
      ? i.severity
      : triage(i);
  const row = await prisma.a11yIssueReport.create({
    data: {
      reporterId: actor.id,
      courseId: i.courseId ?? null,
      page: cleanText(i.page, 300),
      category: i.category,
      description: cleanText(i.description, 2000),
      assistiveTech: i.assistiveTech ? cleanText(i.assistiveTech, 120) : null,
      severity,
    },
  });
  let complianceItemId: string | null = null;
  try {
    const owner =
      (await activeUsersWithRole("QA_OFFICER", 1))[0] ??
      (await activeUsersWithRole("ICT_ADMIN", 1))[0] ??
      (await activeUsersWithRole("SUPER_ADMIN", 1))[0];
    if (owner) {
      const item = await tracker.log(
        { id: owner, role: "QA_OFFICER" },
        {
          courseId: i.courseId,
          area: i.category,
          issue: `${row.page}: ${row.description}`.slice(0, 480),
          severity: severity === "critical" ? "critical" : severity,
          ownerId: owner,
        },
      );
      complianceItemId = (item as { id?: string }).id ?? null;
    }
  } catch {
    complianceItemId = null;
  }
  if (complianceItemId)
    await prisma.a11yIssueReport.update({ where: { id: row.id }, data: { complianceItemId } });
  for (const u of await activeUsersWithRole("QA_OFFICER", 5))
    await notify(u, "Accessibility issue reported", `${severity}: ${row.page}`);
  await audit(actor.id, "a11y.issue.report", "A11yIssueReport", row.id, { severity });
  return { id: row.id, severity, status: row.status, complianceItemId };
}
export const mine = (actor: Actor) =>
  prisma.a11yIssueReport.findMany({
    where: { reporterId: actor.id },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
export async function list(
  actor: Actor,
  o: { status?: string; severity?: string; page?: number } = {},
) {
  mustViewA11y(actor);
  const p = pageOf(o.page);
  const where = {
    ...(o.status ? { status: o.status } : {}),
    ...(o.severity ? { severity: o.severity } : {}),
  };
  const [rows, total] = await Promise.all([
    prisma.a11yIssueReport.findMany({
      where,
      orderBy: [{ createdAt: "desc" }],
      take: p.take,
      skip: p.skip,
    }),
    prisma.a11yIssueReport.count({ where }),
  ]);
  return { total, rows };
}
export async function move(actor: Actor, id: string, status: string, note?: string) {
  mustManageA11y(actor);
  const row = await prisma.a11yIssueReport.findUnique({ where: { id } });
  if (!row) return fail(404, "Issue not found.");
  if (!issueMove(row.status, status))
    return fail(409, `An issue that is ${row.status} cannot go to ${status}.`);
  if (["fixed", "wont_fix"].includes(status) && (note ?? "").trim().length < 5)
    return fail(400, "Add a short resolution note.");
  const u = await prisma.a11yIssueReport.update({
    where: { id },
    data: { status, resolutionNote: note?.trim() ?? row.resolutionNote, updatedAt: new Date() },
  });
  if (["fixed", "wont_fix"].includes(status))
    await notify(
      row.reporterId,
      "Your accessibility report",
      `Your report about ${row.page} is now ${status.replace("_", " ")}.`,
    );
  await audit(actor.id, "a11y.issue.move", "A11yIssueReport", id, { status });
  return u;
}
