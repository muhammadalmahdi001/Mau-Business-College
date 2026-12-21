// A46 INTG — mounted at /api/registry-intg46 (signed-in) and /api/registry-intg46-public (callbacks from outside systems, each secured by its own signature or single-use id). INTG012 virtual labs, INTG027 external assessment systems, INTG028 standards tools, INTG031 LTI, INTG032 QTI, INTG033 Common Cartridge.
import { Router } from "express";
import { z } from "zod/v3";
import { ep, sendError } from "./a33-route-kit.js";
import { ALL_ROLES } from "../lib/a45-tst-rules.js";
import * as lti from "../lib/lti-integration-service.js";
import * as qti from "../lib/qti-assessment-import-export-service.js";
import * as cc from "../lib/ims-common-cartridge-support-service.js";
import * as tools from "../lib/standards-based-learning-tool-integration-service.js";
import * as ext from "../lib/external-assessment-system-integration-service.js";
import * as labs from "../lib/virtual-ict-laboratory-integration-service.js";
import * as proctor from "../lib/authorised-examination-browser-integration-service.js";

export const registryIntg46Router = Router();
export const intg46PublicRouter = Router();
const R = registryIntg46Router,
  P = intg46PublicRouter;
const ADMIN = ["SUPER_ADMIN", "ICT_ADMIN"] as const,
  ANY = ALL_ROLES;
const TEACH = [
  "TRAINER",
  "SUPER_ADMIN",
  "ICT_ADMIN",
  "PROGRAMME_COORDINATOR",
  "EXAMINATION_OFFICER",
  "QA_OFFICER",
] as const;
const num = (v: string | undefined) => (v ? Number(v) : undefined);
const zip = z.object({ zipBase64: z.string().max(40_000_000), dryRun: z.boolean().optional() });
const buf = (s: string) => Buffer.from(s, "base64");
/* INTG031 LTI 1.3 (this LMS is the platform) */
ep(
  R,
  "post",
  "/lti/tools",
  ADMIN,
  z.object({
    name: z.string().max(100),
    initiationUrl: z.string().max(500),
    redirectUris: z.array(z.string().max(500)).min(1).max(10),
    jwksUrl: z.string().max(500).optional(),
    publicKeyPem: z.string().max(5000).optional(),
    deploymentId: z.string().max(100).optional(),
  }),
  ({ actor, body }) =>
    lti.registerTool(actor, {
      name: body.name,
      loginUrl: body.initiationUrl,
      redirectUris: body.redirectUris,
      jwksUrl: body.jwksUrl,
      publicKeyPem: body.publicKeyPem,
      deploymentId: body.deploymentId,
    }),
);
ep(R, "get", "/lti/tools", [...ADMIN, "QA_OFFICER", "AUDITOR"], null, ({ actor }) =>
  lti.tools(actor),
);
ep(
  R,
  "put",
  "/lti/tools/:id/status",
  ADMIN,
  z.object({ status: z.enum(["active", "disabled"]) }),
  ({ actor, id, body }) => lti.setStatus(actor, id, body.status),
);
ep(R, "post", "/lti/keys/rotate", ADMIN, null, ({ actor }) => lti.rotateKey(actor), 200);
ep(
  R,
  "post",
  "/lti/tools/:id/launch",
  ANY,
  z.object({
    courseId: z.string().max(40).optional(),
    resourceLinkId: z.string().max(100),
    targetLinkUri: z.string().max(500),
  }),
  ({ actor, id, body }) => lti.startLaunch(actor, id, body),
  200,
);
ep(R, "get", "/lti/launches", [...ADMIN, "QA_OFFICER", "AUDITOR"], null, ({ actor, q }) =>
  lti.recentLaunches(actor, q("toolId")),
);
/* INTG032 QTI */
ep(R, "post", "/courses/:id/qti/import", TEACH, zip, ({ actor, id, body }) =>
  qti.importPackage(actor, id, buf(body.zipBase64), { dryRun: body.dryRun }),
);
ep(
  R,
  "post",
  "/courses/:id/qti/export",
  TEACH,
  z.object({
    version: z.enum(["2.1", "3.0"]).optional(),
    questionIds: z.array(z.string().max(40)).max(2000).optional(),
  }),
  ({ actor, id, body }) => qti.exportPackage(actor, id, body),
  200,
);
ep(R, "get", "/qti/jobs", TEACH, null, ({ actor }) => qti.jobs(actor));
/* INTG033 Common Cartridge */
ep(R, "post", "/courses/:id/cartridge/import", TEACH, zip, ({ actor, id, body }) =>
  cc.importCartridge(actor, id, buf(body.zipBase64), { dryRun: body.dryRun }),
);
ep(
  R,
  "post",
  "/courses/:id/cartridge/export",
  TEACH,
  null,
  ({ actor, id }) => cc.exportCartridge(actor, id),
  200,
);
ep(R, "get", "/cartridge/jobs", TEACH, null, ({ actor }) => cc.jobs(actor));
/* INTG028 standards tools */
ep(
  R,
  "post",
  "/learning-tools",
  ADMIN,
  z.object({
    name: z.string().max(100),
    standard: z.string().max(10),
    version: z.string().max(20).optional(),
    launchUrl: z.string().max(500),
    endpointUrl: z.string().max(500).optional(),
    authMode: z.string().max(20).optional(),
    courseIds: z.array(z.string().max(40)).max(200).optional(),
    notes: z.string().max(500).optional(),
  }),
  ({ actor, body }) => tools.register(actor, body),
);
ep(R, "get", "/learning-tools", ANY, null, ({ actor, q }) => tools.list(actor, q("courseId")));
ep(
  R,
  "get",
  "/learning-tools/conformance",
  [...ADMIN, "QA_OFFICER", "AUDITOR"],
  null,
  ({ actor }) => tools.conformance(actor),
);
ep(
  R,
  "put",
  "/learning-tools/:id/status",
  ADMIN,
  z.object({ status: z.enum(["active", "retired"]) }),
  ({ actor, id, body }) => tools.setStatus(actor, id, body.status),
);
ep(
  R,
  "post",
  "/learning-tools/:id/launch",
  ANY,
  z.object({
    courseId: z.string().max(40),
    ltiToolId: z.string().max(40).optional(),
    resourceLinkId: z.string().max(100).optional(),
  }),
  ({ actor, id, body }) => tools.launch(actor, id, body.courseId, body),
  200,
);
ep(R, "get", "/courses/:id/learning-tools/usage", TEACH, null, ({ actor, id, q }) =>
  tools.usage(actor, id, num(q("days"))),
);
/* INTG027 external assessment systems */
ep(
  R,
  "post",
  "/ext-assess/sources",
  ADMIN,
  z.object({ name: z.string().max(41) }),
  ({ actor, body }) => ext.createSource(actor, body.name),
);
ep(R, "get", "/ext-assess/sources", ANY, null, ({ actor }) => ext.sources(actor));
ep(
  R,
  "put",
  "/ext-assess/sources/:id/status",
  ADMIN,
  z.object({ status: z.enum(["active", "disabled"]) }),
  ({ actor, id, body }) => ext.setStatus(actor, id, body.status),
);
ep(
  R,
  "get",
  "/ext-assess/results",
  ["REGISTRAR", "EXAMINATION_OFFICER", "SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL"],
  null,
  ({ actor, q }) => ext.results(actor, { status: q("status"), sourceId: q("sourceId") }),
);
ep(
  R,
  "put",
  "/ext-assess/results/:id/review",
  ["REGISTRAR", "EXAMINATION_OFFICER", "SUPER_ADMIN"],
  z.object({ decision: z.enum(["approved", "rejected"]) }),
  ({ actor, id, body }) => ext.review(actor, id, body.decision),
);
/* INTG012 virtual ICT labs */
ep(
  R,
  "post",
  "/labs/providers",
  ADMIN,
  z.object({
    name: z.string().max(41),
    launchUrl: z.string().max(500),
    secretEnv: z.string().max(60),
  }),
  ({ actor, body }) => labs.registerProvider(actor, body),
);
ep(R, "get", "/labs/providers", ANY, null, ({ actor, q }) => labs.providers(actor, q("courseId")));
ep(
  R,
  "post",
  "/courses/:id/labs/launch",
  ["STUDENT", "TRAINER"],
  z.object({ providerId: z.string().max(40), labRef: z.string().max(100) }),
  ({ actor, id, body }) => labs.launch(actor, id, body.providerId, body.labRef),
  200,
);
ep(R, "put", "/labs/sessions/:id/end", ["STUDENT", "TRAINER"], null, ({ actor, id }) =>
  labs.end(actor, id),
);
ep(
  R,
  "get",
  "/courses/:id/labs/sessions",
  ["TRAINER", "SUPER_ADMIN", "ICT_ADMIN", "PROGRAMME_COORDINATOR"],
  null,
  ({ actor, id }) => labs.sessions(actor, id),
);

