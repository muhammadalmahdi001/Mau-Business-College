// A46 AI022 — AI-assisted transcription: turns a lesson's audio or video into timed text. A speech service (set TRANSCRIBE_URL and TRANSCRIBE_KEY; the model comes from TRANSCRIBE_MODEL) is called with the media; its answer is read as timed segments (or evenly timed text), validated, and saved as a draft transcript that a trainer corrects and approves. A transcript can also be imported from a file the trainer already has. The media address must be on the allowed-hosts list; nothing is fetched otherwise.
import * as K from "./a46-ai-kit.js";
import {
  parseTranscriptResponse,
  validateSegments,
  wordsPerMinute,
  isSupportedLang,
  type Segment,
} from "./a46-ai-rules.js";
import { parseCaptionFile } from "./a46-ai-rules.js";

export type SpeechTransport = (a: {
  audioUrl: string;
  lang: string;
  model: string;
}) => Promise<string>;
const allowedHost = (url: string, e = process.env): boolean => {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:") return false;
    const list = (e.TRANSCRIBE_ALLOWED_HOSTS ?? "")
      .split(",")
      .map((x) => x.trim().toLowerCase())
      .filter(Boolean);
    try {
      const own = e.PUBLIC_API_URL ? new URL(e.PUBLIC_API_URL).hostname.toLowerCase() : "";
      if (own) list.push(own);
    } catch {
      /* ignore */
    }
    return list.includes(u.hostname.toLowerCase());
  } catch {
    return false;
  }
};
const realTransport: SpeechTransport = async ({ audioUrl, lang, model }) => {
  const base = (process.env.TRANSCRIBE_URL ?? "").trim(),
    key = (process.env.TRANSCRIBE_KEY ?? "").trim();
  if (!base || !key)
    return K.fail(
      503,
      "Transcription is not configured on this server. Set TRANSCRIBE_URL and TRANSCRIBE_KEY to switch it on.",
    );
  const media = await fetch(audioUrl, { signal: AbortSignal.timeout(30_000) });
  if (!media.ok) return K.fail(502, `The media could not be fetched (${media.status}).`);
  const buf = await media.arrayBuffer();
  if (buf.byteLength > 25 * 1024 * 1024)
    return K.fail(413, "The media is over 25 MB; split it first.");
  const f = new FormData();
  f.append("file", new Blob([buf]), "media");
  f.append("model", model);
  f.append("response_format", "verbose_json");
  if (lang !== "auto") f.append("language", lang);
  const r = await fetch(base, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}` },
    body: f,
    signal: AbortSignal.timeout(120_000),
  });
  const body = (await r.text()).slice(0, 2_000_000);
  if (!r.ok) return K.fail(502, `The speech service answered ${r.status}.`);
  return body;
};
export async function transcribe(
  actor: K.Actor,
  courseId: string,
  i: { mediaRef: string; audioUrl: string; lang?: string },
  transport: SpeechTransport = realTransport,
) {
  await K.mustGenerate(actor, courseId);
  const lang = i.lang && isSupportedLang(i.lang) ? i.lang : "en";
  if (!allowedHost(i.audioUrl))
    return K.fail(
      400,
      "Media must be an https address on the allowed-hosts list (TRANSCRIBE_ALLOWED_HOSTS).",
    );
  const body = await transport({
    audioUrl: i.audioUrl,
    lang,
    model: process.env.TRANSCRIBE_MODEL || "whisper-1",
  });
  const r = parseTranscriptResponse(body);
  if (!r.ok) {
    await K.logGeneration({
      code: "AI022",
      userId: actor.id,
      courseId,
      outcome: "invalid",
      reason: r.problems[0],
      promptChars: 0,
      responseChars: body.length,
      problems: r.problems,
    });
    return K.fail(422, `The speech service answer could not be used: ${r.problems.join(" ")}`);
  }
  const t = await K.prisma.a46Transcript.create({
    data: {
      courseId,
      mediaRef: i.mediaRef.slice(0, 120),
      lang,
      segments: K.j(r.value),
      source: "provider",
      status: "draft",
      createdById: actor.id,
    },
  });
  await K.logGeneration({
    code: "AI022",
    userId: actor.id,
    courseId,
    outcome: "ok",
    promptChars: 0,
    responseChars: body.length,
    problems: r.warnings,
  });
  return {
    transcriptId: t.id,
    segments: r.value.length,
    wordsPerMinute: wordsPerMinute(r.value),
    warnings: r.warnings,
    status: "draft",
    message: "Draft transcript saved. Read it through and approve it before building captions.",
  };
}
/** Imports a transcript the trainer already has: WebVTT/SRT, or plain text with even timing. */
export async function importTranscript(
  actor: K.Actor,
  courseId: string,
  i: { mediaRef: string; body: string; lang?: string },
) {
  await K.mustGenerate(actor, courseId);
  const cues = parseCaptionFile(i.body);
  const segs: Segment[] = cues.length
    ? cues.map((c) => ({ start: c.start, end: c.end, text: c.lines.join(" ") }))
    : [];
  const r = segs.length ? validateSegments(segs) : parseTranscriptResponse(i.body);
  if (!r.ok) return K.fail(422, r.problems.join(" "));
  const t = await K.prisma.a46Transcript.create({
    data: {
      courseId,
      mediaRef: i.mediaRef.slice(0, 120),
      lang: i.lang && isSupportedLang(i.lang) ? i.lang : "en",
      segments: K.j(r.value),
      source: "import",
      status: "draft",
      createdById: actor.id,
    },
  });
  return { transcriptId: t.id, segments: r.value.length, warnings: r.warnings };
}
export async function review(
  actor: K.Actor,
  id: string,
  i: { segments?: Segment[]; approve: boolean },
) {
  const t = await K.prisma.a46Transcript.findUnique({ where: { id } });
  if (!t) return K.fail(404, "Transcript not found.");
  await K.mustTeachCourse(actor, t.courseId);
  let segs = t.segments as unknown as Segment[];
  if (i.segments) {
    const v = validateSegments(i.segments);
    if (!v.ok) return K.fail(400, v.problems.join(" "));
    segs = v.value;
  }
  return K.prisma.a46Transcript.update({
    where: { id },
    data: {
      segments: K.j(segs),
      status: i.approve ? "approved" : "draft",
      reviewedById: i.approve ? actor.id : null,
    },
  });
}
export async function get(actor: K.Actor, id: string) {
  const t = await K.prisma.a46Transcript.findUnique({ where: { id } });
  if (!t) return K.fail(404, "Transcript not found.");
  if (t.status === "approved") await K.mustOpenCourse(actor, t.courseId);
  else await K.mustTeachCourse(actor, t.courseId);
  return t;
}
export async function forCourse(actor: K.Actor, courseId: string) {
  await K.mustTeachCourse(actor, courseId);
  return K.prisma.a46Transcript.findMany({
    where: { courseId },
    orderBy: { createdAt: "desc" },
    select: { id: true, mediaRef: true, lang: true, source: true, status: true, createdAt: true },
    take: 100,
  });
}
