// B2 governance routes — /api/registry-b2-governance
import { Router } from "express";
import { z } from "zod/v3";
import { ep } from "./a33-route-kit.js";
import * as strategy from "../lib/gov-strategy-service.js";
import * as committee from "../lib/gov-committee-service.js";
import * as coi from "../lib/gov-coi-service.js";
import * as pack from "../lib/gov-board-pack-service.js";
import * as sec from "../lib/gov-security-exception-service.js";
import * as cap from "../lib/capability-matrix-service.js";
import { gateOverview, recentDenials } from "../lib/business-record-gate-service.js";
import { prisma } from "../lib/prisma.js";
import { dashboard as govDashboard } from "../lib/gov-analytics-service.js";

export const registryB2GovernanceRouter = Router();
const r = registryB2GovernanceRouter;
const BOARD = ["BOARD_MEMBER", "PRINCIPAL", "DEPUTY_PRINCIPAL", "SUPER_ADMIN"] as const;
const EXEC = ["PRINCIPAL", "DEPUTY_PRINCIPAL", "SUPER_ADMIN"] as const;
const SEC = ["ICT_ADMIN", "PRINCIPAL", "AUDITOR", "SUPER_ADMIN"] as const;
const iso = z.string().refine((v) => !Number.isNaN(Date.parse(v)), "Enter a valid date");

// BRD-003 objectives
ep(r, "get", "/objectives", [...BOARD, "AUDITOR", "QA_OFFICER", "REGISTRAR"], null, () =>
  strategy.list(),
);
ep(r, "get", "/objectives/:id", [...BOARD, "AUDITOR", "QA_OFFICER", "REGISTRAR"], null, ({ id }) =>
  strategy.detail(id),
);
ep(
  r,
  "post",
  "/objectives",
  EXEC,
  z.object({
    title: z.string().max(160),
    description: z.string().max(3000),
    perspective: z.string(),
    ownerId: z.string(),
    startDate: iso,
    targetDate: iso,
  }),
  ({ actor, body }) => strategy.create(actor, body),
);
ep(
  r,
  "post",
  "/objectives/:id/update",
  [...EXEC, "REGISTRAR", "QA_OFFICER", "FINANCE_OFFICER", "HR_OFFICER", "DEPARTMENT_HEAD"],
  z.object({ progress: z.number().int(), status: z.string(), note: z.string().max(1500) }),
  ({ actor, id, body }) => strategy.update(actor, id, body),
  200,
);
ep(r, "get", "/people", [...EXEC, "BOARD_MEMBER"], null, async ({ q }) => {
  const t = (q("q") ?? "").trim();
  if (t.length < 2) return [];
  const rows = await prisma.user.findMany({
    where: {
      isActive: true,
      role: { notIn: ["STUDENT", "APPLICANT", "ALUMNUS", "EMPLOYER", "OBSERVER"] },
      OR: [
        { email: { contains: t, mode: "insensitive" } },
        { staff: { fullName: { contains: t, mode: "insensitive" } } },
      ],
    },
    select: { id: true, email: true, role: true, staff: { select: { fullName: true } } },
    take: 20,
  });
  return rows.map((u) => ({
    id: u.id,
    name: u.staff?.fullName ?? u.email,
    email: u.email,
    role: u.role,
    department: null,
    title: null,
  }));
});

