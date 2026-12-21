// A43 LIVE — mounted at /api/registry-live43. Provider join (video/audio/screen), chat, breakouts, polls, whiteboard, files, recording expiry and download rules, participation and late-join analytics, cancellation, recurrence, calendar, accessibility, captions, transcripts, low bandwidth, feedback, incidents, meeting security.
import { Router } from "express";
import { z } from "zod/v3";
import { ep, STAFF_ALL, date, sendError } from "./a33-route-kit.js";
import { sendTable } from "../lib/a42-kit.js";
import * as video from "../lib/video-conferencing-integration-service.js";
import * as audio from "../lib/audio-conferencing-integration-service.js";
import * as screen from "../lib/screen-sharing-integration-service.js";
import * as chat from "../lib/live-chat-integration-service.js";
import * as breakout from "../lib/breakout-room-support-service.js";
import * as polls from "../lib/live-polls-and-quizzes-service.js";
import * as board from "../lib/whiteboard-integration-service.js";
import * as files from "../lib/live-file-sharing-service.js";
import * as expiry from "../lib/recording-expiry-policies-service.js";
import * as part from "../lib/session-participation-analytics-service.js";
import * as late from "../lib/late-join-tracking-service.js";
import * as cancel from "../lib/session-cancellation-notifications-service.js";
import * as series from "../lib/recurring-live-classes-service.js";
import * as cal from "../lib/live-class-calendar-integration-service.js";
import * as access from "../lib/live-class-accessibility-options-service.js";
import * as captions from "../lib/captions-integration-service.js";
import * as transcript from "../lib/recording-transcript-integration-service.js";
import * as lowbw from "../lib/low-bandwidth-participation-service.js";
import * as feedback from "../lib/live-class-feedback-forms-service.js";
import * as incidents from "../lib/session-incident-reporting-service.js";
import * as security from "../lib/meeting-access-security-service.js";
import * as dl from "../lib/recording-download-restrictions-service.js";

