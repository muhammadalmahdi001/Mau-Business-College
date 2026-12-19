// A38 LMS040 — platform version and deployment history. At start-up the server records its version (APP_VERSION), commit (GITHUB_SHA / RENDER_GIT_COMMIT), environment and Node version;
// a row is added only when the version or commit differs from the latest row, so restarts do not flood the history. Staff add a release note to any deployment; the current version is public.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
const READ = ["SUPER_ADMIN", "ICT_ADMIN", "AUDITOR", "PRINCIPAL", "QA_OFFICER", "REGISTRAR"],
  WRITE = ["SUPER_ADMIN", "ICT_ADMIN"];
export const runningVersion = () => ({
  version: process.env.APP_VERSION ?? "unversioned",
  commitSha:
    (
      process.env.GITHUB_SHA ??
      process.env.RENDER_GIT_COMMIT ??
      process.env.SOURCE_VERSION ??
      ""
    ).slice(0, 40) || null,
  environment: process.env.NODE_ENV ?? "development",
  nodeVersion: process.version,
});
export async function recordStartup(now = new Date()) {
  const run = runningVersion(),
    last = await prisma.deploymentRecord.findFirst({ orderBy: { startedAt: "desc" } });
  if (
    last &&
    last.version === run.version &&
    last.commitSha === run.commitSha &&
    last.environment === run.environment
  )
    return { recorded: false, id: last.id };
  const row = await prisma.deploymentRecord.create({ data: { ...run, startedAt: now } });
  return { recorded: true, id: row.id };
}
export const current = () => ({
  ...runningVersion(),
  startedAt: new Date(Date.now() - process.uptime() * 1000),
});
export async function history(actor: { role: string }, take = 50) {
  if (!READ.includes(actor.role)) return fail(403, "Not allowed.");
  return prisma.deploymentRecord.findMany({
    orderBy: { startedAt: "desc" },
    take: Math.min(take, 200),
  });
}
export async function annotate(actor: { id: string; role: string }, id: string, note: string) {
  if (!WRITE.includes(actor.role)) return fail(403, "Not allowed.");
  if (note.trim().length < 3 || note.length > 1000) return fail(400, "Write a short release note.");
  const r = await prisma.deploymentRecord.updateMany({
    where: { id },
    data: { note: note.trim() },
  });
  if (!r.count) return fail(404, "No such deployment.");
  await audit(actor.id, "DEPLOYMENT_ANNOTATED", "DeploymentRecord", id);
  return { id, note: note.trim() };
}
export async function compare(actor: { role: string }, aId: string, bId: string) {
  if (!READ.includes(actor.role)) return fail(403, "Not allowed.");
  const [a, b] = await Promise.all([
    prisma.deploymentRecord.findUnique({ where: { id: aId } }),
    prisma.deploymentRecord.findUnique({ where: { id: bId } }),
  ]);
  if (!a || !b) return fail(404, "Deployment not found.");
  return {
    from: a,
    to: b,
    versionChanged: a.version !== b.version,
    commitChanged: a.commitSha !== b.commitSha,
    nodeChanged: a.nodeVersion !== b.nodeVersion,
    hoursBetween: Math.round(Math.abs(b.startedAt.getTime() - a.startedAt.getTime()) / 3_600_000),
  };
}