// BRD-015 / BRD-018 committees and attendance
ep(r, "get", "/committees", [...BOARD, "AUDITOR", "QA_OFFICER", "REGISTRAR"], null, () =>
  committee.committees(),
);
ep(
  r,
  "post",
  "/committees",
  EXEC,
  z.object({
    name: z.string().max(120),
    purpose: z.string().max(1000),
    responsibilities: z.array(z.string().max(300)).min(1).max(20),
    meetingLabel: z.string().max(60).optional(),
    quorumPercent: z.number().int(),
  }),
  ({ actor, body }) => committee.createCommittee(actor, body),
);
ep(
  r,
  "post",
  "/committees/:id/members",
  EXEC,
  z.object({
    userId: z.string(),
    role: z.string(),
    startDate: iso,
    endDate: iso.nullable().optional(),
  }),
  ({ actor, id, body }) => committee.addMember(actor, id, body),
);
ep(
  r,
  "post",
  "/committee-members/:id/end",
  EXEC,
  z.object({ endDate: iso }),
  ({ actor, id, body }) => committee.endMembership(actor, id, body.endDate),
  200,
);
ep(
  r,
  "get",
  "/my-committees",
  [...BOARD, "AUDITOR", "QA_OFFICER", "REGISTRAR"],
  null,
  ({ actor }) => committee.myCommittees(actor.id),
);
ep(
  r,
  "get",
  "/committees/:id/meetings",
  [...BOARD, "AUDITOR", "QA_OFFICER", "REGISTRAR"],
  null,
  ({ id }) => committee.meetingsFor(id),
);
ep(
  r,
  "get",
  "/committees/:id/meetings/:mid/attendance",
  [...BOARD, "AUDITOR", "QA_OFFICER", "REGISTRAR"],
  null,
  ({ req, id }) => committee.attendanceSheet(id, String(req.params.mid)),
);
ep(
  r,
  "post",
  "/committees/:id/meetings/:mid/attendance",
  EXEC,
  z.object({
    entries: z
      .array(
        z.object({
          userId: z.string(),
          status: z.string(),
          arrivedLate: z.boolean().optional(),
          note: z.string().max(300).optional(),
        }),
      )
      .min(1),
  }),
  ({ actor, req, id, body }) =>
    committee.recordAttendance(actor, id, String(req.params.mid), body.entries),
  200,
);
ep(r, "get", "/committees/:id/absence-watch", [...BOARD, "AUDITOR"], null, ({ id }) =>
  committee.absenceWatch(id),
);

// BRD-012 conflict of interest
ep(r, "get", "/coi/mine", [...BOARD, "AUDITOR", "QA_OFFICER"], null, ({ actor }) =>
  coi.mine(actor.id),
);
ep(
  r,
  "post",
  "/coi",
  [...BOARD, "AUDITOR", "QA_OFFICER"],
  z.object({
    scope: z.string(),
    meetingId: z.string().nullable().optional(),
    hasInterest: z.boolean(),
    entityName: z.string().max(160).optional(),
    nature: z.string().max(200).optional(),
    detail: z.string().max(1500).optional(),
  }),
  ({ actor, body }) => coi.declare(actor, body),
);
ep(
  r,
  "get",
  "/coi/register",
  ["BOARD_MEMBER", "PRINCIPAL", "AUDITOR", "SUPER_ADMIN"],
  null,
  ({ actor, q }) => coi.register(actor, q("status")),
);
ep(
  r,
  "post",
  "/coi/:id/review",
  ["BOARD_MEMBER", "PRINCIPAL", "AUDITOR", "SUPER_ADMIN"],
  z.object({ cleared: z.boolean(), plan: z.string().max(1000) }),
  ({ actor, id, body }) => coi.review(actor, id, body),
  200,
);
ep(r, "get", "/meetings/:id/recusals", [...BOARD, "AUDITOR"], null, ({ id }) =>
  coi.recusalsFor(id),
);
ep(r, "get", "/meeting-options", [...BOARD, "AUDITOR", "QA_OFFICER"], null, () =>
  prisma.meeting.findMany({
    orderBy: { scheduledAt: "desc" },
    take: 40,
    select: { id: true, title: true, committee: true, scheduledAt: true, status: true },
  }),
);

