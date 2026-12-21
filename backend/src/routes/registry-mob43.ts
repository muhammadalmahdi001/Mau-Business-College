// A43 MOB — mounted at /api/registry-mob43. Mobile dashboard, navigation, resources, assignment submission, quizzes, notifications and push, calendar, progress, chunked uploads and recovery, camera evidence, offline packs, offline progress, sync and conflicts, assessment recovery, image optimisation, deferred media, PWA files and app updates.
import { Router } from "express";
import { z } from "zod/v3";
import express from "express";
import { ep, sendError, actorOf } from "./a33-route-kit.js";
import { requireAuth } from "../middleware/auth.js";
import * as dash from "../lib/mobile-dashboard-service.js";
import * as nav from "../lib/mobile-course-navigation-service.js";
import * as resources from "../lib/mobile-resource-access-service.js";
import * as assign from "../lib/mobile-assignment-submission-service.js";
import * as quiz from "../lib/mobile-quiz-access-service.js";
import * as notif from "../lib/mobile-notification-service.js";
import * as agenda from "../lib/mobile-calendar-service.js";
import * as progress from "../lib/mobile-progress-view-service.js";
import * as upload from "../lib/chunked-file-upload-service.js";
import * as evidence from "../lib/camera-evidence-capture-service.js";
import * as pack from "../lib/offline-content-download-service.js";
import * as offProg from "../lib/offline-progress-tracking-service.js";
import * as sync from "../lib/mobile-offline-sync-service.js";
import * as conflicts from "../lib/sync-conflict-resolution-service.js";
import * as recoverUp from "../lib/interrupted-upload-recovery-service.js";
import * as recoverQuiz from "../lib/interrupted-assessment-recovery-service.js";
import * as images from "../lib/mobile-image-optimization-service.js";
import * as media from "../lib/deferred-media-loading-service.js";
import * as pwa from "../lib/installable-pwa-service.js";
import * as updates from "../lib/app-update-notification-service.js";

