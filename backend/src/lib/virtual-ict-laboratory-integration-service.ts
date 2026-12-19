// A46 INTG012 — virtual ICT laboratory integration: administrators register a lab provider (launch address and the name of the environment variable holding its secret); an enrolled learner launches a lab with a one-use signed token (ten minutes), a session record is kept, and the provider reports the result by a signed callback that is accepted once. Needs the provider's secret variable to be set; says so when it is not.
import { prisma } from "./prisma.js";
import { fail, audit, mustBeRole, mustOpenCourse, j, type Actor } from "./a44-kit.js";
import { env, notConfigured } from "./a45-intg-kit.js";
import { verifySignedBody } from "./a45-intg-rules.js";
import { httpsUrl, signLab, rand, labResultProblem } from "./a46-intg-rules.js";

const ADMIN = ["SUPER_ADMIN", "ICT_ADMIN"] as const;
export async function registerProvider(
  actor: Actor,
  i: { name: string; launchUrl: string; secretEnv: string },
) {
  mustBeRole(actor, ADMIN, "Only administrators register lab providers.");
  if (!/^[a-z0-9][a-z0-9-]{1,40}$/.test(i.name))
    return fail(400, "Name: lower-case letters, digits and hyphens.");
  if (!httpsUrl(i.launchUrl))
    return fail(400, "The launch address must be a public https address.");
  if (!/^[A-Z][A-Z0-9_]{3,60}$/.test(i.secretEnv))
    return fail(400, "secretEnv names an environment variable, such as LAB_PROVIDER_SECRET.");
  const r = await prisma.a46LabProvider
    .create({ data: { ...i, createdById: actor.id } })
    .catch(() => null);
  if (!r) return fail(409, "That name is taken.");
  await audit(actor.id, "lab.provider.register", "A46LabProvider", r.id, { name: i.name });
  return { ...r, secretSet: !!env(i.secretEnv) };
}
export async function providers(actor: Actor, courseId?: string) {
  if (courseId) await mustOpenCourse(actor, courseId);
  else mustBeRole(actor, [...ADMIN, "QA_OFFICER"], "Not for your role.");
  return (
    await prisma.a46LabProvider.findMany({
      where: { status: "active" },
      orderBy: { name: "asc" },
      take: 50,
    })
  ).map((p) => ({ id: p.id, name: p.name, ready: !!env(p.secretEnv) }));
}
export async function launch(
  actor: Actor,
  courseId: string,
  providerId: string,
  labRef: string,
  now = new Date(),
) {
  await mustOpenCourse(actor, courseId);
  const p = await prisma.a46LabProvider.findUnique({ where: { id: providerId } });
  if (!p || p.status !== "active") return fail(404, "Lab provider not found.");
  const secret = env(p.secretEnv);
  if (!secret) return notConfigured("This lab provider", p.secretEnv);
  if (!/^[\w.:/-]{1,100}$/.test(labRef)) return fail(400, "Lab reference has odd characters.");
  const open = await prisma.a46LabSession.count({
    where: {
      userId: actor.id,
      status: { in: ["launched", "active"] },
      startedAt: { gt: new Date(now.getTime() - 4 * 3_600_000) },
    },
  });
  if (open >= 2) return fail(429, "You already have two labs open. End one first.");
  const jti = rand(16),
    sec = Math.floor(now.getTime() / 1000),
    token = signLab(secret, { jti, uid: actor.id, lab: labRef, cid: courseId, exp: sec + 600 });
  const s = await prisma.a46LabSession.create({
    data: { providerId, userId: actor.id, courseId, labRef, jti },
  });
  return {
    sessionId: s.id,
    url: `${p.launchUrl}${p.launchUrl.includes("?") ? "&" : "?"}token=${encodeURIComponent(token)}`,
  };
}
export async function end(actor: Actor, sessionId: string) {
  const s = await prisma.a46LabSession.findUnique({ where: { id: sessionId } });
  if (!s || s.userId !== actor.id) return fail(404, "Session not found.");
  if (s.endedAt) return s;
  return prisma.a46LabSession.update({
    where: { id: sessionId },
    data: { status: s.status === "launched" ? "abandoned" : s.status, endedAt: new Date() },
  });
}
/** Public signed callback: x-lab-provider, x-timestamp, x-signature over "timestamp.body". Accepted once. */
export async function callback(
  raw: string,
  h: { provider?: string; timestamp?: string; signature?: string },
  now = new Date(),
) {
  const p = h.provider
    ? await prisma.a46LabProvider.findUnique({ where: { name: h.provider } })
    : null;
  if (!p) return fail(401, "Unknown provider.");
  const secret = env(p.secretEnv);
  if (!secret) return notConfigured("This lab provider", p.secretEnv);
  if (
    !h.timestamp ||
    !h.signature ||
    !verifySignedBody(secret, raw, h.timestamp, h.signature, Math.floor(now.getTime() / 1000))
  )
    return fail(401, "Bad signature.");
  let r: any;
  try {
    r = JSON.parse(raw);
  } catch {
    return fail(400, "The body is not JSON.");
  }
  const bad = labResultProblem(r);
  if (bad) return fail(400, bad);
  const s = await prisma.a46LabSession.findUnique({ where: { jti: r.jti } });
  if (!s || s.providerId !== p.id) return fail(404, "Unknown session.");
  if (s.endedAt) return { accepted: false, duplicate: true };
  await prisma.a46LabSession.update({
    where: { id: s.id },
    data: {
      status: r.status,
      endedAt: now,
      result: j({ score: r.score ?? null, detail: String(r.detail ?? "").slice(0, 500) }),
    },
  });
  return { accepted: true };
}
export async function sessions(actor: Actor, courseId: string) {
  mustBeRole(
    actor,
    ["TRAINER", "SUPER_ADMIN", "ICT_ADMIN", "PROGRAMME_COORDINATOR"],
    "Not for your role.",
  );
  return prisma.a46LabSession.findMany({
    where: { courseId },
    orderBy: { startedAt: "desc" },
    take: 300,
  });
}
