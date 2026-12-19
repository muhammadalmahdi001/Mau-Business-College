// A38 PRV002 — data collection-purpose documentation, learner-facing. For each form (application, enrolment, support request…) staff list the inventory fields it collects; the learner sees, in plain
// words, what is asked, why, on what basis, and which items are optional. Fields must exist in the data inventory (FieldInventoryEntry) so a notice can never promise something undocumented.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { noticeLines, noticeProblem, type Inv } from "./a38-prv-rules.js";
const WRITE = ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "REGISTRAR", "QA_OFFICER"];
const inv = async (): Promise<Inv[]> =>
  (await prisma.fieldInventoryEntry.findMany({ take: 5000 })).map((e) => ({
    model: e.model,
    field: e.field,
    purpose: e.purpose,
    legalBasis: e.legalBasis,
    required: e.required,
  }));
export async function save(
  actor: { id: string; role: string },
  n: { formKey: string; title: string; fields: string[]; publish?: boolean },
  now = new Date(),
) {
  if (!WRITE.includes(actor.role)) return fail(403, "Not allowed.");
  const bad =
    noticeProblem(n.title, n.fields) ??
    (!/^[a-z][a-z0-9._-]{2,50}$/.test(n.formKey)
      ? "Form keys are lowercase, e.g. application.form."
      : null);
  if (bad) return fail(400, bad);
  const { missing } = noticeLines(await inv(), n.fields);
  if (missing.length)
    return fail(
      400,
      `Not in the data inventory yet: ${missing.slice(0, 5).join(", ")}. Document the field's purpose first.`,
    );
  const prev = await prisma.collectionNotice.findUnique({ where: { formKey: n.formKey } }),
    changed =
      !prev || JSON.stringify(prev.fields) !== JSON.stringify(n.fields) || prev.title !== n.title;
  const row = await prisma.collectionNotice.upsert({
    where: { formKey: n.formKey },
    create: {
      formKey: n.formKey,
      title: n.title.trim(),
      fields: n.fields as never,
      publishedAt: n.publish ? now : null,
      updatedById: actor.id,
    },
    update: {
      title: n.title.trim(),
      fields: n.fields as never,
      version: changed ? (prev?.version ?? 0) + 1 : prev!.version,
      publishedAt: n.publish ? now : (prev?.publishedAt ?? null),
      updatedById: actor.id,
    },
  });
  await audit(actor.id, "PRIVACY_NOTICE_SAVED", "CollectionNotice", row.id, {
    formKey: n.formKey,
    version: row.version,
  });
  return row;
}
export async function forForm(formKey: string) {
  const n = await prisma.collectionNotice.findUnique({ where: { formKey } });
  if (!n || !n.publishedAt) return fail(404, "There is no notice for this form.");
  const { lines } = noticeLines(await inv(), n.fields as string[]);
  return {
    formKey,
    title: n.title,
    version: n.version,
    publishedAt: n.publishedAt,
    whatWeAsk: lines,
    yourRights: [
      "See the data we hold about you",
      "Ask us to correct it",
      "Ask us to delete what the law lets us delete",
      "Withdraw consent at any time",
      "Complain to the Office of the Data Protection Commissioner",
    ],
  };
}
export async function published() {
  const rows = await prisma.collectionNotice.findMany({
    where: { publishedAt: { not: null } },
    orderBy: { title: "asc" },
    take: 100,
  });
  return rows.map((r) => ({
    formKey: r.formKey,
    title: r.title,
    version: r.version,
    items: (r.fields as string[]).length,
  }));
}
export async function unnoticedFields(actor: { role: string }) {
  if (!WRITE.includes(actor.role) && actor.role !== "AUDITOR") return fail(403, "Not allowed.");
  const [entries, notices] = await Promise.all([
    inv(),
    prisma.collectionNotice.findMany({ take: 200 }),
  ]);
  const covered = new Set(notices.flatMap((n) => n.fields as string[]));
  return entries
    .filter((e) => !covered.has(`${e.model}.${e.field}`))
    .map((e) => `${e.model}.${e.field}`)
    .slice(0, 500);
}