export const registryMob43Router = Router();
const R = registryMob43Router;
const conn = z.object({
  saveData: z.boolean().optional(),
  effective: z.string().max(10).optional(),
  dpr: z.number().min(1).max(4).optional(),
});
/* MOB002-010 */
ep(R, "get", "/dashboard", [], null, async ({ actor, req, res }) => {
  const d = await dash.build(actor);
  res.setHeader("ETag", d.etag);
  res.setHeader("Cache-Control", "private, max-age=0, must-revalidate");
  if (dash.unchanged(req.header("if-none-match"), d.etag)) {
    res.status(304).end();
    return;
  }
  return d.body;
});
ep(R, "get", "/courses/:id/tree", [], null, async ({ actor, id, req, res }) => {
  const t = await nav.tree(actor, id);
  res.setHeader("ETag", t.etag);
  if (req.header("if-none-match") === t.etag) {
    res.status(304).end();
    return;
  }
  return t.body;
});
ep(R, "get", "/lessons/:id/neighbours", [], null, ({ actor, id }) => nav.neighbours(actor, id));
ep(R, "get", "/courses/:id/resources", [], null, ({ actor, id, q }) =>
  resources.list(actor, id, q("q"), q("kind")),
);
ep(R, "get", "/courses/:id/resource-totals", [], null, ({ actor, id }) =>
  resources.totals(actor, id),
);
ep(R, "get", "/assignments/:id", ["STUDENT"], null, ({ actor, id }) => assign.view(actor, id));
ep(
  R,
  "post",
  "/assignments/:id/submit",
  ["STUDENT"],
  z.object({
    clientKey: z.string().min(8).max(80),
    text: z.string().max(50_000).optional(),
    assetId: z.string().max(40).optional(),
  }),
  ({ actor, id, body }) => assign.submit(actor, id, body),
);
ep(
  R,
  "put",
  "/assignments/:id/draft",
  ["STUDENT"],
  z.object({ text: z.string().max(50_000) }),
  ({ actor, id, body }) => assign.saveDraft(actor, id, body.text),
  200,
);
ep(R, "get", "/courses/:id/quizzes", [], null, ({ actor, id }) => quiz.list(actor, id));
ep(R, "get", "/quizzes/:id/open", [], null, ({ actor, id }) => quiz.open(actor, id));
ep(R, "get", "/notifications", [], null, ({ actor, q }) =>
  notif.feed(actor, {
    unreadOnly: q("unread") === "1",
    limit: q("limit") ? Number(q("limit")) : undefined,
  }),
);
ep(
  R,
  "post",
  "/notifications/read",
  [],
  z.object({ ids: z.union([z.literal("all"), z.array(z.string().max(40)).max(200)]) }),
  ({ actor, body }) => notif.markRead(actor, body.ids),
  200,
);
ep(R, "get", "/push/key", [], null, async () => notif.vapidPublicKey());
ep(
  R,
  "post",
  "/push/subscribe",
  [],
  z.object({
    endpoint: z.string().max(800),
    keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }),
  }),
  ({ actor, body }) => notif.subscribe(actor, body),
  200,
);
ep(
  R,
  "post",
  "/push/unsubscribe",
  [],
  z.object({ endpoint: z.string().max(800) }),
  ({ actor, body }) => notif.unsubscribe(actor, body.endpoint),
  200,
);
ep(R, "get", "/agenda", [], null, ({ actor, q }) =>
  agenda.agenda(
    actor,
    q("from") ? new Date(q("from")!) : new Date(),
    q("days") ? Number(q("days")) : 14,
  ),
);
ep(R, "get", "/agenda.ics", [], null, async ({ actor, res }) => {
  res.type("text/calendar").send(await agenda.ics(actor));
});
ep(R, "get", "/progress", ["STUDENT"], null, ({ actor }) => progress.summary(actor));
/* MOB011, MOB012, MOB018 uploads */
ep(
  R,
  "post",
  "/uploads",
  [],
  z.object({
    fileName: z.string().min(1).max(200),
    mimeType: z.string().max(120),
    totalBytes: z.number().int().min(1),
    chunkSize: z.number().int().optional(),
    purpose: z.string().max(30).optional(),
    sha256: z
      .string()
      .regex(/^[a-f0-9]{64}$/i)
      .optional(),
  }),
  ({ actor, body }) => upload.start(actor, body),
);
R.put(
  "/uploads/:id/chunks/:index",
  requireAuth,
  express.raw({ type: "*/*", limit: "6mb" }),
  async (req, res) => {
    try {
      res.json(
        await upload.putChunk(
          actorOf(req as never),
          String(req.params.id),
          Number(req.params.index),
          Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0),
        ),
      );
    } catch (e) {
      sendError(res, e);
    }
  },
);
ep(
  R,
  "post",
  "/uploads/:id/complete",
  [],
  null,
  ({ actor, id }) => upload.complete(actor, id),
  200,
);
ep(R, "delete", "/uploads/:id", [], null, ({ actor, id }) => upload.cancel(actor, id), 200);
ep(R, "get", "/uploads/:id/resume", [], null, ({ actor, id, q }) =>
  recoverUp.resume(actor, id, Number(q("attempts") ?? 0)),
);
ep(R, "get", "/uploads", [], null, ({ actor }) => recoverUp.unfinished(actor));
ep(R, "post", "/uploads/:id/extend", [], null, ({ actor, id }) => recoverUp.extend(actor, id), 200);
ep(
  R,
  "post",
  "/evidence",
  ["STUDENT"],
  z.object({
    assetId: z.string().max(40),
    assignmentId: z.string().max(40).optional(),
    capturedAt: z
      .string()
      .datetime()
      .transform((v) => new Date(v)),
    latitude: z.number().nullable().optional(),
    longitude: z.number().nullable().optional(),
    deviceNote: z.string().max(200).optional(),
  }),
  ({ actor, body }) => evidence.register(actor, body),
);
ep(R, "get", "/evidence", ["STUDENT"], null, ({ actor, q }) =>
  evidence.mine(actor, q("assignmentId")),
);
ep(R, "get", "/evidence/:id/verify", [], null, ({ actor, id }) => evidence.verify(actor, id));
/* MOB014-017 offline */
ep(R, "get", "/offline/courses/:id/manifest", [], null, ({ actor, id, q }) =>
  pack.manifest(actor, id, q("deviceId") ?? "default", Number(q("budgetMb") ?? 150)),
);
ep(
  R,
  "post",
  "/offline/courses/:id/confirm",
  [],
  z.object({
    deviceId: z.string().min(1).max(80),
    items: z
      .array(
        z.object({
          id: z.string().max(40),
          etag: z.string().max(80),
          bytes: z.number().int().min(0),
        }),
      )
      .max(2000),
  }),
  ({ actor, id, body }) => pack.confirm(actor, id, body.deviceId, body.items),
  200,
);
ep(R, "get", "/offline/lessons/:id", [], null, ({ actor, id }) => pack.lessonForOffline(actor, id));
ep(R, "get", "/offline/devices", [], null, ({ actor }) => pack.devices(actor));
ep(
  R,
  "delete",
  "/offline/devices/:id",
  [],
  null,
  ({ actor, id, q }) => pack.forget(actor, id, q("courseId")),
  200,
);
ep(
  R,
  "post",
  "/offline/progress",
  ["STUDENT"],
  z.object({
    deviceId: z.string().min(1).max(80),
    events: z
      .array(
        z.object({
          opId: z.string().min(4).max(80),
          lessonId: z.string().max(40),
          kind: z.enum(["lesson_complete", "lesson_progress"]),
          percent: z.number().min(0).max(100).optional(),
          at: z.string().datetime(),
        }),
      )
      .max(500),
  }),
  ({ actor, body }) => offProg.ingest(actor, body.deviceId, body.events),
  200,
);
ep(R, "get", "/offline/progress/pending", ["STUDENT"], null, ({ actor }) => offProg.pending(actor));
ep(
  R,
  "post",
  "/sync",
  ["STUDENT"],
  z.object({
    deviceId: z.string().min(1).max(80),
    ops: z
      .array(
        z.object({
          opId: z.string().min(4).max(80),
          kind: z.string().max(30),
          entityId: z.string().max(60),
          payload: z.record(z.unknown()),
          at: z.string(),
        }),
      )
      .max(500),
  }),
  ({ actor, body }) => sync.push(actor, body.deviceId, body.ops),
  200,
);
ep(R, "get", "/sync/changes", ["STUDENT"], null, ({ actor, q }) => sync.since(actor, q("cursor")));
ep(R, "get", "/sync/conflicts", ["STUDENT"], null, ({ actor }) => conflicts.open(actor));
ep(
  R,
  "post",
  "/sync/conflicts/:id/resolve",
  ["STUDENT"],
  z.object({ keep: z.enum(["mine", "server"]) }),
  ({ actor, id, body }) => conflicts.acknowledge(actor, id, body.keep),
  200,
);
/* MOB019 */
ep(
  R,
  "put",
  "/quizzes/:id/autosave",
  [],
  z.object({
    deviceId: z.string().min(1).max(80),
    answers: z.record(z.unknown()),
    currentIndex: z.number().int().min(0).max(1000),
    remainingSeconds: z.number().int().min(0).max(86400).optional(),
    savedAt: z.string().datetime().optional(),
  }),
  ({ actor, id, body }) => recoverQuiz.autosave(actor, id, body),
  200,
);
ep(R, "get", "/quizzes/:id/recover", [], null, ({ actor, id }) => recoverQuiz.recover(actor, id));
ep(
  R,
  "delete",
  "/quizzes/:id/autosave",
  [],
  null,
  ({ actor, id }) => recoverQuiz.clear(actor, id),
  200,
);
/* MOB021-022 */
ep(
  R,
  "post",
  "/images/plan",
  [],
  z
    .object({
      width: z.number().int().min(1).max(20000),
      height: z.number().int().min(1).max(20000),
      bytes: z.number().int().min(1),
    })
    .merge(conn),
  async ({ body }) => images.plan(body),
  200,
);
ep(R, "get", "/images/:id", [], null, ({ actor, id, q }) =>
  images.forAsset(
    actor,
    id,
    {
      dpr: q("dpr") ? Number(q("dpr")) : undefined,
      saveData: q("saveData") === "1",
      effective: q("ect"),
    },
    q("w") && q("h") ? { width: Number(q("w")), height: Number(q("h")) } : undefined,
  ),
);
ep(
  R,
  "post",
  "/images/:id/generate",
  ["TRAINER", "SUPER_ADMIN", "ICT_ADMIN", "STUDENT"],
  z.object({ width: z.number().int().min(120).max(2000) }),
  ({ actor, id, body }) => images.generate(actor, id, body.width),
  200,
);
ep(R, "get", "/lessons/:id/media-plan", [], null, ({ actor, id, q }) =>
  media.forLesson(actor, id, { saveData: q("saveData") === "1", effective: q("ect") }),
);
/* MOB023-024: PWA files are public (a browser fetches them before login) */
R.get("/pwa/manifest.webmanifest", (_req, res) => {
  res.type("application/manifest+json").send(JSON.stringify(pwa.manifest()));
});
R.get("/pwa/sw.js", (_req, res) => {
  res.setHeader("Service-Worker-Allowed", "/");
  res.setHeader("Cache-Control", "no-cache");
  res.type("application/javascript").send(pwa.serviceWorker());
});
R.get("/pwa/offline.html", (_req, res) => {
  res.type("html").send(pwa.offlinePage());
});
R.get("/pwa/checklist", (req, res) => {
  res.json(
    pwa.checklist({
      https: req.secure || req.header("x-forwarded-proto") === "https",
      hasServiceWorker: req.query.sw === "1",
      manifestLinked: req.query.manifest === "1",
    }),
  );
});
R.get("/app/version", async (req, res) => {
  try {
    res.json(await updates.check(String(req.query.installed ?? "0.0.0")));
  } catch (e) {
    sendError(res, e);
  }
});
ep(
  R,
  "post",
  "/app/releases",
  ["SUPER_ADMIN", "ICT_ADMIN"],
  z.object({
    version: z.string().regex(/^\d+\.\d+\.\d+$/),
    minSupported: z
      .string()
      .regex(/^\d+\.\d+\.\d+$/)
      .optional(),
    notes: z.string().min(5).max(1000),
    forced: z.boolean().optional(),
  }),
  ({ actor, body }) => updates.publish(actor, body),
);
ep(R, "get", "/app/releases", ["SUPER_ADMIN", "ICT_ADMIN"], null, () => updates.history());
ep(
  R,
  "post",
  "/app/releases/:id/announce",
  ["SUPER_ADMIN", "ICT_ADMIN"],
  null,
  ({ actor, id }) => updates.announce(actor, id),
  200,
);
