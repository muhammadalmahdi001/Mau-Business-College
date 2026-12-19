// A43 LIVE007 — video-conferencing integration: a provider abstraction (Jitsi with signed JWTs, generic link) per course or institution; builds each person's join link with host rights only for hosts. Needs a live provider to be exercised.
import { prisma } from "./prisma.js";
import { providerJoin, providerSupports, PROVIDER_FEATURES } from "./a43-live-rules.js";
import {
  mustJoin,
  mustHost,
  isHostLike,
  displayNameOf,
  logEvent,
  joinStateOf,
} from "./a43-live-support.js";
import { fail, type Actor } from "./a43-kit.js";
export const providers = () =>
  Object.entries(PROVIDER_FEATURES).map(([id, features]) => ({ id, features }));
export async function configure(
  actor: Actor,
  input: {
    courseId?: string | null;
    provider: "jitsi" | "generic";
    baseUrl: string;
    features?: string[];
    secretRef?: string | null;
    audioOnlyFallback?: boolean;
  },
) {
  if (!["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL"].includes(actor.role))
    fail(403, "Only ICT or senior staff set the video provider.");
  let u: URL;
  try {
    u = new URL(input.baseUrl);
  } catch {
    return fail(400, "Give the provider's address, e.g. https://meet.example.org.");
  }
  if (u.protocol !== "https:") fail(400, "The provider must use https.");
  const existing = await prisma.a43LiveProvider.findFirst({
    where: { courseId: input.courseId ?? null },
  });
  const data = {
    provider: input.provider,
    baseUrl: u.origin,
    features: input.features ?? PROVIDER_FEATURES[input.provider],
    secretRef: input.secretRef ?? null,
    audioOnlyFallback: input.audioOnlyFallback ?? true,
    enabled: true,
    updatedById: actor.id,
    updatedAt: new Date(),
  };
  return existing
    ? prisma.a43LiveProvider.update({ where: { id: existing.id }, data })
    : prisma.a43LiveProvider.create({ data: { courseId: input.courseId ?? null, ...data } });
}
export async function providerFor(courseId: string) {
  return (
    (await prisma.a43LiveProvider.findFirst({ where: { courseId, enabled: true } })) ??
    (await prisma.a43LiveProvider.findFirst({ where: { courseId: null, enabled: true } }))
  );
}
export async function join(
  actor: Actor,
  sessionId: string,
  opts: { audioOnly?: boolean } = {},
  now = new Date(),
) {
  const s = await mustJoin(actor, sessionId);
  const st = joinStateOf(s, now);
  if (st === "ended" || st === "cancelled")
    fail(409, st === "ended" ? "This class has ended." : "This class was cancelled.");
  if (st === "early") fail(409, "The class opens 10 minutes before it starts.");
  const p = await providerFor(s.courseId);
  if (!p) {
    if (s.externalUrl)
      return { url: s.externalUrl, provider: s.provider, hostRights: isHostLike(actor, s) };
    return fail(409, "No video provider is set for this class yet.");
  }
  const secret = p.secretRef ? process.env[p.secretRef] : undefined;
  const j = providerJoin({
    provider: p.provider,
    baseUrl: p.baseUrl,
    room: `${s.id}`,
    displayName: await displayNameOf(actor.id),
    userId: actor.id,
    moderator: isHostLike(actor, s),
    secret,
    audioOnly: opts.audioOnly,
    screenShare: providerSupports(p.provider, "screen", p.features as string[]),
  });
  await logEvent(
    sessionId,
    actor.id,
    "join",
    { via: p.provider, audioOnly: !!opts.audioOnly },
    now,
  );
  return { url: j.url, provider: p.provider, hostRights: isHostLike(actor, s), config: j.config };
}
export async function status(actor: Actor, sessionId: string) {
  const s = await mustHost(actor, sessionId);
  const p = await providerFor(s.courseId);
  return {
    sessionId,
    provider: p?.provider ?? s.provider,
    configured: !!p,
    features: p ? p.features : [],
    externalUrl: s.externalUrl,
  };
}
