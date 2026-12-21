// A35 DATA024/026/028/030/032/033 — mounted at /api/registry-dex. Staff create export jobs; the same person polls and downloads with the one-time token; learners fetch their own portability package.
import { Router } from "express";
import { z } from "zod/v3";
import { ep, OFFICE } from "./a33-route-kit.js";
import { cancelJob, createJob, jobStatus, myJobs } from "../lib/export-job-service.js";
import { downloadExport, downloadLog, revokeExport } from "../lib/export-download-service.js";
import { lastRequest, myDataPackage, sectionList } from "../lib/data-portability-service.js";
import { kindsFor } from "../lib/a35-dex-rules.js";

export const registryDexRouter = Router();
const STAFF = [
  ...OFFICE,
  "ICT_ADMIN",
  "AUDITOR",
  "EXAMINATION_OFFICER",
  "QA_OFFICER",
  "PROGRAMME_COORDINATOR",
] as const;
const params = z.object({
  courseId: z.string().nullish(),
  programmeId: z.string().nullish(),
  from: z.string().nullish(),
  to: z.string().nullish(),
});
ep(registryDexRouter, "get", "/kinds", STAFF, null, ({ actor }) =>
  Promise.resolve({ kinds: kindsFor(actor.role) }),
);
ep(
  registryDexRouter,
  "post",
  "/jobs",
  STAFF,
  z.object({ kind: z.string(), params: params.default({}) }),
  ({ body, actor }) => createJob(actor, body.kind, body.params),
);
ep(registryDexRouter, "get", "/jobs", STAFF, null, ({ actor, q }) =>
  myJobs(actor, q("all") === "true"),
);
ep(registryDexRouter, "get", "/jobs/:id", STAFF, null, ({ id, actor }) => jobStatus(actor, id));
ep(
  registryDexRouter,
  "post",
  "/jobs/:id/cancel",
  STAFF,
  z.object({}).passthrough(),
  ({ id, actor }) => cancelJob(actor, id),
  200,
);
ep(
  registryDexRouter,
  "post",
  "/jobs/:id/download",
  STAFF,
  z.object({ token: z.string().min(10) }),
  ({ id, body, actor, req }) => downloadExport(actor, id, body.token, req.ip),
  200,
);
ep(
  registryDexRouter,
  "post",
  "/jobs/:id/revoke",
  STAFF,
  z.object({}).passthrough(),
  ({ id, actor }) => revokeExport(actor, id),
  200,
);
ep(registryDexRouter, "get", "/jobs/:id/downloads", STAFF, null, ({ id, actor }) =>
  downloadLog(actor, id),
);
ep(registryDexRouter, "get", "/my-data/sections", ["STUDENT"], null, () =>
  Promise.resolve({ sections: sectionList() }),
);
ep(registryDexRouter, "get", "/my-data/last", ["STUDENT"], null, ({ actor }) =>
  lastRequest(actor.id),
);
ep(
  registryDexRouter,
  "post",
  "/my-data",
  ["STUDENT"],
  z.object({ sections: z.array(z.string()).max(10) }),
  ({ body, actor }) => myDataPackage(actor.id, body.sections),
  200,
);
