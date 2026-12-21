// A33 CER007, CER012, CER013, CER015 — mounted at /api/registry-certificates (the public share view needs no login).
import { Router } from "express";
import { z } from "zod/v3";
import { ep, OFFICE, OVERSIGHT, sendError } from "./a33-route-kit.js";
import {
  chainStatus,
  decideStep,
  getChain,
  saveChain,
  startChain,
} from "../lib/certificate-approval-workflow-service.js";
import {
  reinstateCertificate,
  revocationCodes,
  revocationHistory,
  revokeWithReason,
} from "../lib/certificate-revocation-service.js";
import { correctCertificate, correctionHistory } from "../lib/certificate-correction-service.js";
import {
  createShareLink,
  listShareLinks,
  revokeShareLink,
  viewSharedCertificate,
} from "../lib/certificate-share-service.js";

export const registryCertificatesRouter = Router();
// public: what a share link shows (no auth; links expire and count views)
registryCertificatesRouter.get("/share/:token", async (req, res) => {
  try {
    res.json(await viewSharedCertificate(String(req.params.token)));
  } catch (e) {
    sendError(res, e);
  }
});
// CER007
ep(registryCertificatesRouter, "get", "/chain", [...OFFICE, ...OVERSIGHT], null, async () => ({
  roles: await getChain(),
}));
ep(
  registryCertificatesRouter,
  "put",
  "/chain",
  OFFICE,
  z.object({ roles: z.array(z.string()).min(1).max(4) }),
  async ({ body, actor }) => ({ roles: await saveChain(body.roles, actor.id) }),
);
ep(registryCertificatesRouter, "post", "/requests/:id/chain", OFFICE, null, async ({ id, actor }) =>
  startChain(id, actor.id),
);
ep(
  registryCertificatesRouter,
  "get",
  "/requests/:id/chain",
  [...OFFICE, ...OVERSIGHT, "TRAINER"],
  null,
  async ({ id }) => chainStatus(id),
);
ep(
  registryCertificatesRouter,
  "post",
  "/requests/:id/chain/decide",
  OFFICE,
  z.object({ approve: z.boolean(), note: z.string().max(500).nullish() }),
  async ({ id, body, actor }) => decideStep(id, body.approve, body.note ?? null, actor),
  200,
);
// CER012
ep(registryCertificatesRouter, "get", "/revocation-codes", [], null, async () => revocationCodes());
ep(
  registryCertificatesRouter,
  "post",
  "/certificates/:id/revoke",
  OFFICE,
  z.object({ reasonCode: z.string(), detail: z.string().max(1000) }),
  async ({ id, body, actor }) => revokeWithReason(id, body, actor),
);
ep(
  registryCertificatesRouter,
  "post",
  "/revocations/:id/reinstate",
  OFFICE,
  z.object({ note: z.string().max(500) }),
  async ({ id, body, actor }) => reinstateCertificate(id, body.note, actor),
  200,
);
ep(
  registryCertificatesRouter,
  "get",
  "/certificates/:id/revocations",
  [...OFFICE, ...OVERSIGHT],
  null,
  async ({ id }) => revocationHistory(id),
);
// CER013
ep(
  registryCertificatesRouter,
  "post",
  "/certificates/:id/correct",
  OFFICE,
  z.object({ newGrade: z.string().max(40), reason: z.string().max(500) }),
  async ({ id, body, actor }) => correctCertificate(id, body, actor),
);
ep(
  registryCertificatesRouter,
  "get",
  "/certificates/:id/corrections",
  [...OFFICE, ...OVERSIGHT],
  null,
  async ({ id }) => correctionHistory(id),
);
// CER015
ep(
  registryCertificatesRouter,
  "post",
  "/certificates/:id/share",
  [...OFFICE, "STUDENT"],
  z.object({ ttlHours: z.number().int(), maxViews: z.number().int() }),
  async ({ id, body, actor }) => createShareLink(id, body, actor),
);
ep(
  registryCertificatesRouter,
  "get",
  "/certificates/:id/share",
  [...OFFICE, "STUDENT"],
  null,
  async ({ id }) => listShareLinks(id),
);
ep(
  registryCertificatesRouter,
  "post",
  "/share-links/:id/revoke",
  [...OFFICE, "STUDENT"],
  null,
  async ({ id, actor }) => revokeShareLink(id, actor),
  200,
);
