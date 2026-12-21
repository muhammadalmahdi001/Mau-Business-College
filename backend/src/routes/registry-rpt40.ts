// A40 RPT — mounted at /api/registry-rpt40. Report catalogue, run, downloads (PDF / XLSX / CSV), periods, filters, permissions, calculation notes, versions, access log and failures.
import { Router } from "express";
import { z } from "zod/v3";
import { ep, date } from "./a33-route-kit.js";
import * as hub from "../lib/report-hub-service.js";
import * as periods from "../lib/report-period-service.js";
import * as filters from "../lib/report-filter-service.js";
import * as perms from "../lib/report-distribution-permission-service.js";
import * as calc from "../lib/report-calculation-doc-service.js";
import * as versions from "../lib/report-version-history-service.js";
import * as accessLog from "../lib/report-access-log-service.js";
import * as failures from "../lib/report-generation-failure-service.js";
export const registryRpt40Router = Router();
const filter = z.object({
  field: z.string(),
  op: z.enum(["eq", "neq", "in", "contains", "gte", "lte", "between"]),
  value: z.unknown(),
});
const runBody = z.object({ period: z.string().optional(), filters: z.array(filter).optional() });
ep(registryRpt40Router, "get", "/catalogue", [], null, async () => hub.catalogue());
ep(
  registryRpt40Router,
  "post",
  "/run/:id",
  [],
  runBody,
  ({ actor, id, body }) => hub.run(actor, id, body as never),
  200,
);
ep(
  registryRpt40Router,
  "post",
  "/download/:id",
  [],
  runBody.extend({ format: z.enum(["pdf", "xlsx", "csv"]) }),
  async ({ actor, id, body, res }) => {
    const d = (await hub.download(actor, id, body.format, body as never)) as {
      filename: string;
      contentType: string;
      buffer: Buffer;
    };
    res.setHeader("Content-Type", d.contentType);
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${d.filename.replace(/[^\w.-]/g, "_")}"`,
    );
    res.status(200).send(d.buffer);
  },
  200,
);
/* RPT027 */
ep(registryRpt40Router, "get", "/periods", [], null, async () => ({
  presets: periods.presets(),
  custom: await periods.list(),
  current: await periods.current(),
}));
ep(
  registryRpt40Router,
  "post",
  "/periods",
  [],
  z.object({
    code: z.string(),
    label: z.string(),
    startsOn: date,
    endsOn: date,
    isCurrent: z.boolean().optional(),
  }),
  ({ actor, body }) => periods.create(actor, body),
);
ep(
  registryRpt40Router,
  "post",
  "/periods/:id/remove",
  [],
  null,
  ({ actor, id }) => periods.remove(actor, id),
  200,
);
/* RPT028 */
ep(registryRpt40Router, "get", "/filters/operators", [], null, async () => filters.OPERATORS);
/* RPT030 */
ep(registryRpt40Router, "get", "/permissions", [], null, ({ actor }) => perms.matrix(actor));
ep(
  registryRpt40Router,
  "post",
  "/permissions",
  [],
  z.object({
    key: z.string(),
    role: z.string(),
    canView: z.boolean(),
    canExport: z.boolean(),
    canEmail: z.boolean(),
  }),
  ({ actor, body }) => perms.setRule(actor, body.key, body.role, body),
  200,
);
ep(
  registryRpt40Router,
  "post",
  "/permissions/remove",
  [],
  z.object({ key: z.string(), role: z.string() }),
  ({ actor, body }) => perms.removeRule(actor, body.key, body.role),
  200,
);
ep(
  registryRpt40Router,
  "post",
  "/permissions/recipients",
  [],
  z.object({ key: z.string(), emails: z.array(z.string()) }),
  ({ actor, body }) => perms.checkRecipients(actor, body.key, body.emails),
  200,
);
/* RPT035 */
ep(registryRpt40Router, "get", "/calculation", [], null, () => calc.all());
ep(registryRpt40Router, "get", "/calculation/:id", [], null, ({ id }) => calc.get(id));
ep(
  registryRpt40Router,
  "post",
  "/calculation/:id",
  [],
  z.object({ formula: z.string(), sources: z.array(z.string()) }),
  ({ actor, id, body }) => calc.save(actor, id, body.formula, body.sources),
  200,
);
/* RPT036 */
ep(registryRpt40Router, "get", "/versions/:id", [], null, ({ actor, id }) =>
  versions.list(actor, id),
);
ep(registryRpt40Router, "get", "/versions/:id/compare", [], null, ({ actor, id, q }) =>
  versions.compare(actor, id, Number(q("a")), Number(q("b"))),
);
/* RPT037 */
ep(registryRpt40Router, "get", "/access-log", [], null, ({ actor, q }) =>
  accessLog.read(actor, {
    key: q("key"),
    userId: q("userId"),
    days: q("days") ? Number(q("days")) : undefined,
  }),
);
ep(registryRpt40Router, "get", "/access-log/alerts", [], null, ({ actor }) =>
  accessLog.alerts(actor),
);
/* RPT040 */
ep(registryRpt40Router, "get", "/runs/failures", [], null, ({ actor }) => failures.failures(actor));
ep(registryRpt40Router, "get", "/runs/:id", [], null, ({ actor, id }) =>
  failures.status(actor, id),
);
