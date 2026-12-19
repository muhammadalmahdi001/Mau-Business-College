// A39 ONB017 — video tutorials. A video tutorial is a help article of kind "video" pointing at an uploaded media file (or an https address), with its length and a transcript. The transcript is required, so a video cannot be published without a text alternative; learners see the video list for their role, open one to get the player address plus transcript, and their viewing is recorded as progress.
import { prisma } from "./prisma.js";
import { fail } from "./a35-kit.js";
import { articleProblem } from "./a39-onb-rules.js";
import {
  HELP_AUTHORS,
  listPublished,
  open as openArticle,
  save,
  setStatus,
  acknowledge,
  type Actor,
} from "./help-article-kit.js";
export type VideoInput = {
  slug: string;
  title: string;
  summary: string;
  transcript: string;
  durationSec: number;
  mediaUrl?: string;
  mediaAssetId?: string;
  audience?: string[];
  note?: string;
};
export async function addVideo(actor: Actor, v: VideoInput) {
  const input = {
    slug: v.slug,
    kind: "video",
    title: v.title,
    summary: v.summary,
    body: v.summary,
    audience: v.audience,
    mediaUrl: v.mediaUrl ?? null,
    mediaAssetId: v.mediaAssetId ?? null,
    durationSec: v.durationSec,
    transcript: v.transcript,
  };
  const bad = articleProblem(input);
  if (bad) return fail(400, bad);
  if (
    v.mediaAssetId &&
    !(await prisma.mediaAsset.findUnique({ where: { id: v.mediaAssetId }, select: { id: true } }))
  )
    return fail(404, "That uploaded video was not found.");
  return save(actor, input, v.note ?? "Video added");
}
export const publish = (actor: Actor, slug: string) => setStatus(actor, slug, "published");
export const unpublish = (actor: Actor, slug: string) => setStatus(actor, slug, "draft");
export async function list(user: Actor) {
  return (await listPublished(user.role, "video")).map((a) => ({
    slug: a.slug,
    title: a.title,
    summary: a.summary,
    durationSec: a.durationSec,
    hasTranscript: !!a.transcript,
  }));
}
export const watch = (user: Actor, slug: string) => openArticle(user, slug, ["video"]);
export const markWatched = (user: Actor, slug: string) => acknowledge(user, slug);
export async function missingTranscripts(actor: { role: string }) {
  if (!HELP_AUTHORS.includes(actor.role)) return fail(403, "Not allowed.");
  return (
    await prisma.helpArticle.findMany({
      where: { kind: "video" },
      select: { slug: true, title: true, transcript: true, status: true },
      take: 200,
    })
  )
    .filter((v) => (v.transcript ?? "").trim().length < 50)
    .map((v) => ({ slug: v.slug, title: v.title, status: v.status }));
}