export const registryLive43Router = Router();
const R = registryLive43Router;
const T = ["TRAINER", ...STAFF_ALL];
const ADMIN = ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL"];
void sendTable;
/* LIVE007-009 */
ep(R, "get", "/providers", [], null, async () => video.providers());
ep(
  R,
  "put",
  "/providers",
  ADMIN,
  z.object({
    courseId: z.string().max(40).nullable().optional(),
    provider: z.enum(["jitsi", "generic"]),
    baseUrl: z.string().url().max(300),
    features: z.array(z.string().max(20)).max(12).optional(),
    secretRef: z
      .string()
      .regex(/^[A-Z][A-Z0-9_]{2,60}$/)
      .nullable()
      .optional(),
    audioOnlyFallback: z.boolean().optional(),
  }),
  ({ actor, body }) => video.configure(actor, body),
  200,
);
ep(R, "get", "/sessions/:id/provider", T, null, ({ actor, id }) => video.status(actor, id));
ep(
  R,
  "post",
  "/sessions/:id/join",
  [],
  z.object({ audioOnly: z.boolean().optional(), passcode: z.string().max(30).optional() }),
  async ({ actor, id, body }) => {
    const d = await security.check(actor, id, body.passcode);
    if (!d.allow) return { allowed: false, wait: !!d.wait, reason: d.reason };
    await late.recordJoin(actor, id);
    return { allowed: true, ...(await video.join(actor, id, { audioOnly: body.audioOnly })) };
  },
  200,
);
ep(
  R,
  "post",
  "/sessions/:id/join-audio",
  [],
  null,
  ({ actor, id }) => audio.joinAudio(actor, id),
  200,
);
ep(
  R,
  "put",
  "/sessions/:id/dial-in",
  T,
  z.object({
    phone: z.string().max(25),
    pin: z.string().max(12),
    country: z.string().max(40).optional(),
  }),
  ({ actor, id, body }) => audio.setDialIn(actor, id, body),
  200,
);
ep(R, "get", "/sessions/:id/audio-options", [], null, ({ actor, id }) => audio.options(actor, id));
ep(
  R,
  "post",
  "/sessions/:id/screen-share/:userId/grant",
  T,
  null,
  ({ actor, id, req }) => screen.grant(actor, id, String(req.params.userId)),
  200,
);
ep(
  R,
  "post",
  "/sessions/:id/screen-share/:userId/revoke",
  T,
  null,
  ({ actor, id, req }) => screen.revoke(actor, id, String(req.params.userId)),
  200,
);
ep(R, "get", "/sessions/:id/screen-share", [], null, ({ actor, id }) => screen.mayShare(actor, id));
/* LIVE010 chat */
ep(
  R,
  "post",
  "/sessions/:id/chat",
  [],
  z.object({ body: z.string().min(1).max(600), replyToId: z.string().max(40).optional() }),
  ({ actor, id, body }) => chat.post(actor, id, body),
);
ep(R, "get", "/sessions/:id/chat", [], null, ({ actor, id, q }) =>
  chat.since(actor, id, q("after")),
);
ep(
  R,
  "put",
  "/chat/:id/hidden",
  T,
  z.object({ hidden: z.boolean() }),
  ({ actor, id, body }) => chat.hide(actor, id, body.hidden),
  200,
);
ep(
  R,
  "put",
  "/sessions/:id/chat-mute/:userId",
  T,
  z.object({ muted: z.boolean() }),
  ({ actor, id, body, req }) => chat.mute(actor, id, String(req.params.userId), body.muted),
  200,
);
ep(R, "get", "/sessions/:id/chat-transcript", T, null, ({ actor, id }) =>
  chat.transcript(actor, id),
);
/* LIVE013 breakouts */
ep(
  R,
  "post",
  "/sessions/:id/breakouts",
  T,
  z.object({
    rooms: z.number().int().min(1).max(30),
    strategy: z.enum(["even", "random"]),
    capacity: z.number().int().min(2).max(35).optional(),
    names: z.array(z.string().max(60)).max(30).optional(),
  }),
  ({ actor, id, body }) => breakout.create(actor, id, body),
);
ep(R, "get", "/sessions/:id/breakouts", [], null, ({ actor, id }) => breakout.list(actor, id));
ep(
  R,
  "put",
  "/sessions/:id/breakouts/move",
  T,
  z.object({ userId: z.string().max(40), toRoomId: z.string().max(40) }),
  ({ actor, id, body }) => breakout.move(actor, id, body.userId, body.toRoomId),
  200,
);
ep(
  R,
  "post",
  "/sessions/:id/breakouts/close",
  T,
  null,
  ({ actor, id }) => breakout.closeAll(actor, id),
  200,
);
ep(R, "get", "/sessions/:id/breakouts/my-link", [], null, ({ actor, id }) =>
  breakout.myRoomLink(actor, id),
);
/* LIVE014 polls */
ep(
  R,
  "post",
  "/sessions/:id/polls",
  T,
  z.object({
    question: z.string().min(3).max(300),
    options: z.array(z.string().min(1).max(150)).min(2).max(8),
    kind: z.enum(["poll", "quiz"]),
    correctIndex: z.number().int().min(0).max(7).nullable().optional(),
    anonymous: z.boolean().optional(),
  }),
  ({ actor, id, body }) => polls.create(actor, id, body),
);
ep(R, "get", "/sessions/:id/polls", [], null, ({ actor, id }) => polls.list(actor, id));
ep(R, "post", "/polls/:id/open", T, null, ({ actor, id }) => polls.open(actor, id), 200);
ep(R, "post", "/polls/:id/close", T, null, ({ actor, id }) => polls.close(actor, id), 200);
ep(
  R,
  "post",
  "/polls/:id/vote",
  [],
  z.object({ optionIndex: z.number().int().min(0).max(7) }),
  ({ actor, id, body }) => polls.vote(actor, id, body.optionIndex),
  200,
);
ep(R, "get", "/polls/:id/results", [], null, ({ actor, id }) => polls.results(actor, id));
/* LIVE015 whiteboard */
ep(
  R,
  "put",
  "/sessions/:id/whiteboard/:userId/pen",
  T,
  z.object({ canDraw: z.boolean() }),
  ({ actor, id, body, req }) => board.allow(actor, id, String(req.params.userId), body.canDraw),
  200,
);
ep(
  R,
  "post",
  "/sessions/:id/whiteboard",
  [],
  z.object({
    op: z.enum(["stroke", "shape", "text", "erase", "clear", "undo"]),
    payload: z.record(z.unknown()),
  }),
  ({ actor, id, body }) => board.draw(actor, id, body),
  200,
);
ep(R, "get", "/sessions/:id/whiteboard", [], null, ({ actor, id, q }) =>
  board.sync(actor, id, Number(q("after") ?? 0)),
);
ep(R, "get", "/sessions/:id/whiteboard/snapshot", [], null, ({ actor, id }) =>
  board.snapshot(actor, id),
);
/* LIVE016 files */
ep(
  R,
  "post",
  "/sessions/:id/files",
  T,
  z.object({
    assetId: z.string().max(40),
    label: z.string().max(150).optional(),
    audience: z.enum(["all", "staff"]).optional(),
  }),
  ({ actor, id, body }) => files.share(actor, id, body),
);
ep(R, "get", "/sessions/:id/files", [], null, ({ actor, id }) => files.list(actor, id));
ep(R, "get", "/session-files/:id", [], null, ({ actor, id }) => files.open(actor, id));
ep(R, "delete", "/session-files/:id", T, null, ({ actor, id }) => files.remove(actor, id), 200);
/* LIVE020, LIVE038, LIVE037 */
ep(
  R,
  "put",
  "/sessions/:id/recording-expiry",
  T,
  z.object({ days: z.number().int().min(1).max(3650).nullable() }),
  ({ actor, id, body }) => expiry.setPolicy(actor, id, body.days),
  200,
);
ep(R, "get", "/sessions/:id/recording-expiry", [], null, ({ actor, id }) =>
  expiry.status(actor, id),
);
ep(
  R,
  "post",
  "/recording-expiry/sweep",
  ["SUPER_ADMIN", "ICT_ADMIN"],
  null,
  () => expiry.sweep(),
  200,
);
ep(
  R,
  "put",
  "/sessions/:id/recording-download",
  T,
  z.object({ download: z.enum(["all", "staff", "none"]), watermark: z.boolean().optional() }),
  ({ actor, id, body }) => dl.set(actor, id, body),
  200,
);
ep(R, "get", "/sessions/:id/recording-access", [], null, ({ actor, id }) => dl.access(actor, id));
ep(
  R,
  "post",
  "/sessions/:id/recording-download",
  [],
  null,
  ({ actor, id }) => dl.download(actor, id),
  200,
);
ep(R, "get", "/sessions/:id/recording-downloads", T, null, ({ actor, id }) =>
  dl.downloadLog(actor, id),
);
ep(
  R,
  "put",
  "/sessions/:id/security",
  T,
  z.object({
    passcode: z.string().max(20).nullable().optional(),
    waitingRoom: z.boolean().optional(),
    enrolledOnly: z.boolean().optional(),
    allowedEmailDomains: z.array(z.string().max(100)).max(20).optional(),
    maxParticipants: z.number().int().min(2).max(70).optional(),
  }),
  ({ actor, id, body }) => security.configure(actor, id, body),
  200,
);
ep(R, "get", "/sessions/:id/security", T, null, ({ actor, id }) => security.status(actor, id));
ep(
  R,
  "put",
  "/sessions/:id/lock",
  T,
  z.object({ locked: z.boolean() }),
  ({ actor, id, body }) => security.lock(actor, id, body.locked),
  200,
);
ep(R, "get", "/sessions/:id/waiting-room", T, null, ({ actor, id }) => security.waiting(actor, id));
ep(
  R,
  "post",
  "/sessions/:id/waiting-room/:userId/admit",
  T,
  null,
  ({ actor, id, req }) => security.admit(actor, id, String(req.params.userId)),
  200,
);
/* LIVE022-024, LIVE028 */
ep(R, "get", "/sessions/:id/participation", T, null, ({ actor, id }) => part.forSession(actor, id));
ep(R, "get", "/sessions/:id/participation/table", T, null, async ({ actor, id, res }) =>
  sendTable(res, await part.table(actor, id), "json" as never),
);
ep(R, "get", "/courses/:id/participation-trend", T, null, ({ actor, id }) => part.trend(actor, id));
ep(R, "get", "/sessions/:id/late-joins", T, null, ({ actor, id }) => late.forSession(actor, id));
ep(R, "get", "/courses/:id/repeat-late", T, null, ({ actor, id, q }) =>
  late.repeatLate(actor, id, Number(q("min") ?? 3)),
);
ep(
  R,
  "post",
  "/sessions/:id/cancel",
  T,
  z.object({ reason: z.string().min(5).max(300), makeUpAt: date.nullable().optional() }),
  ({ actor, id, body }) => cancel.cancel(actor, id, body),
  200,
);
ep(R, "get", "/courses/:id/cancellations", T, null, ({ actor, id }) => cancel.history(actor, id));
ep(
  R,
  "post",
  "/sessions/:id/cancel/remind",
  T,
  null,
  ({ actor, id }) => cancel.resendReminder(actor, id),
  200,
);
ep(
  R,
  "post",
  "/sessions/:id/series",
  T,
  z.object({
    freq: z.enum(["daily", "weekly", "monthly"]),
    intervalN: z.number().int().min(1).max(12).optional(),
    byDay: z.array(z.number().int().min(0).max(6)).max(7).optional(),
    untilAt: date.nullable().optional(),
    countN: z.number().int().min(1).max(150).nullable().optional(),
    exceptions: z
      .array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/))
      .max(60)
      .optional(),
  }),
  ({ actor, id, body }) => series.createSeries(actor, id, body),
);
ep(
  R,
  "post",
  "/sessions/:id/series/materialise",
  T,
  null,
  ({ actor, id }) => series.materialise(actor, id),
  200,
);
ep(
  R,
  "post",
  "/sessions/:id/series/skip",
  T,
  z.object({ day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }),
  ({ actor, id, body }) => series.skipDate(actor, id, body.day),
  200,
);
ep(
  R,
  "post",
  "/sessions/:id/series/end",
  T,
  null,
  ({ actor, id }) => series.endSeries(actor, id),
  200,
);
/* LIVE029 calendar */
ep(
  R,
  "post",
  "/calendar/feed",
  [],
  z.object({ rotate: z.boolean().optional() }),
  ({ actor, body }) => cal.feedLink(actor, body.rotate),
  200,
);
R.get("/calendar/feed/:token.ics", async (req, res) => {
  try {
    res.type("text/calendar").send(await cal.icsByToken(String(req.params.token)));
  } catch (e) {
    sendError(res, e);
  }
});
ep(R, "get", "/calendar/sessions/:id/ics", [], null, async ({ actor, id, res }) => {
  res.type("text/calendar").send(await cal.icsForSession(actor, id));
});
ep(R, "get", "/sessions/:id/add-to-calendar", [], null, ({ actor, id }) => cal.addLinks(actor, id));
/* LIVE030-033 */
ep(R, "get", "/access/preferences", [], null, ({ actor }) => access.get(actor));
ep(
  R,
  "put",
  "/access/preferences",
  [],
  z.object({
    captions: z.boolean().optional(),
    highContrast: z.boolean().optional(),
    largeText: z.boolean().optional(),
    reducedMotion: z.boolean().optional(),
    audioOnly: z.boolean().optional(),
    maxVideoKbps: z.number().int().min(0).max(8000).optional(),
    slidesOnly: z.boolean().optional(),
  }),
  ({ actor, body }) => access.save(actor, body),
  200,
);
ep(R, "get", "/sessions/:id/access-config", [], null, ({ actor, id, q }) =>
  access.forClass(actor, id, q("kbps") ? Number(q("kbps")) : undefined),
);
const lines = z
  .array(
    z.object({
      startMs: z.number().int().min(0),
      endMs: z.number().int().min(1),
      text: z.string().min(1).max(200),
      speakerId: z.string().max(40).nullable().optional(),
      source: z.string().max(20).optional(),
    }),
  )
  .max(200);