// BRD-002 packs and BRD-020 access history
ep(r, "get", "/packs", BOARD, null, ({ actor }) => pack.packs(actor));
ep(
  r,
  "post",
  "/packs",
  EXEC,
  z.object({ title: z.string().max(160), meetingId: z.string().nullable().optional() }),
  ({ actor, body }) => pack.createPack(actor, body),
);
ep(
  r,
  "post",
  "/packs/:id/items",
  EXEC,
  z.object({
    kind: z.string(),
    title: z.string().max(160),
    fileUrl: z.string().max(500),
    confidential: z.boolean().optional(),
  }),
  ({ actor, id, body }) => pack.addItem(actor, id, body),
);
ep(
  r,
  "post",
  "/pack-items/:id/remove",
  EXEC,
  null,
  ({ actor, id }) => pack.removeItem(actor, id),
  200,
);
ep(r, "post", "/packs/:id/publish", EXEC, null, ({ actor, id }) => pack.publish(actor, id), 200);
ep(
  r,
  "post",
  "/packs/:id/withdraw",
  EXEC,
  z.object({ reason: z.string().max(400) }),
  ({ actor, id, body }) => pack.withdraw(actor, id, body.reason),
  200,
);
ep(r, "get", "/library", BOARD, null, ({ actor }) => pack.library(actor));
ep(r, "get", "/packs/:id/open", BOARD, null, ({ actor, id }) => pack.open(actor, id));
ep(
  r,
  "post",
  "/pack-items/:id/download",
  BOARD,
  null,
  ({ actor, id }) => pack.download(actor, id),
  200,
);
ep(r, "get", "/packs/:id/access", EXEC, null, ({ actor, id }) => pack.accessHistory(actor, id));

// DIR-027 capability matrix
ep(r, "get", "/capabilities", [...EXEC, "AUDITOR"], null, () => cap.matrix());
ep(r, "get", "/capabilities/mine", [], null, ({ actor }) => cap.myCapabilities(actor));
ep(r, "get", "/capabilities/history", [...EXEC, "AUDITOR"], null, ({ q }) =>
  cap.history(q("capability")),
);
ep(
  r,
  "post",
  "/capabilities",
  ["PRINCIPAL", "SUPER_ADMIN"],
  z.object({
    role: z.string(),
    capability: z.string(),
    granted: z.boolean(),
    reason: z.string().max(400),
  }),
  ({ actor, body }) => cap.setGrant(actor, body),
);

// ROOT-017 security exceptions
ep(r, "get", "/security-exceptions", SEC, null, ({ actor, q }) => sec.list(actor, q("status")));
ep(
  r,
  "post",
  "/security-exceptions",
  ["ICT_ADMIN", "PRINCIPAL", "SUPER_ADMIN"],
  z.object({
    title: z.string().max(160),
    controlAffected: z.string().max(160),
    riskLevel: z.string(),
    justification: z.string().max(3000),
    compensatingControls: z.string().max(3000),
  }),
  ({ actor, body }) => sec.request(actor, body),
);
ep(
  r,
  "post",
  "/security-exceptions/:id/approve",
  ["PRINCIPAL", "SUPER_ADMIN"],
  z.object({ expiresAt: iso, note: z.string().max(600) }),
  ({ actor, id, body }) => sec.approve(actor, id, body),
  200,
);
ep(
  r,
  "post",
  "/security-exceptions/:id/reject",
  ["PRINCIPAL", "SUPER_ADMIN"],
  z.object({ note: z.string().max(600) }),
  ({ actor, id, body }) => sec.reject(actor, id, body.note),
  200,
);
ep(
  r,
  "post",
  "/security-exceptions/:id/revoke",
  ["ICT_ADMIN", "PRINCIPAL", "SUPER_ADMIN"],
  z.object({ reason: z.string().max(400) }),
  ({ actor, id, body }) => sec.revoke(actor, id, body.reason),
  200,
);
ep(
  r,
  "post",
  "/security-exceptions/:id/close",
  ["ICT_ADMIN", "PRINCIPAL", "SUPER_ADMIN"],
  null,
  ({ actor, id }) => sec.close(actor, id),
  200,
);
ep(
  r,
  "post",
  "/security-exceptions/expire-due",
  ["ICT_ADMIN", "PRINCIPAL", "SUPER_ADMIN"],
  null,
  async () => ({ expired: await sec.expireDue() }),
  200,
);

// ROOT-026 record-access gate overview
ep(r, "get", "/record-gate", ["ICT_ADMIN", "PRINCIPAL", "AUDITOR", "SUPER_ADMIN"], null, () =>
  gateOverview(),
);
ep(
  r,
  "get",
  "/record-gate/denials",
  ["ICT_ADMIN", "PRINCIPAL", "AUDITOR", "SUPER_ADMIN"],
  null,
  () => recentDenials(),
);

// BRD-003/012/015/020, DIR-027 — governance dashboard feed
ep(r, "get", "/dashboard", [...EXEC, "AUDITOR", "BOARD_MEMBER"], null, () => govDashboard());
