// B6 vendor register: DPR-045 risk assessment, DPR-046 agreement records, DPR-047 subprocessor approval. Approval is blocked until a complete agreement exists.
import { prisma } from "./prisma.js";
import { audit, fail, nameOf, notify, people, type Actor } from "./gov-common.js";
import { DPR_DECIDE, DPR_READ, DPR_WORK } from "./b4-dpr-service.js";
import { may, clean, names } from "./b6-util.js";
import * as R from "./b6-ven-rules.js";

const read = (a: Actor) =>
  may(
    DPR_READ,
    a,
    "The vendor register is for the data protection team, the Principal and auditors.",
  );
const work = (a: Actor) => may(DPR_WORK, a, "Auditors can read the register but not change it.");
const toAgr = (a: any): R.Agreement => ({
  kind: a.kind,
  signedAt: a.signedAt,
  expiresAt: a.expiresAt,
  clauses: a.clauses as Record<string, boolean>,
  breachNoticeHours: a.breachNoticeHours,
});
const bestOf = (as: any[]) => {
  const dpa = as
    .filter((a) => a.kind === "dpa")
    .sort((x, y) => y.signedAt.getTime() - x.signedAt.getTime())[0];
  return dpa ?? as[0] ?? null;
};

export async function options(actor: Actor) {
  read(actor);
  return {
    factors: R.FACTORS,
    clauses: R.CLAUSES,
    kinds: R.KINDS,
    maxBreachHours: R.MAX_BREACH_HOURS,
    canWork: DPR_WORK.includes(actor.role as never),
    canApprove: DPR_DECIDE.includes(actor.role as never),
  };
}
export async function board(actor: Actor) {
  read(actor);
  const now = new Date();
  const [vs, as, subs] = await Promise.all([
    prisma.b6Vendor.findMany({ orderBy: [{ riskScore: "desc" }, { name: "asc" }], take: 200 }),
    prisma.b6VendorAgreement.findMany({ orderBy: { signedAt: "desc" } }),
    prisma.b6Subprocessor.findMany({ orderBy: { proposedAt: "desc" } }),
  ]);
  const who = await people(
    [...vs.map((v) => v.ownerId), ...subs.map((s) => s.decidedById ?? "")].filter(Boolean),
  );
  const items = vs.map((v) => {
    const mine = as.filter((a) => a.vendorId === v.id);
    const best = bestOf(mine);
    const c = R.completeness(best ? toAgr(best) : null);
    const approval = R.approvalProblem(v.riskLevel, best ? toAgr(best) : null, v.crossBorder, now);
    return {
      id: v.id,
      name: v.name,
      service: v.service,
      country: v.country,
      crossBorder: v.crossBorder,
      dataCategories: names(v.dataCategories),
      riskScore: v.riskScore,
      riskLevel: v.riskLevel,
      status: v.status,
      owner: nameOf(who, v.ownerId),
      reviewDue: v.reviewDue,
      reviewOverdue: v.reviewDue.getTime() < now.getTime(),
      agreements: mine.map((a) => ({
        id: a.id,
        kind: a.kind,
        signedAt: a.signedAt,
        expiresAt: a.expiresAt,
        state: R.expiryState(a.expiresAt, now),
        breachNoticeHours: a.breachNoticeHours,
        ref: a.ref,
      })),
      completeness: c,
      blocker: v.status === "approved" ? null : approval,
      subprocessors: subs
        .filter((s) => s.vendorId === v.id)
        .map((s) => ({
          id: s.id,
          name: s.name,
          service: s.service,
          country: s.country,
          status: s.status,
          proposedAt: s.proposedAt,
          decidedBy: s.decidedById ? nameOf(who, s.decidedById) : null,
          decisionNote: s.decisionNote,
        })),
    };
  });
  return {
    items,
    tally: {
      total: vs.length,
      approved: vs.filter((v) => v.status === "approved").length,
      high: vs.filter((v) => v.riskLevel === "high" && v.status !== "exited").length,
      noAgreement: items.filter((i) => i.status !== "exited" && !i.completeness.ok).length,
      expiring: items.filter((i) =>
        i.agreements.some((a) => a.state === "expiring" || a.state === "expired"),
      ).length,
      subprocessorsWaiting: subs.filter((s) => s.status === "proposed").length,
    },
  };
}
export async function assess(
  actor: Actor,
  i: {
    name: string;
    service: string;
    country: string;
    dataCategories: string[];
    factors: R.Factors;
  },
) {
  work(actor);
  const name = clean(i.name);
  if (name.length < 2) fail(400, "Enter the supplier's name.");
  if (clean(i.service).length < 10)
    fail(400, "Describe what the supplier does for the college (10 characters or more).");
  if (clean(i.country).length < 2) fail(400, "Enter the country where the data is held.");
  if (i.dataCategories.length === 0) fail(400, "Choose the kinds of data they handle.");
  const bad = R.factorProblem(i.factors);
  if (bad) fail(400, bad);
  const exists = await prisma.b6Vendor.findFirst({
    where: { name: { equals: name, mode: "insensitive" } },
  });
  if (exists) fail(409, "That supplier is already in the register. Re-assess it instead.");
  const score = R.scoreOf(i.factors);
  const level = R.levelOf(score);
  const v = await prisma.b6Vendor.create({
    data: {
      name,
      service: clean(i.service),
      country: clean(i.country),
      dataCategories: i.dataCategories as never,
      factors: i.factors as never,
      riskScore: score,
      riskLevel: level,
      crossBorder: !R.isKenya(i.country),
      ownerId: actor.id,
      reviewDue: R.reviewDue(new Date(), level),
    },
  });
  await audit(actor, "VENDOR_ASSESSED", "B6Vendor", v.id, { name, score, level });
  return { id: v.id, riskScore: score, riskLevel: level };
}
export async function reassess(actor: Actor, id: string, factors: R.Factors, note: string) {
  work(actor);
  const v = await prisma.b6Vendor.findUnique({ where: { id } });
  if (!v) fail(404, "That supplier does not exist.");
  const bad = R.factorProblem(factors);
  if (bad) fail(400, bad);
  if (clean(note).length < 15) fail(400, "Say what changed (15 characters or more).");
  const score = R.scoreOf(factors);
  const level = R.levelOf(score);
  await prisma.b6Vendor.update({
    where: { id },
    data: {
      factors: factors as never,
      riskScore: score,
      riskLevel: level,
      reviewDue: R.reviewDue(new Date(), level),
      ...(v.status === "approved" && level === "high" && v.riskLevel !== "high"
        ? { status: "assessed" }
        : {}),
    },
  });
  await audit(actor, "VENDOR_REASSESSED", "B6Vendor", id, {
    from: v.riskScore,
    to: score,
    note: clean(note),
  });
  return {
    riskScore: score,
    riskLevel: level,
    backToAssessed: v.status === "approved" && level === "high" && v.riskLevel !== "high",
  };
}
export async function recordAgreement(
  actor: Actor,
  vendorId: string,
  i: {
    kind: string;
    signedAt: Date;
    expiresAt?: Date | null;
    clauses: Record<string, boolean>;
    breachNoticeHours?: number | null;
    ref?: string | null;
  },
) {
  work(actor);
  const v = await prisma.b6Vendor.findUnique({ where: { id: vendorId } });
  if (!v) fail(404, "That supplier does not exist.");
  const a: R.Agreement = {
    kind: i.kind,
    signedAt: i.signedAt,
    expiresAt: i.expiresAt ?? null,
    clauses: Object.fromEntries(R.CLAUSES.map((c) => [c.id, !!i.clauses[c.id]])),
    breachNoticeHours: i.breachNoticeHours ?? null,
  };
  if (a.clauses.breachNotice === undefined)
    a.clauses.breachNotice = a.clauses.breachNotice ?? false;
  const bad = R.agreementProblem(
    { ...a, clauses: { ...a.clauses, breachNotice: !!a.clauses.breachNotice } },
    v.crossBorder,
    new Date(),
  );
  if (bad) fail(400, bad);
  const row = await prisma.b6VendorAgreement.create({
    data: {
      vendorId,
      kind: a.kind,
      signedAt: a.signedAt,
      expiresAt: a.expiresAt,
      clauses: a.clauses as never,
      breachNoticeHours: a.breachNoticeHours,
      ref: i.ref ? clean(i.ref) : null,
      recordedById: actor.id,
    },
  });
  await audit(actor, "VENDOR_AGREEMENT_RECORDED", "B6VendorAgreement", row.id, {
    vendor: v.name,
    kind: a.kind,
    complete: R.completeness(a).ok,
  });
  return { id: row.id, completeness: R.completeness(a) };
}
export async function setStatus(
  actor: Actor,
  id: string,
  status: "approved" | "suspended" | "exited",
  note: string,
) {
  may(DPR_DECIDE, actor, "Only the Principal or Deputy Principal approves a supplier.");
  const v = await prisma.b6Vendor.findUnique({ where: { id } });
  if (!v) fail(404, "That supplier does not exist.");
  if (v.status === "exited") fail(409, "This supplier has exited.");
  if (clean(note).length < 10) fail(400, "Give a reason (10 characters or more).");
  if (status === "approved") {
    const as = await prisma.b6VendorAgreement.findMany({ where: { vendorId: id } });
    const best = bestOf(as);
    const bad = R.approvalProblem(
      v.riskLevel,
      best ? toAgr(best) : null,
      v.crossBorder,
      new Date(),
    );
    if (bad) fail(409, bad);
  }
  await prisma.b6Vendor.update({ where: { id }, data: { status } });
  await audit(actor, `VENDOR_${status.toUpperCase()}`, "B6Vendor", id, {
    name: v.name,
    note: clean(note),
  });
  await notify([v.ownerId], `Supplier ${status}: ${v.name}`, clean(note));
  return { status };
}
export async function proposeSubprocessor(
  actor: Actor,
  vendorId: string,
  i: { name: string; service: string; country: string },
) {
  work(actor);
  const v = await prisma.b6Vendor.findUnique({ where: { id: vendorId } });
  if (!v) fail(404, "That supplier does not exist.");
  if (v.status === "exited") fail(409, "This supplier has exited.");
  if (clean(i.name).length < 2 || clean(i.service).length < 8 || clean(i.country).length < 2)
    fail(400, "Enter the subprocessor's name, what it does (8+ characters) and its country.");
  const dup = await prisma.b6Subprocessor.findFirst({
    where: {
      vendorId,
      name: { equals: clean(i.name), mode: "insensitive" },
      status: { in: ["proposed", "approved"] },
    },
  });
  if (dup) fail(409, "That subprocessor is already listed.");
  const row = await prisma.b6Subprocessor.create({
    data: { vendorId, name: clean(i.name), service: clean(i.service), country: clean(i.country) },
  });
  await audit(actor, "SUBPROCESSOR_PROPOSED", "B6Subprocessor", row.id, {
    vendor: v.name,
    name: row.name,
  });
  const d = await prisma.user.findMany({
    where: { role: { in: [...DPR_DECIDE] as never[] }, isActive: true },
    select: { id: true },
  });
  await notify(
    d.map((u) => u.id),
    `Subprocessor to decide: ${row.name}`,
    `${v.name} wants to use ${row.name} (${row.country}). Answer within ${R.OBJECTION_DAYS} days.`,
  );
  return { id: row.id };
}
export async function decideSubprocessor(
  actor: Actor,
  id: string,
  status: "approved" | "objected" | "removed",
  note: string,
) {
  may(DPR_DECIDE, actor, "Only the Principal or Deputy Principal decides a subprocessor.");
  const s = await prisma.b6Subprocessor.findUnique({ where: { id } });
  if (!s) fail(404, "That subprocessor does not exist.");
  if (status === "removed" ? s.status !== "approved" : s.status !== "proposed")
    fail(409, `A ${s.status} subprocessor cannot be set to ${status}.`);
  if (status !== "approved" && clean(note).length < 10)
    fail(400, "Give a reason (10 characters or more).");
  await prisma.b6Subprocessor.update({
    where: { id },
    data: {
      status,
      decidedById: actor.id,
      decidedAt: new Date(),
      decisionNote: clean(note) || null,
    },
  });
  await audit(actor, `SUBPROCESSOR_${status.toUpperCase()}`, "B6Subprocessor", id, {
    name: s.name,
  });
  return { status };
}
