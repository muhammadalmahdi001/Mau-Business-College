// A46 INTG028 — standards-based learning-tool integration: one register of the external learning tools a course uses, by standard (LTI 1.3, xAPI 1.0.3/2.0, cmi5), each checked against its standard's rules (https addresses, supported versions, a learning record store for xAPI and cmi5). Launching an LTI tool goes through the LTI service; a cmi5 launch address is built with the learner's identity and registration; every launch is logged, and a conformance report says what is wrong with each tool.
import { prisma } from "./prisma.js";
import {
  fail,
  audit,
  mustBeRole,
  mustOpenCourse,
  mustTeachCourse,
  j,
  type Actor,
} from "./a44-kit.js";
import { toolRegistryProblem, standardsReport, cmi5LaunchUrl, rand } from "./a46-intg-rules.js";
import * as lti from "./lti-integration-service.js";

const ADMIN = ["SUPER_ADMIN", "ICT_ADMIN"] as const;
export async function register(
  actor: Actor,
  i: {
    name: string;
    standard: string;
    version?: string;
    launchUrl: string;
    endpointUrl?: string;
    authMode?: string;
    courseIds?: string[];
    notes?: string;
  },
) {
  mustBeRole(actor, ADMIN, "Only administrators register learning tools.");
  const bad = toolRegistryProblem(i);
  if (bad) return fail(400, bad);
  const dup = await prisma.a46ToolRegistry.findFirst({
    where: { name: i.name.trim(), standard: i.standard },
  });
  if (dup) return fail(409, "A tool with this name and standard is already registered.");
  const row = await prisma.a46ToolRegistry.create({
    data: {
      name: i.name.trim(),
      standard: i.standard,
      version: i.version ?? null,
      launchUrl: i.launchUrl,
      endpointUrl: i.endpointUrl ?? null,
      authMode: i.authMode ?? "none",
      courseIds: j(i.courseIds ?? []),
      notes: i.notes?.slice(0, 500) ?? null,
      createdById: actor.id,
    },
  });
  await audit(actor.id, "tool.register", "A46ToolRegistry", row.id, { standard: i.standard });
  return row;
}
export async function list(actor: Actor, courseId?: string) {
  if (courseId) await mustOpenCourse(actor, courseId);
  else mustBeRole(actor, [...ADMIN, "QA_OFFICER", "AUDITOR"], "Not for your role.");
  const rows = await prisma.a46ToolRegistry.findMany({
    where: { status: "active" },
    orderBy: { name: "asc" },
    take: 300,
  });
  return rows
    .filter(
      (r) =>
        !courseId ||
        !(r.courseIds as unknown as string[]).length ||
        (r.courseIds as unknown as string[]).includes(courseId),
    )
    .map((r) => ({
      id: r.id,
      name: r.name,
      standard: r.standard,
      version: r.version,
      notes: r.notes,
    }));
}
export async function conformance(actor: Actor) {
  mustBeRole(actor, [...ADMIN, "QA_OFFICER", "AUDITOR"], "Not for your role.");
  const rows = await prisma.a46ToolRegistry.findMany({ take: 300 });
  return rows.map((r) => ({ id: r.id, name: r.name, status: r.status, ...standardsReport(r) }));
}
export async function setStatus(actor: Actor, id: string, status: "active" | "retired") {
  mustBeRole(actor, ADMIN, "Only administrators change tools.");
  const t = await prisma.a46ToolRegistry.findUnique({ where: { id } });
  if (!t) return fail(404, "Tool not found.");
  return prisma.a46ToolRegistry.update({ where: { id }, data: { status } });
}
export async function launch(
  actor: Actor,
  id: string,
  courseId: string,
  i: { ltiToolId?: string; resourceLinkId?: string } = {},
) {
  await mustOpenCourse(actor, courseId);
  const t = await prisma.a46ToolRegistry.findUnique({ where: { id } });
  if (!t || t.status !== "active") return fail(404, "Tool not found.");
  const only = t.courseIds as unknown as string[];
  if (only.length && !only.includes(courseId))
    return fail(403, "This tool is not available in this course.");
  const log = (outcome: string, detail?: string) =>
    prisma.a46ToolLaunchLog.create({
      data: { toolId: id, userId: actor.id, courseId, outcome, detail: detail ?? null },
    });
  if (t.standard === "lti") {
    if (!i.ltiToolId) return fail(400, "Choose the registered LTI tool to launch.");
    const r = await lti.startLaunch(actor, i.ltiToolId, {
      courseId,
      resourceLinkId: i.resourceLinkId ?? t.id,
      targetLinkUri: t.launchUrl,
    });
    await log("ok", "lti");
    return { standard: "lti", ...r };
  }
  if (t.standard === "cmi5") {
    const stu = await prisma.student.findUnique({
      where: { userId: actor.id },
      select: { fullName: true, studentNumber: true },
    });
    if (!stu) return fail(403, "cmi5 launches are for enrolled students.");
    const url = cmi5LaunchUrl({
      launchUrl: t.launchUrl,
      endpoint: t.endpointUrl!,
      fetchUrl: `${(process.env.PUBLIC_API_URL ?? "").replace(/\/+$/, "")}/api/registry-intg46/cmi5/fetch/${rand(8)}`,
      actorName: stu.fullName,
      actorAccount: stu.studentNumber,
      registration: crypto.randomUUID(),
      activityId: `${t.launchUrl}#${courseId}`,
    });
    await log("ok", "cmi5");
    return { standard: "cmi5", url };
  }
  await log("ok", "xapi");
  return {
    standard: "xapi",
    url: t.launchUrl,
    endpoint: t.endpointUrl,
    note: "The tool reports to the learning record store; it does not sign in as the learner.",
  };
}
export async function usage(actor: Actor, courseId: string, days = 30) {
  await mustTeachCourse(actor, courseId);
  const since = new Date(Date.now() - Math.min(Math.max(days, 1), 365) * 86_400_000);
  const g = await prisma.a46ToolLaunchLog.groupBy({
    by: ["toolId", "outcome"],
    where: { courseId, createdAt: { gte: since } },
    _count: { _all: true },
  });
  return g.map((x) => ({ toolId: x.toolId, outcome: x.outcome, launches: x._count._all }));
}
