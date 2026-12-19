// B9 — staff development needs (HOD-013) and staff notices (TRO-016/018).
import { prisma } from "./prisma.js";
import { audit, departmentOf, fail, notify, personMap, type Actor } from "./b9-common.js";

const PRIORITIES = ["low", "medium", "high"];
const NEED_MOVES: Record<string, string[]> = {
  identified: ["planned", "dropped"],
  planned: ["done", "dropped"],
  done: [],
  dropped: [],
};
const MANAGERS = [
  "DEPARTMENT_HEAD",
  "DEPUTY_PRINCIPAL",
  "PRINCIPAL",
  "HR_MANAGER",
  "ADMIN",
  "SUPER_ADMIN",
];
const WIDE = ["DEPUTY_PRINCIPAL", "PRINCIPAL", "HR_MANAGER", "ADMIN", "SUPER_ADMIN"];

export async function raiseNeed(
  actor: Actor,
  i: {
    staffUserId: string;
    theme: string;
    detail: string;
    priority?: string;
    dueDate?: string | null;
  },
) {
  if (!MANAGERS.includes(actor.role))
    fail(403, "Only heads of department and management can record development needs.");
  if (i.theme.trim().length < 3) fail(400, "Name the theme, for example 'Assessment moderation'.");
  if (i.detail.trim().length < 10) fail(400, "Describe the need in at least 10 characters.");
  const priority = i.priority ?? "medium";
  if (!PRIORITIES.includes(priority)) fail(400, "Priority must be low, medium or high.");
  const person = (await personMap([i.staffUserId])).get(i.staffUserId);
  if (!person || ["STUDENT", "APPLICANT", "ALUMNUS", "EMPLOYER"].includes(person.role))
    fail(404, "Choose a staff member or trainer.");
  const trainer = await prisma.trainer
    .findUnique({ where: { userId: i.staffUserId }, select: { id: true } })
    .catch(() => null);
  const dept =
    person.department || (await departmentOf(i.staffUserId)) || (trainer ? "Training" : "");
  if (actor.role === "DEPARTMENT_HEAD") {
    const mine = await departmentOf(actor.id);
    if (!mine || mine !== dept)
      fail(403, "You can only record needs for people in your own department.");
  }
  let due: Date | null = null;
  if (i.dueDate) {
    due = new Date(i.dueDate);
    if (Number.isNaN(due.getTime()) || due.getTime() < Date.now() - 86_400_000)
      fail(400, "The due date must be today or later.");
  }
  const row = await prisma.b9StaffNeed.create({
    data: {
      staffUserId: i.staffUserId,
      department: dept,
      theme: i.theme.trim(),
      detail: i.detail.trim(),
      priority,
      dueDate: due,
      raisedById: actor.id,
    },
  });
  await notify([i.staffUserId], "A development need was recorded for you", row.theme);
  await audit(actor, "B9_NEED_RAISED", row.id, { staffUserId: i.staffUserId });
  return row.id;
}

export async function listNeeds(actor: Actor, f: { status?: string }) {
  let where: Record<string, unknown> = {};
  if (actor.role === "DEPARTMENT_HEAD") {
    const d = await departmentOf(actor.id);
    where = { department: d || "__none__" };
  } else if (!WIDE.includes(actor.role)) where = { staffUserId: actor.id };
  if (f.status && f.status !== "all") where.status = f.status;
  const rows = await prisma.b9StaffNeed.findMany({
    where,
    orderBy: [{ createdAt: "desc" }],
    take: 200,
  });
  const names = await personMap(rows.flatMap((r) => [r.staffUserId, r.raisedById]));
  const canManage = MANAGERS.includes(actor.role);
  return rows.map((r) => ({
    id: r.id,
    staff: names.get(r.staffUserId)?.name ?? "Unknown user",
    department: r.department,
    theme: r.theme,
    detail: r.detail,
    priority: r.priority,
    status: r.status,
    dueDate: r.dueDate?.toISOString() ?? null,
    raisedBy: names.get(r.raisedById)?.name ?? "Unknown user",
    closeNote: r.closeNote,
    moves: canManage ? (NEED_MOVES[r.status] ?? []) : [],
    createdAt: r.createdAt.toISOString(),
  }));
}

export async function moveNeed(actor: Actor, id: string, to: string, note: string) {
  if (!MANAGERS.includes(actor.role)) fail(403, "Only managers can change a development need.");
  const n = await prisma.b9StaffNeed.findUnique({ where: { id } });
  if (!n) fail(404, "Need not found.");
  if (actor.role === "DEPARTMENT_HEAD" && n.department !== (await departmentOf(actor.id)))
    fail(403, "That need belongs to another department.");
  if (!(NEED_MOVES[n.status] ?? []).includes(to))
    fail(409, `A need that is "${n.status}" cannot become "${to}".`);
  if ((to === "done" || to === "dropped") && note.trim().length < 5)
    fail(400, "Add a short note on why it is closed.");
  await prisma.b9StaffNeed.update({
    where: { id },
    data: { status: to, closeNote: note.trim(), updatedAt: new Date() },
  });
  await notify([n.staffUserId], `Development need ${to}`, n.theme);
  await audit(actor, "B9_NEED_MOVED", id, { to });
  return { ok: true };
}

export async function needSummary(actor: Actor) {
  const rows = await listNeeds(actor, { status: "all" });
  const by = new Map<string, { theme: string; people: Set<string>; open: number }>();
  for (const r of rows) {
    const e = by.get(r.theme) ?? { theme: r.theme, people: new Set<string>(), open: 0 };
    e.people.add(r.staff);
    if (["identified", "planned"].includes(r.status)) e.open++;
    by.set(r.theme, e);
  }
  return [...by.values()]
    .map((e) => ({ theme: e.theme, people: e.people.size, open: e.open }))
    .sort((a, b) => b.open - a.open);
}

