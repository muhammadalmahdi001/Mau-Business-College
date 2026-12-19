// A46 INT026 — privacy-aware proctoring integration: each exam has a proctoring policy (what may be collected, retention, who may watch, allowed browsers) that is checked against privacy limits (recordings at most 90 days, keystroke logging off by default, only named oversight roles may view). Changing it raises its version, which makes learners accept the new notice. Every viewing of a record is logged and refusals are logged too; expired recordings are removed from results by a sweep.
import { prisma } from "./prisma.js";
import { fail, audit, mustBeRole, j, bounded, type Actor } from "./a44-kit.js";
import {
  defaultPolicy,
  policyProblem,
  mayViewRecording,
  retentionDue,
  stripRecordings,
  type ProctorPolicy,
} from "./a46-int-rules.js";

const SET = ["SUPER_ADMIN", "EXAMINATION_OFFICER", "REGISTRAR"] as const;
export async function get(assessmentId: string): Promise<ProctorPolicy> {
  const r = await prisma.a46ProctorPolicy.findUnique({ where: { assessmentId } });
  if (!r) return defaultPolicy();
  return {
    required: r.required,
    captureVideo: r.captureVideo,
    captureAudio: r.captureAudio,
    captureScreen: r.captureScreen,
    captureKeystrokes: r.captureKeystrokes,
    retentionDays: r.retentionDays,
    viewerRoles: r.viewerRoles as unknown as string[],
    allowedBrowsers: r.allowedBrowsers as unknown as string[],
    browserKeys: r.browserKeys as unknown as string[],
    version: r.version,
  };
}
export async function set(
  actor: Actor,
  assessmentId: string,
  i: Partial<Omit<ProctorPolicy, "version">>,
) {
  mustBeRole(actor, SET, "Only the examination office sets proctoring policy.");
  const a = await prisma.assessment.findUnique({
    where: { id: assessmentId },
    select: { id: true },
  });
  if (!a) return fail(404, "Assessment not found.");
  const cur = await get(assessmentId);
  const next = { ...cur, ...i };
  const bad = policyProblem(next);
  if (bad) return fail(400, bad);
  const changed =
    JSON.stringify({ ...cur, version: 0 }) !== JSON.stringify({ ...next, version: 0 });
  const version = changed
    ? cur.version + (await prisma.a46ProctorPolicy.count({ where: { assessmentId } }))
    : cur.version;
  const data = {
    required: next.required,
    captureVideo: next.captureVideo,
    captureAudio: next.captureAudio,
    captureScreen: next.captureScreen,
    captureKeystrokes: next.captureKeystrokes,
    retentionDays: next.retentionDays,
    viewerRoles: j(next.viewerRoles),
    allowedBrowsers: j(next.allowedBrowsers),
    browserKeys: j(next.browserKeys),
    version,
    updatedById: actor.id,
    updatedAt: new Date(),
  };
  const row = await prisma.a46ProctorPolicy.upsert({
    where: { assessmentId },
    create: { assessmentId, ...data },
    update: data,
  });
  await audit(actor.id, "proctor.policy.set", "A46ProctorPolicy", row.id, {
    assessmentId,
    version: row.version,
  });
  return { ...next, version: row.version, changed };
}
/** Opens one session's result for a viewer. Allowed viewers get it without recordings unless the policy collected them; every attempt is logged. */
export async function view(actor: Actor, sessionId: string) {
  const s = await prisma.a46ProctorSession.findUnique({ where: { id: sessionId } });
  if (!s) return fail(404, "Session not found.");
  const p = await get(s.assessmentId);
  const ok = mayViewRecording(actor.role, p) || actor.role === "SUPER_ADMIN";
  await prisma.a46ProctorViewLog.create({
    data: { sessionId, userId: actor.id, action: "view_result", allowed: ok },
  });
  if (!ok) return fail(404, "Session not found.");
  return {
    id: s.id,
    assessmentId: s.assessmentId,
    userId: s.userId,
    status: s.status,
    browserName: s.browserName,
    resultAt: s.resultAt,
    result: s.result,
  };
}
export async function viewLog(actor: Actor, sessionId: string) {
  mustBeRole(
    actor,
    ["SUPER_ADMIN", "AUDITOR", "QA_OFFICER", "EXAMINATION_OFFICER"],
    "Only auditors and the examination office see the viewing log.",
  );
  return prisma.a46ProctorViewLog.findMany({
    where: { sessionId },
    orderBy: { createdAt: "desc" },
    take: bounded(500, 500, 1, 1000),
  });
}
/** Removes recording references from results older than their policy's retention. Returns how many results were cleaned. */
export async function sweep(now = new Date()) {
  const rows = await prisma.a46ProctorSession.findMany({
    where: { resultAt: { not: null }, result: { not: null as never } },
    select: { id: true, assessmentId: true, resultAt: true, result: true },
    take: 2000,
  });
  let cleaned = 0;
  const cache = new Map<string, ProctorPolicy>();
  for (const r of rows) {
    let p = cache.get(r.assessmentId);
    if (!p) {
      p = await get(r.assessmentId);
      cache.set(r.assessmentId, p);
    }
    if (!retentionDue(r.resultAt!, p, now)) continue;
    const res = (r.result ?? {}) as Record<string, unknown>;
    const stripped = stripRecordings(res);
    if (Object.keys(stripped).length === Object.keys(res).length) continue;
    await prisma.a46ProctorSession.update({ where: { id: r.id }, data: { result: j(stripped) } });
    cleaned++;
  }
  return { cleaned };
}
