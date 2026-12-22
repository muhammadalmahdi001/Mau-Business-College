import { guardLastSuperAdmin } from "../lib/account-archive-service.js"; // A36 IAM031
import { notifyAccessRestricted } from "../lib/access-restriction-notification-service.js"; // A35 COM019
import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod/v3";
import { Role, type Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma.js";
import { pagedWindow } from "../lib/batch73.js";
import { requireAuth, requireRole, AuthedRequest } from "../middleware/auth.js";
import { validatePassword, bcryptRounds } from "../lib/password-policy.js";
import { invalidateAccountState } from "../middleware/session-guard.js";
import { dispatchNotification } from "../lib/notify.js";
import { primaryOrigin } from "../lib/cors-origins.js";
import { canManageRole } from "../lib/account-provisioning.js";
import { getApiPermissionCatalog, isKnownApiPermission } from "../lib/user-access.js";

export const usersRouter = Router();

usersRouter.get(
  "/role-grant-targets",
  requireAuth,
  requireRole("SUPER_ADMIN"),
  async (req, res) => {
    const query = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 120) : "";
    const matchingRole = Object.values(Role).find((role) => role === query.toUpperCase());
    const where: Prisma.UserWhereInput = query
      ? {
          OR: [
            { email: { contains: query, mode: "insensitive" } },
            ...(matchingRole ? [{ role: matchingRole }] : []),
          ],
        }
      : {};
    const users = await prisma.user.findMany({
      where,
      select: {
        id: true,
        email: true,
        role: true,
        isActive: true,
        department: { select: { id: true, name: true } },
      },
      orderBy: { email: "asc" },
      take: 50,
    });
    res.json(users);
  },
);

const screenPathSchema = z
  .array(
    z.string().regex(/^\/(admin|student|trainer|employer|alumni|applicant|observer)\/[a-zA-Z0-9_:/-]+$/),
  )
  .max(5000);
const apiPermissionSchema = z
  .string()
  .regex(/^(GET|POST|PUT|PATCH|DELETE):\/api\/[a-zA-Z0-9_{}:./~-]+$/i);
const accessOverridesSchema = z.object({
  blockedScreens: screenPathSchema,
  blockedApiPermissions: z.array(apiPermissionSchema).max(5000),
  reason: z.string().trim().max(300).optional(),
});

usersRouter.get(
  "/:id/access-overrides",
  requireAuth,
  requireRole("SUPER_ADMIN"),
  async (req, res) => {
    const target = await prisma.user.findUnique({
      where: { id: req.params.id },
      select: { id: true, role: true, department: { select: { id: true, name: true } } },
    });
    if (!target) return res.status(404).json({ message: "User not found." });
    const overrides = await prisma.userAccessOverride.findMany({
      where: { userId: target.id, isAllowed: false, scope: { in: ["SCREEN", "API_OPERATION"] } },
      orderBy: [{ scope: "asc" }, { scopeKey: "asc" }],
    });
    res.json({
      user: target,
      blockedScreens: overrides
        .filter(({ scope }) => scope === "SCREEN")
        .map(({ scopeKey }) => scopeKey),
      blockedApiPermissions: overrides
        .filter(({ scope }) => scope === "API_OPERATION")
        .map(({ scopeKey }) => scopeKey),
    });
  },
);