ep(
  R,
  "post",
  "/sessions/:id/captions",
  T,
  z.object({ lines }),
  ({ actor, id, body }) => captions.push(actor, id, body.lines),
  200,
);
ep(R, "get", "/sessions/:id/captions/feed", [], null, ({ actor, id, q }) =>
  captions.feed(actor, id, Number(q("after") ?? 0)),
);
ep(R, "get", "/sessions/:id/captions.:ext", [], null, async ({ actor, id, req, res }) => {
  const f = await captions.file(actor, id, req.params.ext === "srt" ? "srt" : "vtt");
  res.type(f.type).send(f.body);
});
R.post("/sessions/:id/captions/webhook", async (req, res) => {
  try {
    const secret = process.env.CAPTION_WEBHOOK_SECRET;
    if (!secret) return res.status(503).json({ message: "Caption webhook is not configured." });
    const raw = JSON.stringify(req.body ?? {});
    res.json(
      await captions.webhook(
        String(req.params.id),
        raw,
        secret,
        Number(req.header("x-measur-timestamp")),
        String(req.header("x-measur-signature") ?? ""),
      ),
    );
  } catch (e) {
    sendError(res, e);
  }
});
ep(
  R,
  "post",
  "/sessions/:id/transcript/import",
  T,
  z.object({ vtt: z.string().min(10).max(2_000_000) }),
  ({ actor, id, body }) => transcript.importVtt(actor, id, body.vtt),
  200,
);
ep(R, "get", "/sessions/:id/transcript", [], null, ({ actor, id }) => transcript.get(actor, id));
ep(R, "get", "/sessions/:id/transcript/search", [], null, ({ actor, id, q }) =>
  transcript.search(actor, id, q("q") ?? ""),
);
ep(
  R,
  "post",
  "/sessions/:id/transcript/attach",
  T,
  null,
  ({ actor, id }) => transcript.attachToRecording(actor, id),
  200,
);
ep(
  R,
  "post",
  "/sessions/:id/bandwidth",
  [],
  z.object({
    downKbps: z.number().min(0).max(1_000_000),
    rttMs: z.number().min(0).max(30000).optional(),
    packetLossPct: z.number().min(0).max(100).optional(),
  }),
  ({ actor, id, body }) => lowbw.adapt(actor, id, body),
  200,
);
ep(R, "get", "/sessions/:id/bandwidth/struggling", T, null, ({ actor, id }) =>
  lowbw.struggling(actor, id),
);
ep(R, "get", "/low-bandwidth/guidance", [], null, async () => lowbw.guidance());
/* LIVE034-035 */
ep(R, "get", "/feedback/form", [], null, async () => feedback.form());
ep(
  R,
  "post",
  "/sessions/:id/feedback",
  ["STUDENT"],
  z.object({
    ratings: z.record(z.number().int().min(1).max(5)),
    comment: z.string().max(1000).optional(),
  }),
  ({ actor, id, body }) => feedback.submit(actor, id, body),
);
ep(R, "get", "/sessions/:id/feedback/mine", [], null, ({ actor, id }) =>
  feedback.haveIGiven(actor, id),
);
ep(R, "get", "/sessions/:id/feedback", T, null, ({ actor, id }) => feedback.summary(actor, id));
ep(R, "get", "/courses/:id/feedback", T, null, ({ actor, id }) =>
  feedback.courseSummary(actor, id),
);
ep(R, "get", "/incident-categories", [], null, async () => incidents.categories());
ep(
  R,
  "post",
  "/sessions/:id/incidents",
  [],
  z.object({
    category: z.enum([
      "technical",
      "abuse",
      "disruption",
      "privacy",
      "safety",
      "academic_integrity",
      "other",
    ]),
    severity: z.enum(["low", "medium", "high", "critical"]),
    detail: z.string().min(10).max(3000),
  }),
  ({ actor, id, body }) => incidents.report(actor, id, body),
);
ep(R, "get", "/incidents/mine", [], null, ({ actor }) => incidents.mine(actor));
ep(R, "get", "/incidents", T, null, ({ actor, q }) =>
  incidents.queue(actor, { status: q("status"), sessionId: q("sessionId") }),
);
ep(
  R,
  "post",
  "/incidents/:id/resolve",
  STAFF_ALL,
  z.object({ note: z.string().min(5).max(1000) }),
  ({ actor, id, body }) => incidents.resolve(actor, id, body.note),
  200,
);
