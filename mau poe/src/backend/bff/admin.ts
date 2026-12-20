import { randomBytes } from "node:crypto";
import { conflict, ensure, forbidden, notFound } from "../core/service";
import { hashPassword } from "../core/crypto";
import type { Role } from "../core/types";
import { C } from "../runtime/collections";
import type { OutboxDoc, PersonDoc, PortfolioDoc, ReviewDoc, StaffDoc } from "../runtime/domain";
import type { UserDoc } from "../services/sec/POE-SEC-022";
import { PROGRAMMES, type ProgrammeDoc } from "./coordinator";
import { personasFor, type Persona } from "./personas";
import type { Ctx } from "./review";

/* ------------------------------------------------------------------------------------------------
 * Administrator workspace: who can do what (users and access), the audit trail, and system health.
 * Role changes and suspensions are written to the audit chain, and a suspended person is refused at
 * sign-in and on every later request (see `suspendedIds`, read by the HTTP layer).
 * ---------------------------------------------------------------------------------------------- */

const ADMIN_ROLES: Role[] = ["system_admin", "institution_admin"];
const AUDIT_ROLES: Role[] = ["system_admin", "institution_admin", "qa_officer", "auditor"];
const has = (c: Ctx, roles: Role[]) => c.actor.roles.some((r) => roles.includes(r));
const needAdmin = (c: Ctx) => {
  if (!has(c, ADMIN_ROLES)) throw forbidden("administrators only");
};

/** The roles an administrator can give. One role per person keeps decisions independent: nobody both assesses and verifies. */
export const ROLE_CHOICES: Array<{ value: Role; persona: Persona }> = [
  { value: "student", persona: "learner" },
  { value: "trainer", persona: "trainer" },
  { value: "internal_assessor", persona: "assessor" },
  { value: "internal_verifier", persona: "verifier" },
  { value: "programme_coordinator", persona: "coordinator" },
  { value: "institution_admin", persona: "admin" },
];
const SUSPENDED = "suspended-actors";
export function suspendedIds(store: Pick<import("../runtime/types").Store, "get">): string[] {
  return store.get<{ ids: string[] }>(C.config, SUSPENDED)?.ids ?? [];
}

interface Person {
  id: string;
  name: string;
  email: string | null;
  roles: Role[];
  programmes: string[];
  username: string | null;
  status: "active" | "suspended" | "invited" | "no_login";
  persona: Persona | null;
  createdAt: string | null;
}

function everyone(c: Ctx): Person[] {
  const st = c.app.store;
  const m = new Map<string, Person>();
  const blank = (id: string): Person => ({
    id,
    name: id,
    email: null,
    roles: [],
    programmes: [],
    username: null,
    status: "no_login",
    persona: null,
    createdAt: null,
  });
  for (const { doc: p } of st.list<PersonDoc>(C.person)) {
    const x = m.get(p.id) ?? blank(p.id);
    x.name = p.name;
    x.email = p.email ?? x.email;
    if (p.kind === "student") {
      x.roles = x.roles.length ? x.roles : ["student"];
      if (p.programmeId) x.programmes = [p.programmeId];
    }
    m.set(p.id, x);
  }
  for (const { doc: s } of st.list<StaffDoc>(C.staff)) {
    const x = m.get(s.id) ?? blank(s.id);
    x.name = s.name;
    x.email = s.email ?? x.email;
    x.roles = s.roles;
    x.programmes = s.programmes ?? [];
    m.set(s.id, x);
  }
  const gone = new Set(suspendedIds(st));
  for (const { doc: u } of st.list<
    UserDoc & { suspended?: boolean; invited?: boolean; name?: string; email?: string }
  >(C.users)) {
    const id = u.actorId ?? u.username.toLowerCase();
    const x = m.get(id) ?? blank(id);
    if (x.name === id && u.name) x.name = u.name;
    x.email = x.email ?? u.email ?? null;
    x.roles = u.roles;
    x.username = u.username;
    x.createdAt = u.createdAt;
    x.status = gone.has(id) || u.suspended ? "suspended" : u.invited ? "invited" : "active";
    m.set(id, x);
  }
  for (const x of m.values()) x.persona = personasFor({ id: x.id, roles: x.roles })[0] ?? null;
  return [...m.values()];
}

const programmeName = (c: Ctx, id: string) =>
  c.app.store.get<ProgrammeDoc>(PROGRAMMES, id)?.name ?? id;