usersRouter.put(
  "/:id/access-overrides",
  requireAuth,
  requireRole("SUPER_ADMIN"),
  async (req: AuthedRequest, res) => {
    const parsed = accessOverridesSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Choose valid screens and permissions." });
    if (req.params.id === req.user!.id) {
      return res.status(400).json({ message: "You cannot restrict access on your own account." });
    }
    const target = await prisma.user.findUnique({
      where: { id: req.params.id },
      select: { id: true, role: true },
    });
    if (!target) return res.status(404).json({ message: "User not found." });
    const blockedScreens = [...new Set(parsed.data.blockedScreens)];
    const blockedApiPermissions = [...new Set(parsed.data.blockedApiPermissions)];
    if (blockedApiPermissions.some((permission) => !isKnownApiPermission(permission))) {
      return res.status(400).json({ message: "One or more API permissions are not in the catalog." });
    }
    await prisma.$transaction(async (tx) => {
      await tx.userAccessOverride.deleteMany({
        where: {
          userId: target.id,
          scope: { in: ["SCREEN", "API_OPERATION"] },
        },
      });
      for (const scopeKey of blockedScreens) {
        await tx.userAccessOverride.create({
          data: {
            userId: target.id,
            scope: "SCREEN",
            scopeKey,
            isAllowed: false,
            reason: parsed.data.reason || null,
            createdById: req.user!.id,
          },
        });
      }
      for (const scopeKey of blockedApiPermissions) {
        await tx.userAccessOverride.create({
          data: {
            userId: target.id,
            scope: "API_OPERATION",
            scopeKey,
            isAllowed: false,
            reason: parsed.data.reason || null,
            createdById: req.user!.id,
          },
        });
      }
      await tx.auditLog.create({
        data: {
          userId: req.user!.id,
          action: "USER_ACCESS_RESTRICTED",
          entityType: "User",
          entityId: target.id,
          metadata: {
            role: target.role,
            blockedScreens,
            blockedApiPermissions,
            reason: parsed.data.reason || null,
          },
        },
      });
    });
    res.json({ blockedScreens, blockedApiPermissions });
  },
);

usersRouter.get(
  "/",
  requireAuth,
  requireRole("ICT_ADMIN", "SUPER_ADMIN", "HR_OFFICER"),
  async (req: AuthedRequest, res) => {
    const win = pagedWindow(req.query, 300);
    // HR needs the staff directory, not learner accounts or privileged system-admin identities.
    const where =
      req.user!.role === "HR_OFFICER"
        ? {
            role: {
              notIn: [
                Role.SUPER_ADMIN,
                Role.ICT_ADMIN,
                Role.STUDENT,
                Role.APPLICANT,
                Role.ALUMNUS,
                Role.EMPLOYER,
              ],
            },
          }
        : {};
    const users = await prisma.user.findMany({
      where,
      select: {
        id: true,
        email: true,
        phone: true,
        role: true,
        isActive: true,
        lastLoginAt: true,
        createdAt: true,
        staff: { select: { staffNumber: true } },
        trainer: { select: { staffNumber: true } },
        student: { select: { studentNumber: true } },
        department: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: "desc" },
      skip: win.skip,
      take: win.take,
    });
    if (win.paged) res.setHeader("X-Total-Count", String(await prisma.user.count({ where })));
    res.json(users);
  },
);

const createUserSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  role: z.nativeEnum(Role),
  departmentId: z.string().min(1),
  fullName: z.string().min(2),
});

