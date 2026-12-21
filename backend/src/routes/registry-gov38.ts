// A38 GOV — mounted at /api/registry-gov38. Data governance: asset register, ownership, stewardship, quality, lineage, archival, holds, disposal, exports, sharing approvals, processors, reconciliation,
// dictionary, ownership transfer, governance audit trail.
import { Router } from "express";
import { z } from "zod/v3";
import { ep, date } from "./a33-route-kit.js";
import * as assets from "../lib/data-asset-register-service.js";
import * as owners from "../lib/data-ownership-service.js";
import * as stewards from "../lib/data-steward-service.js";
import * as rules from "../lib/data-quality-rule-service.js";
import * as validation from "../lib/data-validation-report-service.js";
import * as lineage from "../lib/data-lineage-service.js";
import * as archival from "../lib/archival-workflow-service.js";
import * as holds from "../lib/record-legal-hold-service.js";
import * as disposal from "../lib/secure-disposal-service.js";
import * as exports_ from "../lib/export-authorization-service.js";
import * as sharing from "../lib/data-sharing-approval-service.js";
import * as processors from "../lib/processor-governance-service.js";
import * as reconcile from "../lib/data-reconciliation-service.js";
import * as dictionary from "../lib/data-dictionary-service.js";
import * as transfer from "../lib/ownership-transfer-service.js";
import * as trail from "../lib/governance-audit-trail-service.js";
export const registryGov38Router = Router();
const R = registryGov38Router,
  strs = z.array(z.string().max(120)).max(200);
