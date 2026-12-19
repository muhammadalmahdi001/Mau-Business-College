// A41 PORT014 — portfolio export. The learner (or a staff reviewer allowed by visibility) exports a portfolio as PDF, XLSX or JSON: each item with section, category, review status, tags, the outcomes it evidences and the number of feedback comments. Items the viewer may not see are left out; each export is written to the access log.
import { prisma } from "./prisma.js";
import { exportTable } from "./a41-port-rules.js";
import { canView } from "./portfolio-visibility-setting-service.js";
import { fail, type Actor } from "./a41-kit.js";
import { logAccess, studentOfUser } from "./portfolio-kit.js";
export async function build(actor: Actor, studentId?: string, now = new Date()) {
  const owner =
    studentId && actor.role !== "STUDENT"
      ? await prisma.student.findUnique({
          where: { id: studentId },
          select: { id: true, fullName: true },
        })
      : await studentOfUser(actor.id);
  if (!owner) return fail(404, "Learner not found.");
  const items = await prisma.portfolioItem.findMany({
    where: { studentId: owner.id },
    orderBy: { addedAt: "asc" },
    take: 300,
  });
  const rows = [];
  const [tags, maps, fb, links, secs, outs] = await Promise.all([
    prisma.portfolioTag.findMany({ where: { itemId: { in: items.map((i) => i.id) } } }),
    prisma.portfolioOutcomeMap.findMany({ where: { itemId: { in: items.map((i) => i.id) } } }),
    prisma.portfolioFeedback.groupBy({
      by: ["itemId"],
      where: { itemId: { in: items.map((i) => i.id) } },
      _count: { _all: true },
    }),
    prisma.portfolioSectionItem.findMany({ where: { itemId: { in: items.map((i) => i.id) } } }),
    prisma.portfolioSection.findMany({ where: { studentId: owner.id } }),
    prisma.learningOutcome.findMany({ select: { id: true, code: true }, take: 3000 }),
  ]);
  const secName = new Map(secs.map((s) => [s.id, s.title])),
    code = new Map(outs.map((o) => [o.id, o.code]));
  for (const it of items) {
    const v = await canView(actor, it.id);
    if (!v.ok) continue;
    rows.push({
      title: it.title,
      category: it.category,
      section:
        links
          .filter((l) => l.itemId === it.id)
          .map((l) => secName.get(l.sectionId))
          .filter(Boolean)
          .join(", ") || "Unsorted",
      status: it.reviewStatus,
      tags: tags.filter((t) => t.itemId === it.id).map((t) => t.tag),
      outcomes: maps
        .filter((m) => m.itemId === it.id)
        .map((m) => code.get(m.outcomeId) ?? m.outcomeId),
      feedback: fb.find((f) => f.itemId === it.id)?._count._all ?? 0,
      added: it.addedAt,
    });
  }
  await logAccess(actor, owner.id, null, "export", "export");
  return { table: exportTable(rows, owner.fullName, now), owner: owner.fullName };
}
export async function file(actor: Actor, format: "pdf" | "xlsx" | "json", studentId?: string) {
  const { table, owner } = await build(actor, studentId),
    name = `portfolio-${owner.replace(/\W+/g, "-").toLowerCase()}`;
  const body = table.rows.map((r) => table.columns.map((c) => String(r[c.key] ?? "")));
  if (format === "pdf") {
    const { tablePdf } = await import("./simple-pdf.js");
    return {
      name: `${name}.pdf`,
      type: "application/pdf",
      data: tablePdf(
        table.title,
        table.note ?? "",
        table.columns.map((c) => c.label),
        body,
      ),
    };
  }
  if (format === "xlsx") {
    const { tableXlsx } = await import("./simple-xlsx.js");
    return {
      name: `${name}.xlsx`,
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      data: tableXlsx(
        "Portfolio",
        table.columns.map((c) => c.label),
        body,
      ),
    };
  }
  return {
    name: `${name}.json`,
    type: "application/json",
    data: Buffer.from(JSON.stringify(table.rows, null, 2)),
  };
}
