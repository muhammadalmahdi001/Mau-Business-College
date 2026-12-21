// A41 ANA — mounted at /api/registry-ana41. Discussion participation, lesson engagement, learning-path completion, progression, intervention outcomes, data-quality validation, calculation documentation and retention controls. Report endpoints return JSON, or a download with ?format=csv|pdf|xlsx.
import { Router } from "express";
import { z } from "zod/v3";
import { ep } from "./a33-route-kit.js";
import { sendTable } from "../lib/a41-kit.js";
import * as participation from "../lib/discussion-participation-analytics-service.js";
import * as engagement from "../lib/video-engagement-analytics-service.js";
import * as paths from "../lib/learning-path-completion-report-service.js";
import * as progression from "../lib/student-progression-report-service.js";
import * as interventions from "../lib/intervention-outcome-tracking-service.js";
import * as quality from "../lib/analytics-data-quality-validation-service.js";
import * as docs from "../lib/analytics-calculation-documentation-service.js";
import * as retention from "../lib/analytics-retention-control-service.js";
export const registryAna41Router = Router();
const n = (v?: string) => (v ? Number(v) : undefined);
/* ANA009 */
ep(registryAna41Router, "get", "/participation/:id", [], null, async ({ actor, id, q, res }) => {
  if (q("format")) {
    await sendTable(res, await participation.asTable(actor, id, n(q("days")) ?? 30), q("format"));
    return;
  }
  return participation.report(actor, id, n(q("days")) ?? 30);
});
/* ANA011 */
ep(registryAna41Router, "get", "/engagement/:id", [], null, async ({ actor, id, q, res }) => {
  if (q("format")) {
    await sendTable(
      res,
      await engagement.asTable(actor, id, q("videoOnly") === "true"),
      q("format"),
    );
    return;
  }
  return engagement.report(actor, id, { videoOnly: q("videoOnly") === "true" });
});
/* ANA024 */
ep(registryAna41Router, "get", "/paths", [], null, ({ actor }) => paths.paths(actor));
ep(registryAna41Router, "get", "/paths/:id/completion", [], null, async ({ actor, id, q, res }) => {
  if (q("format")) {
    await sendTable(res, await paths.asTable(actor, id), q("format"));
    return;
  }
  return paths.report(actor, id);
});
/* ANA026 */
ep(registryAna41Router, "get", "/progression", [], null, async ({ actor, q, res }) => {
  const o = { programmeId: q("programmeId"), intake: q("intake"), band: q("band") };
  if (q("format")) {
    await sendTable(res, await progression.asTable(actor, o), q("format"));
    return;
  }
  return progression.report(actor, o);
});
/* ANA028 */
ep(registryAna41Router, "get", "/interventions", [], null, async ({ actor, q, res }) => {
  const o = { courseId: q("courseId"), days: n(q("days")) };
  if (q("format")) {
    await sendTable(res, await interventions.asTable(actor, o), q("format"));
    return;
  }
  return interventions.report(actor, o);
});
/* ANA037 */
ep(registryAna41Router, "post", "/quality/run", [], null, ({ actor }) => quality.run(actor), 200);
ep(registryAna41Router, "get", "/quality/latest", [], null, async ({ actor, q, res }) => {
  if (q("format")) {
    await sendTable(res, await quality.asTable(actor), q("format"));
    return;
  }
  return quality.latest(actor);
});
ep(registryAna41Router, "get", "/quality/history", [], null, ({ actor }) => quality.history(actor));
ep(
  registryAna41Router,
  "get",
  "/quality/banner",
  [],
  null,
  async () => (await quality.banner()) ?? { reliable: true, stale: false, issues: [] },
);
/* ANA038 */
ep(registryAna41Router, "get", "/docs", [], null, async ({ actor, q }) =>
  docs.catalogue(actor, q("feature")),
);
ep(registryAna41Router, "get", "/docs/:id", [], null, async ({ actor, id }) => docs.one(actor, id));
ep(registryAna41Router, "get", "/docs/:id/explain", [], null, ({ actor, id, q }) =>
  docs.explain(actor, id, q("courseId") ?? ""),
);
/* ANA044 */
ep(registryAna41Router, "get", "/retention", [], null, ({ actor }) => retention.view(actor));
ep(
  registryAna41Router,
  "post",
  "/retention",
  [],
  z.object({ changes: z.record(z.number().int()) }),
  ({ actor, body }) => retention.setPolicy(actor, body.changes),
  200,
);
ep(
  registryAna41Router,
  "post",
  "/retention/run",
  [],
  z.object({ dryRun: z.boolean().optional() }),
  ({ actor, body }) => retention.run(actor, body),
  200,
);
ep(registryAna41Router, "get", "/retention/history", [], null, ({ actor }) =>
  retention.history(actor),
);