// Only ICT admin / super admin can provision staff and trainer accounts — this is the RBAC administration
// surface the brief asks for. A4 (IAM043/IAM011): an ICT admin can no longer mint or alter a SUPER_ADMIN/ICT_ADMIN
// (privilege escalation), the user + profile are created in one transaction (no orphan login if the profile
// insert fails), admin-set passwords are temporary (mustChangePassword), and the new user is told how to sign in.
usersRouter.post(
  "/",
  requireAuth,
  requireRole("ICT_ADMIN", "SUPER_ADMIN", "HR_OFFICER"),
  async (req: AuthedRequest, res) => {
    const parsed = createUserSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid user details." });
    if (!canManageRole(req.user!.role, parsed.data.role)) {
      return res
        .status(403)
        .json({
          message: `Only a super admin can create a ${parsed.data.role.replace(/_/g, " ").toLowerCase()} account.`,
          code: "ROLE_NOT_ASSIGNABLE",
        });
    }
    const departmentRole = await prisma.departmentRole.findUnique({
      where: {
        departmentId_role: { departmentId: parsed.data.departmentId, role: parsed.data.role },
      },
      include: { department: { select: { name: true } } },
    });
    if (!departmentRole) {
      return res.status(400).json({
        message: "Choose a role that belongs to the selected department.",
        code: "ROLE_DEPARTMENT_MISMATCH",
      });
    }

    // KSEC-003 — password policy + configurable bcrypt cost (was: min 8 chars, cost 10).
    const policy = validatePassword(parsed.data.password, {
      email: parsed.data.email,
      name: parsed.data.fullName,
    });
    if (!policy.ok)
      return res
        .status(400)
        .json({
          message: policy.problems.join(" "),
          code: "WEAK_PASSWORD",
          issues: policy.problems,
        });
    const email = parsed.data.email.trim();
    if (
      await prisma.user.findFirst({
        where: { email: { equals: email, mode: "insensitive" } },
        select: { id: true },
      })
    ) {
      return res
        .status(409)
        .json({ message: "An account with that email already exists.", code: "EMAIL_TAKEN" });
    }
    const passwordHash = await bcrypt.hash(parsed.data.password, bcryptRounds());

    const { id: userId, staffNumber } = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email,
          passwordHash,
          role: parsed.data.role,
          departmentId: parsed.data.departmentId,
          mustChangePassword: true,
        },
      });
      let number: string | undefined;
      if (
        parsed.data.role === "TRAINER" ||
        !["STUDENT", "APPLICANT", "ALUMNUS", "EMPLOYER"].includes(parsed.data.role)
      ) {
        const sequence = await tx.idSequence.upsert({
          where: { name: "staff" },
          create: { name: "staff", value: 1 },
          update: { value: { increment: 1 } },
        });
        number = `STF-${new Date().getFullYear()}-${String(sequence.value).padStart(6, "0")}`;
        if (parsed.data.role === "TRAINER") {
          await tx.trainer.create({
            data: {
              userId: user.id,
              fullName: parsed.data.fullName,
              staffNumber: number,
              department: departmentRole.department.name,
              qualifications: [],
            },
          });
        } else {
          await tx.staffProfile.create({
            data: {
              userId: user.id,
              fullName: parsed.data.fullName,
              staffNumber: number,
              department: departmentRole.department.name,
            },
          });
        }
      }
      await tx.auditLog.create({
        data: {
          userId: req.user!.id,
          action: "USER_CREATED",
          entityType: "User",
          entityId: user.id,
          metadata: {
            role: parsed.data.role,
            department: departmentRole.department.name,
          },
        },
      });
      return { id: user.id, staffNumber: number };
    });

    // The password itself is never emailed; the welcome message tells them to sign in with the temporary one they were given.
    const mail = await dispatchNotification({
      channel: "email",
      to: email,
      title: "Your MAU Business College account",
      body: `An account has been created for you (${parsed.data.role.replace(/_/g, " ").toLowerCase()} in ${departmentRole.department.name}${staffNumber ? `, staff number ${staffNumber}` : ""}).\n\nSign in at ${primaryOrigin(process.env.FRONTEND_ORIGIN)}/login with the temporary password your administrator gave you. You will be asked to choose your own password straight away.`,
    });
    res.status(201).json({
      id: userId,
      email,
      role: parsed.data.role,
      department: departmentRole.department.name,
      staffNumber,
      emailStatus: mail.sent ? "sent" : "not_sent",
    });
  },
);

const statusSchema = z.object({
  isActive: z.boolean(),
  reason: z.string().trim().max(300).optional(),
});

