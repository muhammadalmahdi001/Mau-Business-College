// A37 DATA — mounted at /api/registry-data37. Thin wrappers over the DATA services (the import itself still runs through POST /api/data-import).
import { Router } from "express";
import { z } from "zod/v3";
import { ep } from "./a33-route-kit.js";
import { ENTITIES, mayImport } from "../lib/data-import-rules.js";
import { describe as describeSession, failedRowsCsv } from "../lib/partial-import-service.js";
import {
  rollback as rollbackImport,
  status as rollbackStatus,
} from "../lib/import-rollback-service.js";
import {
  decide as decideImport,
  mine as myImports,
  pending as pendingImports,
  SWITCH,
} from "../lib/import-approval-service.js";
import {
  history as validationHistory,
  run as runValidation,
} from "../lib/migration-validation-service.js";
import {
  history as reconcileHistory,
  run as runReconciliation,
} from "../lib/migration-reconciliation-service.js";
import { setSetting, fail } from "../lib/a35-kit.js";
export const registryData37Router = Router();
/* DATA002–DATA012: which entities this role may import and what columns each takes */
ep(registryData37Router, "get", "/entities", [], null, ({ actor }) =>
  Object.entries(ENTITIES)
    .filter(([k]) => mayImport(actor.role, k as never))
    .map(([k, v]) => ({
      entity: k,
      label: v.label,
      columns: v.columns.map((c) => ({
        name: c.name,
        required: c.required,
        example: c.example,
        help: c.help,
      })),
    })),
);
/* DATA019 */
ep(registryData37Router, "get", "/sessions/:id", [], null, async ({ actor, id }) => {
  const d = await describeSession(id);
  if (!mayImport(actor.role, d.entity as never))
    return fail(403, "Your role cannot see this import.");
  return d;
});
ep(
  registryData37Router,
  "get",
  "/sessions/:id/resume.csv",
  [],
  null,
  async ({ actor, id, res }) => {
    const d = await describeSession(id);
    if (!mayImport(actor.role, d.entity as never))
      return fail(403, "Your role cannot see this import.");
    const { csv } = await failedRowsCsv(actor, id);
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="rows-to-fix-${id}.csv"`);
    res.status(200).send(csv);
    return undefined;
  },
);
/* DATA020 */
ep(registryData37Router, "get", "/sessions/:id/rollback-status", [], null, ({ actor, id }) =>
  rollbackStatus(actor, id),
);
ep(
  registryData37Router,
  "post",
  "/sessions/:id/rollback",
  [],
  null,
  ({ actor, id }) => rollbackImport(actor, id),
  200,
);
/* DATA021 */
ep(registryData37Router, "get", "/approvals/pending", [], null, ({ actor }) =>
  pendingImports(actor),
);
ep(registryData37Router, "get", "/approvals/mine", [], null, ({ actor }) => myImports(actor));
ep(
  registryData37Router,
  "post",
  "/approvals/:id/decide",
  [],
  z.object({ approve: z.boolean(), note: z.string().default("") }),
  ({ actor, id, body }) => decideImport(actor, id, body.approve, body.note),
  200,
);
ep(
  registryData37Router,
  "post",
  "/approvals/switch",
  ["SUPER_ADMIN", "ICT_ADMIN"],
  z.object({ on: z.boolean() }),
  ({ actor, body }) => setSetting(SWITCH, body.on, actor.id),
  200,
);
/* DATA034 / DATA035 */
ep(
  registryData37Router,
  "post",
  "/migration/validate",
  [],
  z.object({ sourceLabel: z.string().min(2), sourceCounts: z.record(z.number().int().min(0)) }),
  ({ actor, body }) => runValidation(actor, body.sourceLabel, body.sourceCounts),
  200,
);
ep(registryData37Router, "get", "/migration/validations", [], null, ({ actor }) =>
  validationHistory(actor),
);
ep(
  registryData37Router,
  "post",
  "/migration/reconcile",
  [],
  z.object({ sourceLabel: z.string().min(2), extracts: z.record(z.array(z.record(z.unknown()))) }),
  ({ actor, body }) => runReconciliation(actor, body.sourceLabel, body.extracts),
  200,
);
ep(registryData37Router, "get", "/migration/reconciliations", [], null, ({ actor }) =>
  reconcileHistory(actor),
);
