import { Router } from "express";
import { z } from "zod/v3";
import { prisma } from "../lib/prisma.js";
import { firstOrder, nextOrder, parseSettings } from "../lib/workflow-config-rules.js"; // A31 EXTN016
import { requireAuth, requireRole, AuthedRequest } from "../middleware/auth.js";
import {
  act as engineAct,
  mineToAct as engineMineToAct,
  startInstance as engineStart,
} from "../lib/wf-act-service.js"; // B2 — single decision path
import { checkStageInputs } from "../lib/wf-versioning-service.js";
import { sendError } from "./a33-route-kit.js";
import { workflowEngineRouter } from "./workflow-engine.js"; // B2 — engine extensions (delegation, evidence, versions, ...)

// ---------------------------------------------------------------------------
// AD025 — generic workflow engine. See the schema comment above
// WorkflowDefinition for the honest scope note: this is a real, reusable
// engine wired into real new callers (programme approval, executive
// decisions) — existing hardcoded chains are not migrated onto it.
// ---------------------------------------------------------------------------
export const workflowsRouter = Router();

const ADMIN_ROLES = ["PRINCIPAL", "DEPUTY_PRINCIPAL", "SUPER_ADMIN"] as const;

// Kept in sync with the `Role` enum in schema.prisma — validated here so a
// typo in a stage's approverRole fails at definition-creation time, not
// silently at act-time when nobody can ever satisfy it.
const ROLE_VALUES = [
  "SUPER_ADMIN",
  "BOARD_MEMBER",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "REGISTRAR",
  "FINANCE_OFFICER",
  "ACCOUNTANT",
  "HR_OFFICER",
  "QA_OFFICER",
  "ICT_ADMIN",
  "LIBRARIAN",
  "ADMISSIONS_OFFICER",
  "EXAMINATION_OFFICER",
  "DEPARTMENT_HEAD",
  "PROGRAMME_COORDINATOR",
  "TRAINER",
  "COUNSELLOR",
  "CAREER_OFFICER",
  "ATTACHMENT_OFFICER",
  "STUDENT",
  "APPLICANT",
  "ALUMNUS",
  "EXTERNAL_EXAMINER",
  "EMPLOYER",
  "AUDITOR",
  "REGULATORY_INSPECTOR",
] as const;

const stageSchema = z.object({
  name: z.string().min(2),
  approverRole: z.enum(ROLE_VALUES),
  // B2 — optional engine fields (all backward compatible)
  approverUserIds: z.array(z.string()).optional(),
  minAmount: z.number().min(0).nullable().optional(),
  maxAmount: z.number().min(0).nullable().optional(),
  requiredEvidence: z
    .array(z.object({ label: z.string().min(1), required: z.boolean().optional() }))
    .optional(),
  dueInHours: z.number().int().min(1).nullable().optional(),
  escalateAfterHours: z.number().int().min(1).nullable().optional(),
  escalateToRole: z.enum(ROLE_VALUES).nullable().optional(),
  allowResubmit: z.boolean().optional(),
  requireDistinctActor: z.boolean().optional(),
});

const definitionSchema = z.object({
  name: z.string().min(2),
  description: z.string().optional(),
  category: z.string().min(1).default("general"),
  valueUnit: z.string().max(10).optional(),
  stages: z.array(stageSchema).min(1),
});

