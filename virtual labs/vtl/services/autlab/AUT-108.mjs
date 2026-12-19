import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
import { shingles, jaccard } from "../../core/lib/text.mjs";
export default svc({
  id: "AUT-108",
  lab: "AUTLAB",
  title: "Cohort plagiarism screening over stored submissions",
  summary:
    "Compares the latest stored submission of every learner for each task using word-shingle Jaccard and containment, records new flags for pairs above the threshold (once per pair/version) and lists the matching passages for human review.",
  actor: "admin",
  stateful: true,
  fields: [
    f("shingleSize", "number", 5),
    f("thresholdPct", "number", 40),
    f("minWords", "number", 40),
  ],
  auto: { every: "30m", input: {} },
  run(i, ctx) {
    need(i.shingleSize >= 2 && i.shingleSize <= 10, "shingleSize 2-10");
    const byTask = {};
    for (const ns of ctx.store.namespaces("ws:")) {
      const W = ctx.store.scope(ns);
      for (const key of W.keys("svc:EVL-004:")) {
        const v = W.get(key)?.versions?.at(-1);
        if (v)
          (byTask[key.slice("svc:EVL-004:".length)] ||= []).push({
            learner: ns.slice(3),
            sha: v.sha,
            text: v.content,
          });
      }
    }
    const flags = [],
      S = ctx.shared;
    let compared = 0;
    for (const [task, subs] of Object.entries(byTask)) {
      const sh = subs.map((s) => ({
        ...s,
        set: shingles(s.text, i.shingleSize),
        words: (s.text.match(/\S+/g) || []).length,
      }));
      for (let a = 0; a < sh.length; a++)
        for (let b = a + 1; b < sh.length; b++) {
          if (sh[a].words < i.minWords || sh[b].words < i.minWords) continue;
          compared++;
          const j = jaccard(sh[a].set, sh[b].set),
            shared = [...sh[a].set].filter((x) => sh[b].set.has(x)),
            cont = shared.length / Math.min(sh[a].set.size, sh[b].set.size);
          if (Math.max(j, cont) * 100 < i.thresholdPct) continue;
          const key = `plag:${task}:${[sh[a].learner, sh[b].learner].sort().join("~")}:${sh[a].sha.slice(0, 8)}${sh[b].sha.slice(0, 8)}`;
          const isNew = !S.get(key);
          const rec = {
            task,
            learners: [sh[a].learner, sh[b].learner],
            similarityPct: round(j * 100, 1),
            containmentPct: round(cont * 100, 1),
            examples: shared.slice(0, 3),
            status: "REVIEW",
            at: ctx.now().toISOString(),
          };
          if (isNew) {
            S.put(key, rec);
            ctx.audit("plagiarism.flagged", key, { similarityPct: rec.similarityPct });
          }
          flags.push({ ...rec, newFlag: isNew });
        }
    }
    return {
      tasks: Object.keys(byTask).length,
      pairsCompared: compared,
      flags,
      note: "A flag is a lead for a trainer, never a finding: assess whether the overlap is common boilerplate or a shared template.",
    };
  },
});
