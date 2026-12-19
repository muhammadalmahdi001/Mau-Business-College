// A36 LIB031 — accessible alternatives. Library staff attach transcripts, captions, audio, large-print, braille, plain-text or sign-language versions to a resource; a reader sees the alternatives that match the needs on their accessibility profile first.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { alternativeProblem, alternativesFor } from "./a36-lib-rules.js";
import { resourceOf, staffOnly, type Actor } from "./library-policy-core.js";
export async function addAlternative(
  actor: Actor,
  resourceId: string,
  a: {
    kind: string;
    url?: string | null;
    mediaAssetId?: string | null;
    language?: string | null;
    note?: string | null;
  },
) {
  staffOnly(actor);
  await resourceOf(resourceId);
  const bad = alternativeProblem(a);
  if (bad) return fail(400, bad);
  if (
    a.mediaAssetId &&
    !(await prisma.mediaAsset.findUnique({ where: { id: a.mediaAssetId }, select: { id: true } }))
  )
    return fail(404, "That uploaded file doesn't exist.");
  if ((await prisma.libraryAlternative.count({ where: { resourceId } })) >= 20)
    return fail(409, "At most 20 alternatives per resource.");
  const row = await prisma.libraryAlternative.create({
    data: {
      resourceId,
      kind: a.kind,
      url: a.url ?? null,
      mediaAssetId: a.mediaAssetId ?? null,
      language: a.language ?? null,
      note: a.note?.slice(0, 200) ?? null,
      addedById: actor.id,
    },
  });
  await audit(actor.id, "LIBRARY_ALTERNATIVE_ADDED", "LibraryResource", resourceId, {
    kind: a.kind,
  });
  return row;
}
export async function removeAlternative(actor: Actor, id: string) {
  staffOnly(actor);
  const r = await prisma.libraryAlternative.deleteMany({ where: { id } });
  return { removed: r.count };
}
async function needsOf(userId: string): Promise<string[]> {
  const p = await prisma.accessibilityProfile.findUnique({ where: { userId } }).catch(() => null);
  const out: string[] = [];
  if (!p) return out;
  if (p.highContrast || p.fontSize === "large" || p.fontSize === "xlarge") out.push("low_vision");
  if (p.dyslexiaFont) out.push("dyslexia");
  if (p.captions || p.transcript) out.push("hard_of_hearing");
  return out;
}
export async function alternativesOf(userId: string, resourceId: string) {
  await resourceOf(resourceId);
  const all = await prisma.libraryAlternative.findMany({ where: { resourceId }, take: 20 });
  const needs = await needsOf(userId);
  const first = new Set(alternativesFor(needs, all).map((a) => a.id));
  return {
    yourNeeds: needs,
    alternatives: [...all]
      .sort((a, b) => Number(first.has(b.id)) - Number(first.has(a.id)))
      .map((a) => ({ ...a, matchesYourNeeds: first.has(a.id) })),
  };
}
export async function resourcesMissingAlternatives(actor: Actor, type = "video") {
  staffOnly(actor);
  const have = new Set(
    (await prisma.libraryAlternative.findMany({ select: { resourceId: true }, take: 5000 })).map(
      (a) => a.resourceId,
    ),
  );
  return (
    await prisma.libraryResource.findMany({
      where: { type },
      select: { id: true, title: true },
      take: 1000,
    })
  ).filter((r) => !have.has(r.id));
}