// Create a reusable workflow template: ordered stages, each gated to a role.
workflowsRouter.post(
  "/definitions",
  requireAuth,
  requireRole(...ADMIN_ROLES),
  async (req: AuthedRequest, res) => {
    const parsed = definitionSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: "Provide a name, category, and at least one stage." });
    }
    const { stages, ...rest } = parsed.data;
    try {
      checkStageInputs(stages);
    } catch (e) {
      return sendError(res, e);
    }
    const definition = await prisma.workflowDefinition.create({
      data: {
        ...rest,
        createdById: req.user!.id,
        stages: {
          create: stages.map((s, i) => ({
            order: i + 1,
            name: s.name,
            approverRole: s.approverRole,
            minAmount: s.minAmount ?? null,
            maxAmount: s.maxAmount ?? null,
            requiredEvidence: s.requiredEvidence?.length ? s.requiredEvidence : undefined,
            dueInHours: s.dueInHours ?? null,
            escalateAfterHours: s.escalateAfterHours ?? null,
            escalateToRole: s.escalateToRole ?? null,
            allowResubmit: s.allowResubmit ?? true,
            requireDistinctActor: s.requireDistinctActor ?? true,
          })),
        },
      },
      include: { stages: { orderBy: { order: "asc" } } },
    });
    for (const [i, st] of stages.entries()) {
      const ids = [...new Set(st.approverUserIds ?? [])];
      if (ids.length)
        await prisma.wfStageApprover.createMany({
          data: ids.map((userId) => ({
            stageId: definition.stages[i].id,
            userId,
            addedById: req.user!.id,
          })),
        });
    }
    res.status(201).json(definition);
  },
);

workflowsRouter.get("/definitions", requireAuth, async (_req: AuthedRequest, res) => {
  const definitions = await prisma.workflowDefinition.findMany({
    include: { stages: { orderBy: { order: "asc" } } },
    orderBy: { createdAt: "desc" },
  });
  res.json(definitions);
});

workflowsRouter.patch(
  "/definitions/:id/active",
  requireAuth,
  requireRole(...ADMIN_ROLES),
  async (req: AuthedRequest, res) => {
    const parsed = z.object({ isActive: z.boolean() }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Provide isActive." });
    const definition = await prisma.workflowDefinition.update({
      where: { id: req.params.id },
      data: { isActive: parsed.data.isActive },
    });
    res.json(definition);
  },
);

// ---------------------------------------------------------------------------
// Instances — a real run of a definition, tracking a real entity through it.
// ---------------------------------------------------------------------------
const startInstanceSchema = z.object({
  definitionId: z.string(),
  title: z.string().min(2),
  entityType: z.string().optional(),
  entityId: z.string().optional(),
  amount: z.number().min(0).optional(), // B2 WFL-004
});

workflowsRouter.post("/instances", requireAuth, async (req: AuthedRequest, res) => {
  const parsed = startInstanceSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: "Provide definitionId and title." });

  try {
    res
      .status(201)
      .json(await engineStart({ id: req.user!.id, role: req.user!.role }, parsed.data));
  } catch (e) {
    sendError(res, e);
  }
});

workflowsRouter.get("/instances", requireAuth, async (req: AuthedRequest, res) => {
  const { status, entityType, entityId, definitionId } = req.query as Record<
    string,
    string | undefined
  >;
  const instances = await prisma.workflowInstance.findMany({
    where: {
      ...(status ? { status } : {}),
      ...(entityType ? { entityType } : {}),
      ...(entityId ? { entityId } : {}),
      ...(definitionId ? { definitionId } : {}),
    },
    include: {
      definition: { include: { stages: { orderBy: { order: "asc" } } } },
      actions: { orderBy: { actedAt: "asc" } },
    },
    orderBy: { startedAt: "desc" },
    take: 200,
  });
  res.json(instances);
});

// Instances currently sitting at a stage the requesting user's role can act
// on — the real "my approvals" queue, computed from live data.
workflowsRouter.get("/instances/mine-to-act", requireAuth, async (req: AuthedRequest, res) => {
  try {
    res.json(await engineMineToAct({ id: req.user!.id, role: req.user!.role }));
  } catch (e) {
    sendError(res, e);
  }
});

const actSchema = z.object({
  action: z.enum(["approve", "reject", "comment"]),
  comment: z.string().optional(),
});

workflowsRouter.post("/instances/:id/act", requireAuth, async (req: AuthedRequest, res) => {
  const parsed = actSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: "Provide a valid action." });
  try {
    // B2: permission (named approvers, delegation, escalation), self-approval and separation-of-duties checks,
    // required evidence, hash-chained history and the final-decision side effects all live in wf-act-service.
    res.json(
      await engineAct({ id: req.user!.id, role: req.user!.role }, req.params.id, parsed.data),
    );
  } catch (e) {
    sendError(res, e);
  }
});

workflowsRouter.use(workflowEngineRouter);
