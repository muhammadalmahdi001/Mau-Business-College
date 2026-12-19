// A37 SUP024 — guided troubleshooting. Staff build decision trees (questions with 2–6 choices → more questions, an answer, or "escalate"); the builder refuses loops, dead ends, unreachable
// steps and missing targets. A learner walks a published flow step by step; reaching an answer records "resolved", reaching "escalate" opens a ticket pre-filled with the whole path so
// nobody has to repeat what was already tried. Runs feed the analytics deflection figure.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { flowProblem, nextStep, pathToTicketText, type TNode } from "./a37-sup-rules.js";
import { createTicket } from "./support-service.js";
const EDIT = ["SUPER_ADMIN", "COUNSELLOR", "ICT_ADMIN", "REGISTRAR", "QA_OFFICER"];
export async function saveFlow(
  actor: { id: string; role: string },
  f: {
    slug: string;
    title: string;
    category: string;
    startId: string;
    nodes: TNode[];
    published?: boolean;
  },
) {
  if (!EDIT.includes(actor.role)) return fail(403, "Not allowed.");
  if (!/^[a-z0-9-]{3,50}$/.test(f.slug))
    return fail(400, "Slug: lowercase letters, digits and hyphens.");
  const bad = flowProblem(f.nodes, f.startId);
  if (bad) return fail(400, bad);
  if (f.published === true && f.title.trim().length < 5) return fail(400, "Give the flow a title.");
  const prev = await prisma.troubleshootFlow.findUnique({ where: { slug: f.slug } });
  const data = {
    title: f.title.trim(),
    category: f.category,
    startId: f.startId,
    nodes: f.nodes as never,
    published: !!f.published,
  };
  const row = prev
    ? await prisma.troubleshootFlow.update({
        where: { slug: f.slug },
        data: { ...data, version: prev.version + 1 },
      })
    : await prisma.troubleshootFlow.create({
        data: { ...data, slug: f.slug, createdById: actor.id },
      });
  await audit(actor.id, "TROUBLESHOOT_FLOW_SAVED", "TroubleshootFlow", row.id, {
    slug: f.slug,
    version: row.version,
  });
  return { id: row.id, slug: row.slug, version: row.version };
}
export const flows = async () =>
  prisma.troubleshootFlow.findMany({
    where: { published: true },
    orderBy: { title: "asc" },
    select: { slug: true, title: true, category: true },
  });
export const allFlows = async (actor: { role: string }) =>
  EDIT.includes(actor.role)
    ? prisma.troubleshootFlow.findMany({ orderBy: { title: "asc" }, take: 200 })
    : fail(403, "Not allowed.");
const view = (n: TNode) => ({
  id: n.id,
  type: n.type,
  text: n.text,
  options:
    n.type === "question" ? n.options?.map((o, i) => ({ index: i, label: o.label })) : undefined,
});
export async function start(actor: { id: string }, slug: string) {
  const f =
    (await prisma.troubleshootFlow.findFirst({ where: { slug, published: true } })) ??
    fail(404, "That guide is not available.");
  const nodes = f.nodes as unknown as TNode[];
  const run = await prisma.troubleshootRun.create({
    data: { flowId: f.id, userId: actor.id, path: [{ id: f.startId }] as never },
  });
  return { runId: run.id, step: view(nodes.find((n) => n.id === f.startId)!) };
}
export async function answer(actor: { id: string; role: string }, runId: string, choice: number) {
  const run =
    (await prisma.troubleshootRun.findFirst({ where: { id: runId, userId: actor.id } })) ??
    fail(404, "Run not found.");
  if (run.outcome !== "in_progress") return fail(409, "This guide is finished.");
  const f = await prisma.troubleshootFlow.findUniqueOrThrow({ where: { id: run.flowId } }),
    nodes = f.nodes as unknown as TNode[],
    path = run.path as unknown as { id: string; choice?: number }[],
    cur = path[path.length - 1];
  const nxt = nextStep(nodes, cur.id, choice);
  if (!nxt) return fail(400, "That choice is not available.");
  path[path.length - 1] = { id: cur.id, choice };
  path.push({ id: nxt.id });
  if (nxt.type === "question") {
    await prisma.troubleshootRun.update({ where: { id: runId }, data: { path: path as never } });
    return { step: view(nxt) };
  }
  if (nxt.type === "answer") {
    await prisma.troubleshootRun.update({
      where: { id: runId },
      data: { path: path as never, outcome: "resolved" },
    });
    return { step: view(nxt), outcome: "resolved", askFeedback: true };
  }
  const t = await createTicket(
    { id: actor.id, role: actor.role } as never,
    {
      subject: `Needs help: ${f.title}`.slice(0, 120),
      body: `The guided troubleshooting "${f.title}" did not solve this.\n\nWhat was tried:\n${pathToTicketText(nodes, path)}`,
      category: f.category,
    } as never,
  ).catch(() => null);
  await prisma.troubleshootRun.update({
    where: { id: runId },
    data: {
      path: path as never,
      outcome: "escalated",
      ticketId: (t as { id?: string } | null)?.id ?? null,
    },
  });
  return {
    step: view(nxt),
    outcome: "escalated",
    ticketId: (t as { id?: string } | null)?.id ?? null,
  };
}
export async function abandon(actor: { id: string }, runId: string) {
  await prisma.troubleshootRun.updateMany({
    where: { id: runId, userId: actor.id, outcome: "in_progress" },
    data: { outcome: "abandoned" },
  });
  return { abandoned: true };
}
export async function stats(actor: { role: string }) {
  if (!EDIT.includes(actor.role)) return fail(403, "Not allowed.");
  const g = await prisma.troubleshootRun.groupBy({
    by: ["flowId", "outcome"],
    _count: { _all: true },
  });
  const flows = await prisma.troubleshootFlow.findMany({
    select: { id: true, title: true },
    take: 200,
  });
  return flows.map((f) => ({
    title: f.title,
    ...Object.fromEntries(
      ["resolved", "escalated", "abandoned", "in_progress"].map((o) => [
        o,
        g.find((x) => x.flowId === f.id && x.outcome === o)?._count._all ?? 0,
      ]),
    ),
  }));
}
