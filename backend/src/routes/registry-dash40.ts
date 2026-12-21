// A40 DASH — mounted at /api/registry-dash40. One endpoint per role dashboard (each its own service), the guardian summary and saved layouts.
import { Router } from "express";
import { z } from "zod/v3";
import { ep } from "./a33-route-kit.js";
import * as coordinator from "../lib/academic-coordinator-dashboard-service.js";
import * as courseManager from "../lib/course-manager-dashboard-service.js";
import * as examOfficer from "../lib/examination-officer-dashboard-service.js";
import * as assessor from "../lib/assessor-dashboard-service.js";
import * as externalExaminer from "../lib/external-examiner-dashboard-service.js";
import * as learningSupport from "../lib/learning-support-dashboard-service.js";
import * as guardian from "../lib/guardian-sponsor-summary-service.js";
import * as layouts from "../lib/dashboard-layout-service.js";
export const registryDash40Router = Router();
/* DASH004 */ ep(registryDash40Router, "get", "/academic-coordinator", [], null, ({ actor }) =>
  coordinator.summary(actor),
);
/* DASH005 */ ep(registryDash40Router, "get", "/course-manager", [], null, ({ actor }) =>
  courseManager.summary(actor),
);
/* DASH006 */ ep(registryDash40Router, "get", "/examination-officer", [], null, ({ actor }) =>
  examOfficer.summary(actor),
);
/* DASH007 */ ep(registryDash40Router, "get", "/assessor", [], null, ({ actor }) =>
  assessor.summary(actor),
);
/* DASH008 */ ep(registryDash40Router, "get", "/external-examiner", [], null, ({ actor }) =>
  externalExaminer.summary(actor),
);
/* DASH009 */ ep(registryDash40Router, "get", "/learning-support", [], null, ({ actor }) =>
  learningSupport.summary(actor),
);
/* DASH011 */ ep(registryDash40Router, "get", "/guardian-summary", [], null, ({ actor }) =>
  guardian.summary(actor.id),
);
/* DASH028 */
const place = z.object({
  widget: z.string(),
  col: z.number().int(),
  row: z.number().int(),
  w: z.number().int(),
  h: z.number().int(),
  hidden: z.boolean().optional(),
});
ep(registryDash40Router, "get", "/layout", [], null, ({ actor }) => layouts.resolve(actor));
ep(
  registryDash40Router,
  "post",
  "/layout",
  [],
  z.object({ layout: z.array(place), name: z.string().optional() }),
  ({ actor, body }) => layouts.saveMine(actor, body.layout, body.name),
  200,
);
ep(
  registryDash40Router,
  "post",
  "/layout/reset",
  [],
  null,
  ({ actor }) => layouts.resetMine(actor),
  200,
);
ep(
  registryDash40Router,
  "post",
  "/layout/role-default",
  [],
  z.object({ role: z.string(), layout: z.array(place) }),
  ({ actor, body }) => layouts.setRoleDefault(actor, body.role, body.layout),
  200,
);
