// A42 ACC025 — assistive-technology compatibility testing. Testers log what they tried with which tool, platform and page and what happened; the coverage matrix shows which tool/platform combinations have never been tested, are stale or fail on a core page. The tests themselves need real devices, so only the record and the coverage are built here.
import { prisma } from "./prisma.js";
import { AT_MATRIX, AT_TOOLS, CORE_PAGES, atCoverage, atProblem } from "./a42-acc-rules.js";
import { fail, audit, mustViewA11y, mustManageA11y, cleanText, type Actor } from "./a42-kit.js";
export const matrix = () => ({
  tools: AT_TOOLS,
  combinations: AT_MATRIX.map(([tool, platform]) => ({ tool, platform })),
  corePages: CORE_PAGES,
});
export async function record(
  actor: Actor,
  i: {
    tool: string;
    toolVersion?: string;
    platform: string;
    page: string;
    task: string;
    outcome: string;
    notes?: string;
    testedAt?: Date;
  },
  now = new Date(),
) {
  mustViewA11y(actor);
  const bad = atProblem(i);
  if (bad) return fail(400, bad);
  if (i.testedAt && i.testedAt > now) return fail(400, "A test cannot be dated in the future.");
  if (["fail", "blocked"].includes(i.outcome) && (i.notes ?? "").trim().length < 10)
    return fail(400, "Describe what went wrong (10+ characters) so it can be fixed.");
  const r = await prisma.a11yAtTestResult.create({
    data: {
      tool: i.tool,
      toolVersion: i.toolVersion ? cleanText(i.toolVersion, 40) : null,
      platform: cleanText(i.platform, 80),
      page: cleanText(i.page, 200),
      task: cleanText(i.task, 300),
      outcome: i.outcome,
      notes: i.notes ? cleanText(i.notes, 1000) : null,
      testerId: actor.id,
      testedAt: i.testedAt ?? now,
    },
  });
  await audit(actor.id, "a11y.at.record", "A11yAtTestResult", r.id, {
    tool: i.tool,
    outcome: i.outcome,
  });
  return r;
}
export async function coverage(actor: Actor, now = new Date()) {
  mustViewA11y(actor);
  return atCoverage(
    await prisma.a11yAtTestResult.findMany({
      select: { tool: true, platform: true, page: true, outcome: true, testedAt: true },
      take: 20_000,
    }),
    now,
  );
}
export const results = async (actor: Actor, o: { tool?: string; outcome?: string } = {}) => {
  mustViewA11y(actor);
  return prisma.a11yAtTestResult.findMany({
    where: { ...(o.tool ? { tool: o.tool } : {}), ...(o.outcome ? { outcome: o.outcome } : {}) },
    orderBy: { testedAt: "desc" },
    take: 200,
  });
};
export async function raiseFailures(actor: Actor) {
  mustManageA11y(actor);
  const f = await prisma.a11yAtTestResult.findMany({
    where: { outcome: { in: ["fail", "blocked"] } },
    orderBy: { testedAt: "desc" },
    take: 200,
  });
  const existing = new Set(
    (
      await prisma.a11yIssueReport.findMany({
        where: { description: { startsWith: "[AT test]" } },
        select: { page: true, assistiveTech: true },
      })
    ).map((x) => `${x.page}|${x.assistiveTech}`),
  );
  let n = 0;
  for (const r of f) {
    const key = `${r.page}|${r.tool} ${r.platform}`;
    if (existing.has(key)) continue;
    await prisma.a11yIssueReport.create({
      data: {
        reporterId: actor.id,
        page: r.page,
        category: r.tool === "Keyboard only" ? "keyboard" : "screen_reader",
        description: `[AT test] ${r.task}: ${r.notes ?? r.outcome}`.slice(0, 2000),
        assistiveTech: `${r.tool} ${r.platform}`,
        severity: r.outcome === "blocked" ? "critical" : "high",
      },
    });
    existing.add(key);
    n++;
  }
  return { raised: n };
}
