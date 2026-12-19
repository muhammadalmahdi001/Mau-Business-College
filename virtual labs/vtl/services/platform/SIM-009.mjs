import { svc, f } from "../../core/define.mjs";
import { need, forbid, round, sum, mean, sha, hmac, rng, VErr } from "../../core/util.mjs";
export default svc({
  id: "SIM-009",
  lab: "SIMCORE",
  title: "Task autosave, version history & safe reset",
  summary:
    "Autosaves learner work as hash-linked versions, restores any version, and resets a task to a fresh attempt while archiving the previous attempt's history for assessment.",
  stateful: true,
  fields: [
    f("action", "text", "save", "save | history | restore | reset"),
    f("taskId", "text", "IPL-020-task"),
    f("content", "area", "hostname R1\ninterface Gi0/0\n ip address 10.0.0.1 255.255.255.0"),
    f("version", "number", 1),
    f("reason", "text", "start over"),
  ],
  run(i, ctx) {
    need(/^[\w.-]{1,60}$/.test(i.taskId), "taskId: letters, digits, . - _");
    const key = `svc:SIM-009:${i.taskId}`,
      S = ctx.ws.get(key) || { attempt: 1, versions: [], archived: [] };
    if (i.action === "save") {
      need(String(i.content).length <= 200000, "content too large");
      const last = S.versions.at(-1),
        hsh = sha(i.content);
      if (last && last.sha === hsh)
        return {
          saved: false,
          reason: "identical to latest version",
          version: last.v,
          attempt: S.attempt,
        };
      const v = {
        v: S.versions.length + 1,
        sha: hsh,
        parent: last?.sha || null,
        content: i.content,
        at: ctx.now().toISOString(),
        bytes: Buffer.byteLength(i.content),
      };
      S.versions.push(v);
      ctx.ws.put(key, S);
      ctx.audit("task.save", i.taskId, { v: v.v, attempt: S.attempt });
      return { saved: true, version: v.v, attempt: S.attempt, sha: v.sha.slice(0, 12) };
    }
    if (i.action === "history")
      return {
        attempt: S.attempt,
        versions: S.versions.map(({ content, ...v }) => ({
          ...v,
          sha: v.sha.slice(0, 12),
          parent: v.parent?.slice(0, 12),
        })),
        archivedAttempts: S.archived,
      };
    if (i.action === "restore") {
      const v = S.versions.find((x) => x.v === i.version);
      need(v, `No version ${i.version}`);
      const n = {
        v: S.versions.length + 1,
        sha: v.sha,
        parent: S.versions.at(-1).sha,
        content: v.content,
        at: ctx.now().toISOString(),
        bytes: v.bytes,
        restoredFrom: v.v,
      };
      S.versions.push(n);
      ctx.ws.put(key, S);
      return {
        restoredAsVersion: n.v,
        content: v.content,
        note: "History is append-only: restoring creates a new version.",
      };
    }
    if (i.action === "reset") {
      need(S.versions.length, "Nothing to reset");
      S.archived.push({
        attempt: S.attempt,
        versions: S.versions.length,
        finalSha: S.versions.at(-1).sha.slice(0, 12),
        reason: i.reason,
        archivedAt: ctx.now().toISOString(),
      });
      S.attempt++;
      S.versions = [];
      ctx.ws.put(key, S);
      ctx.audit("task.reset", i.taskId, { attempt: S.attempt, reason: i.reason });
      return {
        attempt: S.attempt,
        message:
          "Task reset to a clean workspace; previous attempt retained in history for assessment.",
        archived: S.archived,
      };
    }
    throw new VErr("action must be save, history, restore or reset");
  },
});
