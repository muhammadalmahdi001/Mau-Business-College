// A44 COL027 — collaboration activity exports: a trainer exports forum posts, group contributions or group membership for a course as a table (csv, pdf or xlsx); cells are protected against spreadsheet formula injection and anonymous authors stay anonymous.
import { prisma } from "./prisma.js";
import { csvSafe, contributionShares } from "./a44-col-rules.js";
import { fail, mustTeachCourse, namesOf, asTableOf, type Actor } from "./a44-kit.js";

export const SCOPES = ["forum", "contributions", "membership"] as const;
export async function table(actor: Actor, courseId: string, scope: string) {
  await mustTeachCourse(actor, courseId);
  if (scope === "forum") {
    const ts = await prisma.a44Topic.findMany({
      where: { courseId },
      select: { id: true, title: true },
      take: 300,
    });
    const metas = await prisma.a44PostMeta.findMany({
      where: { topicId: { in: ts.map((t) => t.id) } },
      take: 10_000,
    });
    const posts = await prisma.forumPost.findMany({
      where: { id: { in: metas.map((m) => m.postId) } },
      orderBy: { createdAt: "asc" },
      take: 10_000,
    });
    const names = await namesOf(posts.map((p) => p.authorId));
    const mo = new Map(metas.map((m) => [m.postId, m]));
    const to = new Map(ts.map((t) => [t.id, t.title]));
    return asTableOf(
      "col-forum",
      "Forum activity",
      [
        { key: "topic", label: "Topic" },
        { key: "author", label: "Author" },
        { key: "type", label: "Type" },
        { key: "words", label: "Words" },
        { key: "edited", label: "Edited" },
        { key: "hidden", label: "Hidden" },
        { key: "at", label: "Posted" },
      ],
      posts.map((p) => {
        const m = mo.get(p.id)!;
        return {
          topic: csvSafe(to.get(m.topicId ?? "")),
          author: csvSafe(
            m.anonymous ? (m.alias ?? "Anonymous") : (names.get(p.authorId) ?? "A member"),
          ),
          type: p.parentId ? "reply" : "post",
          words: p.body.split(/\s+/).filter(Boolean).length,
          edited: m.editCount > 0 ? "yes" : "no",
          hidden: m.hidden ? "yes" : "no",
          at: p.createdAt,
        };
      }),
      "Anonymous posts show their alias, never the author.",
    );
  }
  const groups = await prisma.a44Group.findMany({ where: { courseId }, take: 300 });
  if (scope === "contributions") {
    const members = await prisma.a44GroupMember.findMany({
      where: { groupId: { in: groups.map((g) => g.id) }, status: "active" },
      take: 5000,
    });
    const rows = await prisma.a44Contribution.findMany({
      where: { groupId: { in: groups.map((g) => g.id) } },
      select: { groupId: true, userId: true, kind: true, units: true },
      take: 20_000,
    });
    const names = await namesOf(members.map((m) => m.userId));
    const out: Record<string, unknown>[] = [];
    for (const g of groups)
      for (const s of contributionShares(
        rows.filter((r) => r.groupId === g.id),
        members.filter((m) => m.groupId === g.id).map((m) => m.userId),
      ))
        out.push({
          group: csvSafe(g.name),
          member: csvSafe(names.get(s.userId) ?? "Member"),
          points: s.points,
          share: s.share,
        });
    return asTableOf(
      "col-contrib",
      "Group contributions",
      [
        { key: "group", label: "Group" },
        { key: "member", label: "Member" },
        { key: "points", label: "Points" },
        { key: "share", label: "Share %" },
      ],
      out,
    );
  }
  if (scope === "membership") {
    const ms = await prisma.a44GroupMember.findMany({
      where: { groupId: { in: groups.map((g) => g.id) } },
      take: 10_000,
    });
    const names = await namesOf(ms.map((m) => m.userId));
    const gn = new Map(groups.map((g) => [g.id, g]));
    return asTableOf(
      "col-members",
      "Group membership",
      [
        { key: "group", label: "Group" },
        { key: "kind", label: "Type" },
        { key: "member", label: "Member" },
        { key: "role", label: "Role" },
        { key: "status", label: "Status" },
        { key: "joined", label: "Joined" },
        { key: "left", label: "Left" },
      ],
      ms.map((m) => ({
        group: csvSafe(gn.get(m.groupId)?.name),
        kind: gn.get(m.groupId)?.kind,
        member: csvSafe(names.get(m.userId) ?? "Member"),
        role: m.role,
        status: m.status,
        joined: m.joinedAt,
        left: m.leftAt,
      })),
    );
  }
  return fail(400, `Scope must be one of: ${SCOPES.join(", ")}.`);
}