export function adminUsers(c: Ctx, query: URLSearchParams) {
  needAdmin(c);
  const tab = query.get("tab") ?? "all";
  const q = (query.get("q") ?? "").trim().toLowerCase();
  let rows = everyone(c);
  const counts = {
    all: rows.length,
    assessors: rows.filter((r) => r.persona === "assessor").length,
    learners: rows.filter((r) => r.persona === "learner").length,
    invites: rows.filter((r) => r.status === "invited").length,
  };
  if (tab === "assessors") rows = rows.filter((r) => r.persona === "assessor");
  else if (tab === "learners") rows = rows.filter((r) => r.persona === "learner");
  else if (tab === "invites") rows = rows.filter((r) => r.status === "invited");
  if (q)
    rows = rows.filter((r) =>
      `${r.name} ${r.email ?? ""} ${r.username ?? ""}`.toLowerCase().includes(q),
    );
  rows.sort((a, b) => a.name.localeCompare(b.name));
  const programmes = [
    ...new Set([
      ...c.app.store.list<PortfolioDoc>(C.portfolio).map((p) => p.doc.programmeId),
      ...c.app.store.list<ProgrammeDoc>(PROGRAMMES).map((p) => p.id),
    ]),
  ].map((id) => ({ id, name: programmeName(c, id) }));
  return {
    counts,
    programmes,
    roleChoices: ROLE_CHOICES,
    rows: rows.map((r) => ({
      id: r.id,
      name: r.name,
      email: r.email,
      username: r.username,
      role: r.roles[0] ?? null,
      persona: r.persona,
      programmes: r.programmes.map((id) => ({ id, name: programmeName(c, id) })),
      status: r.status,
      canSignIn: !!r.username,
      isYou: r.id === c.actor.id,
    })),
  };
}

export function adminUpdateUser(
  c: Ctx,
  id: string,
  b: { role?: Role; programmes?: string[]; suspended?: boolean },
) {
  needAdmin(c);
  const target = everyone(c).find((x) => x.id === id);
  if (!target) throw notFound("person not found");
  const st = c.app.store;
  const at = c.app.rt.clock().toISOString();
  const changes: string[] = [];
  if (b.role !== undefined) {
    const choice = ROLE_CHOICES.find((r) => r.value === b.role);
    ensure(!!choice, "choose one of the listed roles");
    if (target.id === c.actor.id) throw forbidden("you cannot change your own role");
    if (
      choice!.value === "institution_admin" &&
      !c.actor.roles.includes("system_admin") &&
      !c.actor.roles.includes("institution_admin")
    )
      throw forbidden("only administrators can make administrators");
    const users = st.list<UserDoc>(C.users, (u) => (u.actorId ?? u.username.toLowerCase()) === id);
    for (const u of users) st.put(C.users, u.id, { ...u.doc, roles: [choice!.value] });
    const s = st.get<StaffDoc>(C.staff, id);
    if (choice!.value !== "student")
      st.put(C.staff, id, {
        ...(s ?? {
          id,
          name: target.name,
          active: true,
          capacity: choice!.value === "internal_assessor" ? 12 : 20,
          email: target.email ?? undefined,
        }),
        roles: [choice!.value],
      } as StaffDoc);
    c.app.rt.audit({
      actor: c.actor.id,
      action: "role.changed",
      entity: "user",
      entityId: id,
      data: { from: target.roles, to: [choice!.value] },
    });
    changes.push("role");
  }
  if (b.programmes !== undefined) {
    ensure(Array.isArray(b.programmes) && b.programmes.length <= 20, "choose up to 20 programmes");
    const s = st.get<StaffDoc>(C.staff, id);
    if (s) st.put(C.staff, id, { ...s, programmes: b.programmes });
    else {
      const p = st.get<PersonDoc>(C.person, id);
      if (p) st.put(C.person, id, { ...p, programmeId: b.programmes[0] });
    }
    c.app.rt.audit({
      actor: c.actor.id,
      action: "access.scope_changed",
      entity: "user",
      entityId: id,
      data: { programmes: b.programmes },
    });
    changes.push("programmes");
  }
  if (b.suspended !== undefined) {
    if (target.id === c.actor.id) throw forbidden("you cannot suspend yourself");
    if (!target.username) throw conflict("this person has no sign-in to suspend");
    const ids = new Set(suspendedIds(st));
    if (b.suspended) ids.add(id);
    else ids.delete(id);
    st.put(C.config, SUSPENDED, { ids: [...ids] });
    for (const u of st.list<UserDoc>(
      C.users,
      (x) => (x.actorId ?? x.username.toLowerCase()) === id,
    ))
      st.put(C.users, u.id, { ...u.doc, suspended: b.suspended } as UserDoc);
    c.app.rt.audit({
      actor: c.actor.id,
      action: b.suspended ? "user.suspended" : "user.reinstated",
      entity: "user",
      entityId: id,
    });
    changes.push("status");
  }
  void at;
  return {
    changed: changes,
    user: adminUsers(c, new URLSearchParams()).rows.find((r) => r.id === id) ?? null,
  };
}

