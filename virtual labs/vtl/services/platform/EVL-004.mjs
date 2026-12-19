import { svc, f } from "../../core/define.mjs";
import { need, forbid, round, sum, mean, sha, hmac, rng, VErr } from "../../core/util.mjs";
export default svc({
  id: "EVL-004",
  lab: "EVLAB",
  title: "Practical submission with version history",
  summary:
    "Learners submit work as hash-chained versions (parent hash, size, line diff vs previous); locked once a trainer records a competent decision; resubmission limited and fully traceable.",
  stateful: true,
  fields: [
    f("action", "text", "submit", "submit | list | diff"),
    f("taskId", "text", "IPL-048-evidence"),
    f("content", "area", "Network design report v1: VLSM plan for 3 sites..."),
    f("note", "text", "First attempt"),
    f("vA", "number", 1),
    f("vB", "number", 2),
    f("maxVersions", "number", 10),
  ],
  run(i, ctx) {
    need(/^[\w.-]{1,60}$/.test(i.taskId), "taskId: letters, digits, . - _");
    const key = `svc:EVL-004:${i.taskId}`,
      S = ctx.ws.get(key) || { versions: [], status: "draft", feedback: [] };
    if (i.action === "list")
      return {
        taskId: i.taskId,
        status: S.status,
        versions: S.versions.map(({ content, ...v }) => ({
          ...v,
          sha: v.sha.slice(0, 12),
          parent: v.parent?.slice(0, 12),
        })),
        feedback: S.feedback,
      };
    if (i.action === "diff") {
      const a = S.versions.find((v) => v.v === i.vA),
        b = S.versions.find((v) => v.v === i.vB);
      need(a && b, "Both versions must exist");
      const A = a.content.split("\n"),
        B = b.content.split("\n");
      return {
        from: i.vA,
        to: i.vB,
        added: B.filter((l) => !A.includes(l)),
        removed: A.filter((l) => !B.includes(l)),
        unchangedLines: B.filter((l) => A.includes(l)).length,
      };
    }
    need(i.action === "submit", "action must be submit, list or diff");
    if (S.status === "competent")
      throw new VErr(
        "Task is locked: already assessed COMPETENT. Appeals go through the trainer.",
        undefined,
        409,
      );
    if (S.versions.length >= i.maxVersions)
      throw new VErr(`Submission limit (${i.maxVersions}) reached`, undefined, 409);
    need(String(i.content).trim().length >= 10, "content too short to be evidence");
    const last = S.versions.at(-1),
      hsh = sha(i.content);
    if (last?.sha === hsh)
      throw new VErr(
        "Identical to your previous version: change something before resubmitting",
        undefined,
        409,
      );
    const v = {
      v: S.versions.length + 1,
      sha: hsh,
      parent: last?.sha || null,
      content: i.content,
      bytes: Buffer.byteLength(i.content),
      note: i.note,
      at: ctx.now().toISOString(),
      submittedBy: ctx.user.id,
    };
    S.versions.push(v);
    S.status = "submitted";
    ctx.ws.put(key, S);
    ctx.audit("submission.create", i.taskId, { v: v.v, sha: hsh.slice(0, 12) });
    return {
      taskId: i.taskId,
      version: v.v,
      sha: hsh.slice(0, 16),
      parentSha: v.parent?.slice(0, 16) || null,
      status: S.status,
      receipt: sha(`${ctx.user.id}|${i.taskId}|${v.v}|${hsh}`).slice(0, 12),
    };
  },
});
