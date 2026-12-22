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
      select: { id: true, email: true, role: true, isActive: true },
      orderBy: { email: "asc" },
      take: 50,
    });
    res.json(users);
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
  fullName: z.string().min(2),
});

// Only ICT admin / super admin can provision staff and trainer accounts — this is the RBAC administration
// surface the brief asks for. A4 (IAM043/IAM011): an ICT admin can no longer mint or alter a SUPER_ADMIN/ICT_ADMIN
// (privilege escalation), the user + profile are created in one transaction (no orphan login if the profile
// insert fails), admin-set passwords are temporary (mustChangePassword), and the new user is told how to sign in.
usersRouter.post(
  "/",
  requireAuth,
  requireRole("ICT_ADMIN", "SUPER_ADMIN"),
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
        data: { email, passwordHash, role: parsed.data.role, mustChangePassword: true },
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
              qualifications: [],
            },
          });
        } else {
          await tx.staffProfile.create({
            data: { userId: user.id, fullName: parsed.data.fullName, staffNumber: number },
          });
        }
      }
      await tx.auditLog.create({
        data: {
          userId: req.user!.id,
          action: "USER_CREATED",
          entityType: "User",
          entityId: user.id,
          metadata: { role: parsed.data.role },
        },
      });
      return { id: user.id, staffNumber: number };
    });

    // The password itself is never emailed; the welcome message tells them to sign in with the temporary one they were given.
    const mail = await dispatchNotification({
      channel: "email",
      to: email,
      title: "Your MAU Business College account",
      body: `An account has been created for you (${parsed.data.role.replace(/_/g, " ").toLowerCase()}${staffNumber ? `, staff number ${staffNumber}` : ""}).\n\nSign in at ${primaryOrigin(process.env.FRONTEND_ORIGIN)}/login with the temporary password your administrator gave you. You will be asked to choose your own password straight away.`,
    });
    res.status(201).json({
      id: userId,
      email,
      role: parsed.data.role,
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
        message: "Choose a role and either a future expiry time or persistent access.",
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