/** Gives a person a sign-in. The temporary password is shown once, to the administrator, and only its hash is kept. */
export function adminInvite(
  c: Ctx,
  b: { name?: string; email?: string; username?: string; role?: Role; programmes?: string[] },
) {
  needAdmin(c);
  const name = (b.name ?? "").trim();
  const email = (b.email ?? "").trim().toLowerCase();
  ensure(name.length >= 2, "enter the person's full name");
  ensure(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), "enter a valid email address");
  const choice = ROLE_CHOICES.find((r) => r.value === b.role);
  ensure(!!choice, "choose a role");
  const username = (b.username?.trim() || email.split("@")[0])
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, "");
  ensure(username.length >= 3, "the username needs at least 3 letters or digits");
  if (c.app.store.get(C.users, username)) throw conflict("that username is already taken");
  const id = username;
  const at = c.app.rt.clock().toISOString();
  const temp = randomBytes(9).toString("base64url");
  c.app.store.put(C.users, username, {
    username,
    actorId: id,
    roles: [choice!.value],
    passwordHash: hashPassword(temp),
    mfa: null,
    createdAt: at,
    invited: true,
    name,
    email,
  } as UserDoc);
  if (choice!.value === "student")
    c.app.store.put(C.person, id, {
      id,
      name,
      email,
      kind: "student",
      programmeId: b.programmes?.[0],
    } satisfies PersonDoc);
  else
    c.app.store.put(C.staff, id, {
      id,
      name,
      email,
      roles: [choice!.value],
      active: true,
      capacity: choice!.value === "internal_assessor" ? 12 : 20,
      programmes: b.programmes ?? [],
    } satisfies StaffDoc);
  c.app.rt.audit({
    actor: c.actor.id,
    action: "user.invited",
    entity: "user",
    entityId: id,
    data: { role: choice!.value },
  });
  return { id, username, temporaryPassword: temp };
}

/* ------------------------------------------------------------------ audit & health */
export function adminAudit(c: Ctx, query: URLSearchParams) {
  if (!has(c, AUDIT_ROLES)) throw forbidden("not an audit role");
  const q = (query.get("q") ?? "").trim().toLowerCase();
  const limit = Math.min(200, Math.max(10, Number(query.get("limit") ?? 100)));
  const all = c.app.store
    .list<{
      seq: number;
      at: string;
      payload: {
        actor?: string;
        action?: string;
        entity?: string;
        entityId?: string;
        data?: unknown;
      };
    }>(C.audit)
    .filter((x) => x.id !== "head")
    .sort((a, b) => b.id.localeCompare(a.id));
  const rows = (
    q
      ? all.filter((x) =>
          `${x.doc.payload?.action} ${x.doc.payload?.actor} ${x.doc.payload?.entityId}`
            .toLowerCase()
            .includes(q),
        )
      : all
  )
    .slice(0, limit)
    .map((x) => ({
      seq: x.doc.seq,
      at: x.doc.at,
      actor: x.doc.payload?.actor ?? null,
      action: x.doc.payload?.action ?? "",
      entity: x.doc.payload?.entity ?? null,
      entityId: x.doc.payload?.entityId ?? null,
    }));
  return { total: all.length, rows };
}

export function adminHealth(c: Ctx) {
  needAdmin(c);
  const st = c.app.store;
  const last =
    st
      .list<{
        at: string;
        status: string;
        probes: Array<{ name: string; ok: boolean; detail?: string }>;
      }>(C.health)
      .sort((a, b) => b.id.localeCompare(a.id))[0]?.doc ?? null;
  const out = st.list<OutboxDoc>(C.outbox).map((x) => x.doc);
  const backup =
    st
      .list<{ at?: string; status?: string; finishedAt?: string }>(C.backups)
      .sort((a, b) => b.id.localeCompare(a.id))[0]?.doc ?? null;
  return {
    status: last?.status ?? "unknown",
    checkedAt: last?.at ?? null,
    probes: last?.probes ?? [],
    queue: {
      pending: out.filter((o) => o.status === "pending").length,
      failed: out.filter((o) => o.status === "failed").length,
      sent: out.filter((o) => o.status === "sent").length,
    },
    lastBackup: backup
      ? { at: backup.finishedAt ?? backup.at ?? null, status: backup.status ?? null }
      : null,
    totals: {
      users: st.list(C.users).length,
      portfolios: st.list(C.portfolio).length,
      openReviews: st.list<ReviewDoc>(C.review, (r) => r.status === "open").length,
    },
  };
}