usersRouter.patch(
  "/:id/status",
  requireAuth,
  requireRole("ICT_ADMIN", "SUPER_ADMIN"),
  async (req: AuthedRequest, res) => {
    const parsed = statusSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid status." });
    if (req.params.id === req.user!.id && !parsed.data.isActive) {
      return res
        .status(400)
        .json({ message: "You cannot suspend your own account.", code: "SELF_SUSPEND" });
    }
    const target = await prisma.user.findUnique({
      where: { id: req.params.id },
      select: { id: true, role: true },
    });
    if (!target) return res.status(404).json({ message: "User not found." });
    if (!canManageRole(req.user!.role, target.role)) {
      return res
        .status(403)
        .json({
          message: "Only a super admin can change the status of this account.",
          code: "ROLE_NOT_ASSIGNABLE",
        });
    }
    try {
      await guardLastSuperAdmin(target.id, !parsed.data.isActive);
    } catch (e) {
      return res.status(400).json({ message: (e as Error).message, code: "LAST_SUPER_ADMIN" });
    } // A36 IAM031

    const user = await prisma.user.update({
      where: { id: target.id },
      // Suspending also ends every live session; reactivating needs nothing extra.
      data: parsed.data.isActive
        ? { isActive: true }
        : { isActive: false, sessionsValidFrom: new Date() },
    });
    void notifyAccessRestricted(user.id, parsed.data.isActive ? "reactivated" : "deactivated"); // A35 COM019
    invalidateAccountState(user.id); // takes effect on this instance's very next request, not after the 30 s cache window

    await prisma.auditLog.create({
      data: {
        userId: req.user!.id,
        action: parsed.data.isActive ? "USER_REACTIVATED" : "USER_DEACTIVATED",
        entityType: "User",
        entityId: user.id,
        metadata: parsed.data.reason ? { reason: parsed.data.reason } : undefined,
      },
    });

    res.json({ id: user.id, isActive: user.isActive });
  },
);

const roleGrantSchema = z.object({
  role: z.nativeEnum(Role).refine(
    (role) => role !== Role.SUPER_ADMIN && role !== Role.OBSERVER,
    {
      message: "SUPER_ADMIN and OBSERVER are primary-only roles.",
    },
  ),
  expiresAt: z.union([z.string().datetime(), z.null()]),
  reason: z.string().trim().max(300).optional(),
  screenPaths: z
    .array(
      z.string().regex(/^\/(admin|student|trainer|employer|alumni|applicant|observer)\/[a-zA-Z0-9_:/-]+$/),
    )
    .max(5000),
  apiPermissions: z.array(apiPermissionSchema).max(5000),
});

usersRouter.get(
  "/:id/role-grants",
  requireAuth,
  requireRole("SUPER_ADMIN"),
  async (req, res) => {
    const target = await prisma.user.findUnique({
      where: { id: req.params.id },
      select: { id: true, role: true },
    });
    if (!target) return res.status(404).json({ message: "User not found." });
    const grants = await prisma.userRoleGrant.findMany({
      where: { userId: target.id },
      include: {
        grantedBy: { select: { email: true } },
        revokedBy: { select: { email: true } },
      },
      orderBy: { createdAt: "desc" },
    });
    res.json({ primaryRole: target.role, grants });
  },
);

usersRouter.post(
  "/:id/role-grants",
  requireAuth,
  requireRole("SUPER_ADMIN"),
  async (req: AuthedRequest, res) => {
    const parsed = roleGrantSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        message: "Choose a role, screens, API permissions, and a future expiry or persistent access.",
      });
    }
    if (req.params.id === req.user!.id) {
      return res.status(400).json({ message: "You cannot grant additional roles to yourself." });
    }
    const target = await prisma.user.findUnique({
      where: { id: req.params.id },
      select: { id: true, role: true },
    });
    if (!target) return res.status(404).json({ message: "User not found." });
    if (target.role === parsed.data.role) {
      return res.status(409).json({ message: "This is already the user's primary role." });
    }
    const screenPaths = [...new Set(parsed.data.screenPaths)];
    const apiPermissions = [...new Set(parsed.data.apiPermissions)];
    if (!screenPaths.length || !apiPermissions.length) {
      return res.status(400).json({
        message: "Select at least one screen and one API permission before assigning a role.",
      });
    }
    if (apiPermissions.some((permission) => !isKnownApiPermission(permission))) {
      return res.status(400).json({ message: "One or more API permissions are not in the catalog." });
    }
    const expiresAt = parsed.data.expiresAt ? new Date(parsed.data.expiresAt) : null;
    if (expiresAt && expiresAt <= new Date()) {
      return res.status(400).json({ message: "Temporary access must expire in the future." });
    }
    const existing = await prisma.userRoleGrant.findFirst({
      where: {
        userId: target.id,
        role: parsed.data.role,
        revokedAt: null,
        OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
      },
      select: { id: true },
    });
    if (existing) {
      return res.status(409).json({ message: "The user already has this active role grant." });
    }

    const grant = await prisma.$transaction(async (tx) => {
      const created = await tx.userRoleGrant.create({
        data: {
          userId: target.id,
          role: parsed.data.role,
          grantedById: req.user!.id,
          expiresAt,
          reason: parsed.data.reason || null,
          screenPaths,
          apiPermissions,
        },
      });
      await tx.auditLog.create({
        data: {
          userId: req.user!.id,
          action: "USER_ROLE_GRANTED",
          entityType: "UserRoleGrant",
          entityId: created.id,
          metadata: {
            targetUserId: target.id,
            role: created.role,
            screenPaths,
            apiPermissions,
            expiresAt: created.expiresAt?.toISOString() ?? null,
            reason: created.reason,
          },
        },
      });
      return created;
    });
    res.status(201).json(grant);
  },
);

