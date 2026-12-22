import { Router } from "express";
import { z } from "zod/v3";
import { Role } from "@prisma/client";
import { prisma } from "../lib/prisma.js";
import { requireAuth, requireRole, AuthedRequest } from "../middleware/auth.js";
import { hasUserPermission } from "../lib/permissions.js";
import { isSelfEscalation } from "../lib/authz-core.js";
import { getApiPermissionCatalog } from "../lib/user-access.js";

const ROLE_NAMES = new Set<string>(Object.values(Role));

// AD027 — Dynamic role permission management. RolePermission already
// existed in the schema before this batch but had no routes anywhere,
// so the "fine-grained control" the model comments described was dead
// data. This file is the CRUD + the read-only check endpoint other
// features (AI005) call before gating a feature.
export const rolePermissionsRouter = Router();

rolePermissionsRouter.get(
  "/catalog",
  requireAuth,
  requireRole("SUPER_ADMIN"),
  (_req: AuthedRequest, res) => {
    res.json(Object.values(Role));
  },
);

rolePermissionsRouter.get(
  "/operations",
  requireAuth,
  requireRole("SUPER_ADMIN"),
  (_req: AuthedRequest, res) => {
    res.json(getApiPermissionCatalog());
  },
);

rolePermissionsRouter.get(
  "/",
  requireAuth,
  requireRole("SUPER_ADMIN"),
  async (req: AuthedRequest, res) => {
    const { roleName, resourceType } = req.query;
    const where: Record<string, unknown> = {};
    if (typeof roleName === "string") where.roleName = roleName;
    if (typeof resourceType === "string") where.resourceType = resourceType;
    const overrides = await prisma.rolePermission.findMany({
      where,
      orderBy: [{ roleName: "asc" }, { resourceType: "asc" }, { action: "asc" }],
    });
    res.json(overrides);
  },
);

const upsertSchema = z.object({
  roleName: z.string().min(2),
  resourceType: z.string().min(2),
  action: z.string().min(2),
  isGranted: z.boolean(),
});

// Create or update a single override. Idempotent by design (roleName +
// resourceType + action is the real-world identity of a permission row),
// so re-submitting the same form doesn't create duplicates.
rolePermissionsRouter.post(
  "/",
  requireAuth,
  requireRole("SUPER_ADMIN"),
  async (req: AuthedRequest, res) => {
    const parsed = upsertSchema.safeParse(req.body);
    if (!parsed.success)
      return res
        .status(400)
        .json({ message: "Provide roleName, resourceType, action and isGranted." });

    const { roleName, resourceType, action, isGranted } = parsed.data;
    // A4 (ACL002/ACL029): a typo'd role name used to create a dead override that silently restricted nothing.
    if (!ROLE_NAMES.has(roleName))
      return res.status(400).json({ message: `Unknown role "${roleName}".` });
    if (isSelfEscalation(req.user!.role, roleName, isGranted)) {
      return res
        .status(403)
        .json({
          message: "You cannot grant a permission to your own role.",
          code: "SELF_ESCALATION",
        });
    }
    const override = await prisma.rolePermission.upsert({
      where: { roleName_resourceType_action: { roleName, resourceType, action } },
      create: { roleName, resourceType, action, isGranted },
      update: { isGranted },
    });
    await prisma.auditLog.create({
      data: {
        userId: req.user!.id,
        action: "ROLE_PERMISSION_SET",
        entityType: "RolePermission",
        entityId: override.id,
        metadata: { roleName, resourceType, action, isGranted },
      },
    });
    res.status(201).json(override);
  },
);

// Remove an override — reverts that role/resource/action back to
// "no restriction configured" (i.e. whatever requireRole already allows).
rolePermissionsRouter.delete(
  "/:id",
  requireAuth,
  requireRole("SUPER_ADMIN"),
  async (req: AuthedRequest, res) => {
    try {
      const removed = await prisma.rolePermission.delete({ where: { id: req.params.id } });
      await prisma.auditLog.create({
        data: {
          userId: req.user!.id,
          action: "ROLE_PERMISSION_REMOVED",
          entityType: "RolePermission",
          entityId: removed.id,
          metadata: {
            roleName: removed.roleName,
            resourceType: removed.resourceType,
            action: removed.action,
          },
        },
      });
      res.json({ success: true });
    } catch {
      res.status(404).json({ message: "Permission override not found." });
    }
  },
);

// Any authenticated user can check whether their effective roles have a
// restriction on a given resource/action — used by the frontend to
// grey out a feature it already knows will 403.
rolePermissionsRouter.get("/check", requireAuth, async (req: AuthedRequest, res) => {
  const { resourceType, action } = req.query;
  if (typeof resourceType !== "string" || typeof action !== "string") {
    return res.status(400).json({ message: "Provide resourceType and action." });
  }
  const primaryRole = req.user!.primaryRole ?? req.user!.role;
  const granted = await hasUserPermission(
    req.user!.id,
    primaryRole,
    resourceType,
    action,
    req,
  );
  res.json({ roleName: primaryRole, resourceType, action, granted });
});