/* Public side. LTI keys and the OIDC authorisation step are public by design: the tool's browser carries no bearer token, so the single-use launch id in login_hint is the credential. */
const esc = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );
const rawOf = (req: any) =>
  Buffer.isBuffer(req.body) ? req.body.toString("utf8") : JSON.stringify(req.body ?? {});
const h = (req: any, k: string) => (req.headers[k] ? String(req.headers[k]) : undefined);
P.get("/lti/jwks", async (_req, res) => {
  try {
    res.json(await lti.jwks());
  } catch (e) {
    sendError(res, e);
  }
});
const auth = async (req: any, res: any) => {
  try {
    const q = {
      ...(req.query as Record<string, string>),
      ...(req.body && typeof req.body === "object" && !Buffer.isBuffer(req.body)
        ? (req.body as Record<string, string>)
        : {}),
    };
    const r = (await lti.authorize(q)) as { redirectUri: string; fields: Record<string, string> };
    res
      .set("Cache-Control", "no-store")
      .type("html")
      .send(
        `<!doctype html><html><body onload="document.forms[0].submit()"><form method="post" action="${esc(r.redirectUri)}">${Object.entries(
          r.fields,
        )
          .map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`)
          .join("")}<noscript><button>Continue</button></noscript></form></body></html>`,
      );
  } catch (e) {
    sendError(res, e);
  }
};
P.get("/lti/auth", auth);
P.post("/lti/auth", auth);
P.post("/ext-assess/results", async (req, res) => {
  try {
    res.json(
      await ext.ingest(rawOf(req), {
        source: h(req, "x-source"),
        timestamp: h(req, "x-timestamp"),
        signature: h(req, "x-signature"),
      }),
    );
  } catch (e) {
    sendError(res, e);
  }
});
P.post("/labs/callback", async (req, res) => {
  try {
    res.json(
      await labs.callback(rawOf(req), {
        provider: h(req, "x-provider"),
        timestamp: h(req, "x-timestamp"),
        signature: h(req, "x-signature"),
      }),
    );
  } catch (e) {
    sendError(res, e);
  }
});
P.post("/proctor/callback", async (req, res) => {
  try {
    res.json(
      await proctor.callback(rawOf(req), {
        timestamp: h(req, "x-timestamp"),
        signature: h(req, "x-signature"),
      }),
    );
  } catch (e) {
    sendError(res, e);
  }
});
