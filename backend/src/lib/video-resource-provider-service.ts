// A36 LIB005 — educational video-resource integration through oEmbed (YouTube, Vimeo and most video hosts expose it). Given a video address, fetches its title, host and thumbnail and catalogues it as a "video" resource with the embed link. NOT run against a live host here — no outside network in the sandbox.
import { prisma } from "./prisma.js";
import { fail } from "./a35-kit.js";
import { oembedUrl, parseOembed } from "./a36-lib-rules.js";
import { staffOnly, syncMeta, type Actor } from "./library-policy-core.js";
import { getText, markSync, providerOf } from "./library-provider-core.js";
export async function lookupVideo(actor: Actor, videoUrl: string, providerId?: string) {
  staffOnly(actor);
  if (!/^https:\/\//i.test(videoUrl))
    return fail(400, "The video address must start with https://.");
  const p = await providerOf("video_oembed", providerId);
  const text = await getText(oembedUrl(p.baseUrl, videoUrl));
  let j: unknown;
  try {
    j = JSON.parse(text);
  } catch {
    return fail(502, "The video host's answer wasn't understood.");
  }
  const info = parseOembed(j);
  await markSync(p.id, info ? "ok" : "no title");
  return info ? { ...info, found: true as const, videoUrl } : { found: false as const };
}
export async function catalogueVideo(actor: Actor, videoUrl: string, subject?: string) {
  const v = await lookupVideo(actor, videoUrl);
  if (!v.found) return fail(404, "The video host returned nothing for that address.");
  if (
    await prisma.libraryResource.findFirst({
      where: { externalUrl: videoUrl },
      select: { id: true },
    })
  )
    return fail(409, "This video is already in the catalogue.");
  const res = await prisma.libraryResource.create({
    data: {
      title: v.title,
      author: v.provider,
      type: "video",
      subject: subject ?? null,
      licence: "open",
      externalUrl: videoUrl,
    },
  });
  await syncMeta(res, true);
  return res;
}
