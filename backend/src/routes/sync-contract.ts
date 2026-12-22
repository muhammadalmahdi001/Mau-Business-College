import { Router } from "express";
import { z } from "zod/v3";
import { integrationPoeRouter } from "./integration-poe.js"; // MAU Portfolio of Evidence contract + OIDC provider
import { integrationLiveRouter } from "./integration-live.js"; // MAU Live Class contract + OIDC provider
import { integrationLiveLabsRouter } from "./integration-live-labs.js"; // Live Class -> Virtual Labs launch
import { addAdminCohorts, liveCohortsRouter } from "./live-cohorts.js"; // admin-made Live Class cohorts
import { requireAuth, requireRole, AuthedRequest } from "../middleware/auth.js";
import { prisma } from "../lib/prisma.js";
import { objectsToCsv, csvFileName, sendCsv } from "../lib/csv-export.js";
import {
  exportRows,
  importRows,
  recordSyncExport,
  syncHistory,
} from "../lib/sync-contract-service.js";
import {
  SYNC_ENTITIES,
  buildEnvelope,
  describeContract,
  isSyncEntity,
  readCsv,
  readEnvelope,
  SyncEntity,
} from "../lib/sync-contract-rules.js";

// A29 — the shared sync contract (INTG001/003/004/005/008/010/034, EXM047, GRD041). Rules: lib/sync-contract-rules.ts.
export const syncContractRouter = Router();
// MAU Live Class: portal contract + OpenID Connect provider, reachable at /api/sync/live/*
syncContractRouter.use("/live/labs", integrationLiveLabsRouter);
syncContractRouter.use("/live/cohorts", liveCohortsRouter);
syncContractRouter.use("/live/sync", addAdminCohorts);
syncContractRouter.use("/live", integrationLiveRouter);
// Class picker for the Live Class control room: trainers see the classes they host, oversight roles see all.
syncContractRouter.get(
  "/live/sessions",
  requireAuth,
  requireRole("TRAINER", "SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "QA_OFFICER", "PROGRAMME_COORDINATOR"),
  async (req: AuthedRequest, res) => {
    const days = Math.min(Math.max(Number(req.query.days) || 30, 1), 365);
    const span = days * 86_400_000;
    try {
      const rows = await prisma.liveClassSession.findMany({
        where: {
          scheduledAt: { gte: new Date(Date.now() - span), lte: new Date(Date.now() + span) },
          ...(req.user!.role === "TRAINER" ? { hostUserId: req.user!.id } : {}),
        },
        select: { id: true, title: true, scheduledAt: true, status: true }, // never the meeting passwords
        orderBy: { scheduledAt: "desc" },
        take: 200,
      });
      res.json({ sessions: rows.map((r: (typeof rows)[number]) => ({ ...r, startsAt: r.scheduledAt })) });
    } catch {
      res.status(500).json({ message: "The class list could not be loaded." });
    }
  },
);
// MAU Portfolio of Evidence (POE): password check + OpenID Connect provider, reachable at /api/sync/poe/*
syncContractRouter.use("/poe", integrationPoeRouter);
const STAFF = [
  "REGISTRAR",
  "HR_OFFICER",
  "EXAMINATION_OFFICER",
  "ICT_ADMIN",
  "SUPER_ADMIN",
] as const;

const send = (res: import("express").Response, e: unknown) => {
  const err = e as { status?: number; message?: string };
  res
    .status(err.status ?? 500)
    .json({ message: err.status ? err.message : "The sync could not be completed." });
};

// What the other side needs to build against: version, record types, columns, required fields, what is refused and why.
syncContractRouter.get("/contract", requireAuth, requireRole(...STAFF), (_req, res) => {
  res.json(describeContract());
});

syncContractRouter.get("/history", requireAuth, requireRole(...STAFF), async (_req, res) => {
  try {
    res.json({ runs: await syncHistory(25) });
  } catch (e) {
    send(res, e);
  }
});

syncContractRouter.get(
  "/export/:entity",
  requireAuth,
  requireRole(...STAFF),
  async (req: AuthedRequest, res) => {
    const entity = req.params.entity;
    if (!isSyncEntity(entity)) return res.status(404).json({ message: "Unknown record type." });
    const format = req.query.format === "csv" ? "csv" : "json";
    const programmeId =
      typeof req.query.programmeId === "string" && req.query.programmeId
        ? req.query.programmeId
        : undefined;
    try {
      const rows = await exportRows(req.user!, entity, { programmeId });
      await recordSyncExport(req.user!, entity, rows.length, format);
      if (format === "csv")
        return sendCsv(
          res,
          csvFileName(`sync-${entity}`),
          objectsToCsv(rows, SYNC_ENTITIES[entity].columns),
        );
      res.setHeader("Cache-Control", "no-store"); // personal data
      res.json(buildEnvelope(entity, rows, new Date(), programmeId ? { programmeId } : {}));
    } catch (e) {
      send(res, e);
    }
  },
);

const importBody = z.object({
  dryRun: z.boolean().default(true), // safe by default: a caller must say dryRun:false to save
  idempotencyKey: z.string().optional(),
  envelope: z.unknown().optional(), // the JSON an export produced
  csv: z.string().max(1_500_000).optional(), // or CSV text with a header line
});

syncContractRouter.post(
  "/import/:entity",
  requireAuth,
  requireRole(...STAFF),
  async (req: AuthedRequest, res) => {
    const entity = req.params.entity;
    if (!isSyncEntity(entity)) return res.status(404).json({ message: "Unknown record type." });
    const body = importBody.safeParse(req.body);
    if (!body.success)
      return res
        .status(400)
        .json({ message: "Send dryRun (true/false) plus either envelope (JSON) or csv (text)." });
    const { envelope, csv, dryRun } = body.data;
    if ((envelope === undefined) === (csv === undefined))
      return res.status(400).json({ message: "Send exactly one of envelope or csv." });
    const key =
      body.data.idempotencyKey ??
      (typeof req.headers["idempotency-key"] === "string"
        ? req.headers["idempotency-key"]
        : undefined);
    try {
      const parsed =
        csv !== undefined ? readCsv(entity, csv) : readEnvelope(entity as SyncEntity, envelope);
      const summary = await importRows(req.user!, entity, parsed.rows, {
        dryRun,
        idempotencyKey: key,
        envelopeErrors: parsed.errors,
        source: csv !== undefined ? "csv" : "json",
      });
      res.json(summary);
    } catch (e) {
      send(res, e);
    }
  },
);