const roleGrantScopeSchema = z.object({
  screenPaths: roleGrantSchema.shape.screenPaths,
  apiPermissions: roleGrantSchema.shape.apiPermissions,
  reason: z.string().trim().max(300).optional(),
});

usersRouter.patch(
  "/:id/role-grants/:grantId",
  requireAuth,
  requireRole("SUPER_ADMIN"),
  async (req: AuthedRequest, res) => {
    const parsed = roleGrantScopeSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Choose valid screens and permissions." });
    const grant = await prisma.userRoleGrant.findFirst({
      where: { id: req.params.grantId, userId: req.params.id, revokedAt: null },
    });
    if (!grant) return res.status(404).json({ message: "Active role grant not found." });
    const screenPaths = [...new Set(parsed.data.screenPaths)];
    const apiPermissions = [...new Set(parsed.data.apiPermissions)];
    if (!screenPaths.length || !apiPermissions.length) {
      return res.status(400).json({
        message: "Select at least one screen and one API permission before saving.",
      });
    }
    if (apiPermissions.some((permission) => !isKnownApiPermission(permission))) {
      return res.status(400).json({ message: "One or more API permissions are not in the catalog." });
    }
    const updated = await prisma.$transaction(async (tx) => {
      const result = await tx.userRoleGrant.update({
        where: { id: grant.id },
        data: {
          screenPaths,
          apiPermissions,
          reason: parsed.data.reason ?? grant.reason,
        },
      });
      await tx.auditLog.create({
        data: {
          userId: req.user!.id,
          action: "USER_ROLE_SCOPE_UPDATED",
          entityType: "UserRoleGrant",
          entityId: grant.id,
          metadata: { targetUserId: grant.userId, role: grant.role, screenPaths, apiPermissions },
        },
      });
      return result;
    });
    res.json(updated);
  },
);

usersRouter.delete(
  "/:id/role-grants/:grantId",
  requireAuth,
  requireRole("SUPER_ADMIN"),
  async (req: AuthedRequest, res) => {
    const grant = await prisma.userRoleGrant.findFirst({
      where: { id: req.params.grantId, userId: req.params.id, revokedAt: null },
    });
    if (!grant) return res.status(404).json({ message: "Active role grant not found." });
    const revokedAt = new Date();
    await prisma.$transaction(async (tx) => {
      await tx.userRoleGrant.update({
        where: { id: grant.id },
        data: { revokedAt, revokedById: req.user!.id },
      });
      await tx.auditLog.create({
        data: {
          userId: req.user!.id,
          action: "USER_ROLE_REVOKED",
          entityType: "UserRoleGrant",
          entityId: grant.id,
          metadata: { targetUserId: grant.userId, role: grant.role },
        },
      });
    });
    res.json({ id: grant.id, revokedAt });
  },
);