// ---- notices
const AUDIENCES = ["all_staff", "department", "role"];
const NOTICE_WRITERS = [
  "DEPARTMENT_HEAD",
  "DEPUTY_PRINCIPAL",
  "PRINCIPAL",
  "HR_MANAGER",
  "REGISTRAR",
  "ADMIN",
  "SUPER_ADMIN",
];
const STAFF_ROLES_EXCLUDED = ["STUDENT", "APPLICANT", "ALUMNUS", "EMPLOYER"];

export async function postNotice(
  actor: Actor,
  i: {
    title: string;
    body: string;
    audience: string;
    department?: string;
    role?: string;
    pinned?: boolean;
    expiresAt?: string | null;
  },
) {
  if (!NOTICE_WRITERS.includes(actor.role)) fail(403, "Your role cannot post staff notices.");
  if (!AUDIENCES.includes(i.audience)) fail(400, "Choose who the notice is for.");
  if (i.title.trim().length < 3) fail(400, "Give the notice a title.");
  if (i.body.trim().length < 10) fail(400, "Write the notice in at least 10 characters.");
  let department = i.department?.trim() || null;
  if (actor.role === "DEPARTMENT_HEAD") {
    if (i.audience !== "department")
      fail(403, "Heads of department can only post to their own department.");
    department = await departmentOf(actor.id);
    if (!department) fail(400, "Your account has no department on file.");
  }
  if (i.audience === "department" && !department) fail(400, "Choose the department.");
  if (i.audience === "role" && !i.role) fail(400, "Choose the role.");
  let exp: Date | null = null;
  if (i.expiresAt) {
    exp = new Date(i.expiresAt);
    if (Number.isNaN(exp.getTime()) || exp.getTime() < Date.now())
      fail(400, "The expiry must be in the future.");
  }
  const n = await prisma.b9Notice.create({
    data: {
      title: i.title.trim(),
      body: i.body.trim(),
      audience: i.audience,
      department: i.audience === "department" ? department : null,
      role: i.audience === "role" ? (i.role ?? null) : null,
      pinned: !!i.pinned,
      authorId: actor.id,
      expiresAt: exp,
    },
  });
  const users = await prisma.user.findMany({
    where: {
      isActive: true,
      role: { notIn: STAFF_ROLES_EXCLUDED as never[] },
      ...(n.audience === "role" ? { role: n.role as never } : {}),
      ...(n.audience === "department" ? { staff: { department: n.department! } } : {}),
    },
    select: { id: true },
    take: 500,
  });
  await notify(
    users.map((u) => u.id).filter((x) => x !== actor.id),
    `Notice: ${n.title}`,
    n.body.slice(0, 200),
  );
  await audit(actor, "B9_NOTICE_POSTED", n.id, { audience: n.audience });
  return n.id;
}

export async function myNotices(actor: Actor) {
  if (STAFF_ROLES_EXCLUDED.includes(actor.role)) fail(403, "Staff notices are for staff.");
  const dept = await departmentOf(actor.id);
  const rows = await prisma.b9Notice.findMany({
    where: {
      AND: [
        { OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
        {
          OR: [
            { audience: "all_staff" },
            { audience: "department", department: dept || "__none__" },
            { audience: "role", role: actor.role },
            { authorId: actor.id },
          ],
        },
      ],
    },
    orderBy: [{ pinned: "desc" }, { createdAt: "desc" }],
    take: 100,
  });
  const reads = await prisma.b9NoticeRead.findMany({
    where: { userId: actor.id, noticeId: { in: rows.map((r) => r.id) } },
  });
  const seen = new Set(reads.map((r) => r.noticeId));
  const names = await personMap(rows.map((r) => r.authorId));
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    body: r.body,
    audience: r.audience,
    department: r.department,
    role: r.role,
    pinned: r.pinned,
    author: names.get(r.authorId)?.name ?? "Unknown user",
    createdAt: r.createdAt.toISOString(),
    expiresAt: r.expiresAt?.toISOString() ?? null,
    read: seen.has(r.id),
    mine: r.authorId === actor.id,
  }));
}

export async function markRead(actor: Actor, id: string) {
  const n = (await myNotices(actor)).find((x) => x.id === id);
  if (!n) fail(404, "That notice is not addressed to you.");
  await prisma.b9NoticeRead.upsert({
    where: { noticeId_userId: { noticeId: id, userId: actor.id } },
    create: { noticeId: id, userId: actor.id },
    update: {},
  });
  return { ok: true };
}

export async function noticeReach(actor: Actor, id: string) {
  const n = await prisma.b9Notice.findUnique({ where: { id } });
  if (!n) fail(404, "Notice not found.");
  if (n.authorId !== actor.id && !WIDE.includes(actor.role))
    fail(403, "Only the author or management can see who has read a notice.");
  const reads = await prisma.b9NoticeRead.findMany({
    where: { noticeId: id },
    orderBy: { readAt: "asc" },
  });
  const names = await personMap(reads.map((r) => r.userId));
  const targets = await prisma.user.count({
    where: {
      isActive: true,
      role: { notIn: STAFF_ROLES_EXCLUDED as never[] },
      ...(n.audience === "role" ? { role: n.role as never } : {}),
      ...(n.audience === "department" ? { staff: { department: n.department! } } : {}),
    },
  });
  return {
    audience: targets,
    readCount: reads.length,
    readers: reads.map((r) => ({
      name: names.get(r.userId)?.name ?? "Unknown user",
      readAt: r.readAt.toISOString(),
    })),
  };
}