ep(registryGov38Router, "get", "/assets", [], null, ({ actor, q }) =>
  assets.list(actor, q("domain")),
);
ep(
  registryGov38Router,
  "post",
  "/assets",
  [],
  z.object({
    name: z.string(),
    domain: z.string(),
    classification: z.string(),
    description: z.string(),
    system: z.string().optional(),
  }),
  ({ actor, body }) => assets.save(actor, body),
  200,
);
ep(registryGov38Router, "post", "/assets/seed", [], null, ({ actor }) => assets.seed(actor), 200);
ep(registryGov38Router, "get", "/assets/summary", [], null, ({ actor }) => assets.summary(actor));
ep(
  registryGov38Router,
  "post",
  "/assets/:id/owner",
  [],
  z.object({ userId: z.string() }),
  ({ actor, id, body }) => owners.assign(actor, id, body.userId),
);
ep(
  registryGov38Router,
  "post",
  "/assets/:id/owner/transfer",
  [],
  z.object({ userId: z.string() }),
  ({ actor, id, body }) => owners.transfer(actor, id, body.userId),
);
ep(registryGov38Router, "get", "/assets-unowned", [], null, ({ actor }) => owners.unowned(actor));
ep(registryGov38Router, "get", "/owners/mine", [], null, ({ actor }) => owners.mine(actor.id));
ep(
  registryGov38Router,
  "post",
  "/assets/:id/steward",
  [],
  z.object({ userId: z.string() }),
  ({ actor, id, body }) => stewards.assign(actor, id, body.userId),
);
ep(
  registryGov38Router,
  "post",
  "/stewardships/:id/release",
  [],
  null,
  ({ actor, id }) => stewards.release(actor, id),
  200,
);
ep(registryGov38Router, "get", "/stewards/mine", [], null, ({ actor }) =>
  stewards.myAssets(actor.id),
);
ep(registryGov38Router, "get", "/quality/rules", [], null, ({ actor, q }) =>
  rules.list(actor, q("entity")),
);
ep(registryGov38Router, "get", "/quality/catalogue", [], null, async () => rules.catalogue());
ep(
  registryGov38Router,
  "post",
  "/quality/rules",
  [],
  z.object({
    code: z.string(),
    entity: z.string(),
    field: z.string().optional(),
    kind: z.string(),
    params: z.record(z.unknown()).optional(),
    severity: z.string().optional(),
    enabled: z.boolean().optional(),
  }),
  ({ actor, body }) => rules.save(actor, body),
  200,
);
ep(
  registryGov38Router,
  "post",
  "/quality/rules/:id/toggle",
  [],
  z.object({ enabled: z.boolean() }),
  ({ actor, id, body }) => rules.toggle(actor, id, body.enabled),
  200,
);
ep(registryGov38Router, "delete", "/quality/rules/:id", [], null, ({ actor, id }) =>
  rules.remove(actor, id),
);
ep(
  registryGov38Router,
  "post",
  "/validation/run",
  [],
  z.object({ entity: z.string() }),
  ({ actor, body }) => validation.run(actor, body.entity),
);
ep(registryGov38Router, "get", "/validation/history", [], null, ({ actor, q }) =>
  validation.history(actor, q("entity")),
);
ep(registryGov38Router, "get", "/validation/trend", [], null, ({ actor, q }) =>
  validation.trend(actor, q("entity") ?? ""),
);
ep(
  registryGov38Router,
  "post",
  "/lineage",
  [],
  z.object({
    fromAsset: z.string(),
    toAsset: z.string(),
    via: z.string(),
    transformation: z.string(),
  }),
  ({ actor, body }) => lineage.addEdge(actor, body),
);
ep(registryGov38Router, "get", "/lineage", [], null, ({ actor }) => lineage.edges(actor));
ep(registryGov38Router, "get", "/lineage/:id/trace", [], null, ({ actor, id, q }) =>
  lineage.trace(actor, id, q("direction") === "up" ? "up" : "down"),
);
ep(registryGov38Router, "delete", "/lineage/:id", [], null, ({ actor, id }) =>
  lineage.removeEdge(actor, id),
);
ep(
  registryGov38Router,
  "post",
  "/archival",
  [],
  z.object({ recordClass: z.string(), ids: strs, retainYears: z.number().int() }),
  ({ actor, body }) => archival.request(actor, body.recordClass, body.ids, body.retainYears),
);
ep(registryGov38Router, "get", "/archival", [], null, ({ actor }) => archival.list(actor));
ep(
  registryGov38Router,
  "post",
  "/archival/:id/decide",
  [],
  z.object({ approve: z.boolean() }),
  ({ actor, id, body }) => archival.decide(actor, id, body.approve),
  200,
);
ep(
  registryGov38Router,
  "post",
  "/archival/:id/run",
  [],
  null,
  ({ actor, id }) => archival.run(actor, id),
  200,
);
ep(
  registryGov38Router,
  "post",
  "/holds",
  [],
  z.object({
    recordClass: z.string(),
    recordId: z.string(),
    reference: z.string(),
    reason: z.string(),
  }),
  ({ actor, body }) => holds.place(actor, body),
);
ep(registryGov38Router, "get", "/holds", [], null, ({ actor }) => holds.active(actor));
ep(registryGov38Router, "get", "/holds/record", [], null, ({ actor, q }) =>
  holds.forRecord(actor, q("recordClass") ?? "", q("recordId") ?? ""),
);
ep(
  registryGov38Router,
  "post",
  "/holds/:id/release",
  [],
  z.object({ note: z.string() }),
  ({ actor, id, body }) => holds.release(actor, id, body.note),
  200,
);
ep(registryGov38Router, "get", "/disposal/due", [], null, ({ actor }) => disposal.due(actor));
ep(registryGov38Router, "get", "/disposal", [], null, ({ actor }) => disposal.certificates(actor));
ep(
  registryGov38Router,
  "post",
  "/disposal",
  [],
  z.object({ recordClass: z.string(), method: z.string() }),
  ({ actor, body }) => disposal.request(actor, body.recordClass, body.method),
);
ep(
  registryGov38Router,
  "post",
  "/disposal/:id/execute",
  [],
  null,
  ({ actor, id }) => disposal.execute(actor, id),
  200,
);
ep(
  registryGov38Router,
  "post",
  "/disposal/:id/cancel",
  [],
  null,
  ({ actor, id }) => disposal.cancel(actor, id),
  200,
);
ep(
  registryGov38Router,
  "post",
  "/exports",
  [],
  z.object({ dataset: z.string(), purpose: z.string(), fields: strs.optional() }),
  ({ actor, body }) => exports_.request(actor, body.dataset, body.purpose, body.fields),
);
ep(registryGov38Router, "get", "/exports", [], null, ({ actor }) => exports_.mine(actor));
ep(registryGov38Router, "get", "/exports/queue", [], null, ({ actor }) => exports_.queue(actor));
ep(
  registryGov38Router,
  "post",
  "/exports/:id/decide",
  [],
  z.object({ approve: z.boolean() }),
  ({ actor, id, body }) => exports_.decide(actor, id, body.approve),
  200,
);
ep(
  registryGov38Router,
  "post",
  "/exports/:id/run",
  [],
  null,
  ({ actor, id }) => exports_.run(actor, id),
  200,
);
ep(
  registryGov38Router,
  "post",
  "/sharing-approvals",
  [],
  z.object({
    recipient: z.string(),
    dataset: z.string(),
    purpose: z.string(),
    basis: z.string(),
    agreementRef: z.string().optional(),
  }),
  ({ actor, body }) => sharing.request(actor, body),
);
ep(registryGov38Router, "get", "/sharing-approvals", [], null, ({ actor, q }) =>
  sharing.list(actor, q("status")),
);
ep(registryGov38Router, "get", "/sharing-approvals/expiring", [], null, ({ actor }) =>
  sharing.expiring(actor),
);
ep(
  registryGov38Router,
  "post",
  "/sharing-approvals/:id/decide",
  [],
  z.object({ approve: z.boolean(), days: z.number().int().optional() }),
  ({ actor, id, body }) => sharing.decide(actor, id, body.approve, body.days),
  200,
);
ep(
  registryGov38Router,
  "post",
  "/sharing-approvals/:id/revoke",
  [],
  z.object({ reason: z.string() }),
  ({ actor, id, body }) => sharing.revoke(actor, id, body.reason),
  200,
);
ep(
  registryGov38Router,
  "post",
  "/processor-links",
  [],
  z.object({ processorId: z.string(), assetId: z.string(), note: z.string().optional() }),
  ({ actor, body }) => processors.link(actor, body.processorId, body.assetId, body.note),
  200,
);
ep(
  registryGov38Router,
  "post",
  "/processor-links/remove",
  [],
  z.object({ processorId: z.string(), assetId: z.string() }),
  ({ actor, body }) => processors.unlink(actor, body.processorId, body.assetId),
  200,
);
ep(registryGov38Router, "get", "/processor-map", [], null, ({ actor }) => processors.map(actor));
ep(registryGov38Router, "get", "/processor-gaps", [], null, ({ actor }) => processors.gaps(actor));
ep(registryGov38Router, "get", "/assets/:id/holders", [], null, ({ actor, id }) =>
  processors.holders(actor, id),
);
ep(registryGov38Router, "get", "/reconciliation/latest", [], null, ({ actor }) =>
  reconcile.latest(actor),
);
ep(registryGov38Router, "get", "/reconciliation/history", [], null, ({ actor, q }) =>
  reconcile.history(actor, q("kind")),
);
ep(
  registryGov38Router,
  "post",
  "/reconciliation/run",
  [],
  z.object({ kind: z.string() }),
  ({ actor, body }) => reconcile.run(actor, body.kind),
);
ep(registryGov38Router, "get", "/dictionary", [], null, ({ actor, q }) =>
  dictionary.dictionary(actor, q("model")),
);
ep(registryGov38Router, "get", "/dictionary/coverage", [], null, ({ actor }) =>
  dictionary.coverage(actor),
);
ep(
  registryGov38Router,
  "post",
  "/ownership-transfer/preview",
  [],
  z.object({ fromUserId: z.string() }),
  ({ actor, body }) => transfer.preview(actor, body.fromUserId),
  200,
);
ep(
  registryGov38Router,
  "post",
  "/ownership-transfer",
  [],
  z.object({ fromUserId: z.string(), toUserId: z.string(), classes: strs, reason: z.string() }),
  ({ actor, body }) =>
    transfer.transfer(actor, body.fromUserId, body.toUserId, body.classes, body.reason),
);
ep(registryGov38Router, "get", "/ownership-transfer", [], null, ({ actor }) =>
  transfer.history(actor),
);
ep(registryGov38Router, "get", "/audit-trail", [], null, ({ actor, q }) =>
  trail.trail(actor, {
    userId: q("userId"),
    action: q("action"),
    from: q("from") ? new Date(q("from")!) : undefined,
    to: q("to") ? new Date(q("to")!) : undefined,
  }),
);
ep(registryGov38Router, "get", "/audit-trail/summary", [], null, ({ actor, q }) =>
  trail.summary(actor, Number(q("days") ?? 30)),
);
ep(registryGov38Router, "get", "/audit-trail/integrity", [], null, ({ actor }) =>
  trail.integrity(actor),
);
void date;
