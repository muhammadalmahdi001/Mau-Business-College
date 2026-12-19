import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
import { listEvents } from "../../core/events.mjs";
export default svc({
  id: "PTL-107",
  lab: "PTLLAB",
  title: "xAPI statement generator from domain events (learning-record export)",
  summary:
    "Converts VTL domain events (submissions, autograde results, certificates) into valid xAPI 1.0.3 statements with actor, verb IRI, object and result, validating required members, so a portal learning-record store can ingest lab activity.",
  actor: "admin",
  fields: [
    f("afterSeq", "number", 0),
    f("limit", "number", 100),
    f("homePage", "text", "https://portal.college.example"),
    f("activityBase", "text", "https://vtl.college.example/activity/"),
    f("useSample", "text", "yes", "yes = also convert a built-in sample event set", ["yes", "no"]),
  ],
  run(i, ctx) {
    need(i.limit >= 1 && i.limit <= 1000, "limit 1-1000");
    const VERB = {
        "submission.create": ["http://adlnet.gov/expapi/verbs/attempted", "attempted"],
        "autograde.result": ["http://adlnet.gov/expapi/verbs/scored", "scored"],
        "certificate.issued": ["http://adlnet.gov/expapi/verbs/completed", "completed"],
        "handoff.create": ["http://adlnet.gov/expapi/verbs/passed", "passed"],
      },
      real = listEvents(ctx.store, i.afterSeq, i.limit).events,
      sample =
        i.useSample === "yes"
          ? [
              {
                id: "SAMPLE-1",
                type: "submission.create",
                actor: "student1",
                at: "2026-10-26T08:00:00.000Z",
                data: { ref: "IPL-048-evidence" },
              },
              {
                id: "SAMPLE-2",
                type: "autograde.result",
                actor: "system",
                at: "2026-10-26T08:10:00.000Z",
                data: {
                  ref: "autograde:student1:IPL-048-evidence:1",
                  learner: "student1",
                  taskId: "IPL-048-evidence",
                  score: 87.5,
                },
              },
              {
                id: "SAMPLE-3",
                type: "certificate.issued",
                actor: "admin",
                at: "2026-10-26T09:00:00.000Z",
                data: { ref: "VTL-AAAA-BBBB-CCCC-D", learner: "student1" },
              },
            ]
          : [],
      out = [],
      skipped = [];
    for (const e of [...real, ...sample]) {
      const v = VERB[e.type];
      if (!v) {
        skipped.push(`${e.id}: ${e.type} has no xAPI mapping`);
        continue;
      }
      const learner = e.data?.learner || (e.actor !== "system" ? e.actor : null);
      if (!learner) {
        skipped.push(`${e.id}: no learner to attribute`);
        continue;
      }
      const st = {
        id: `00000000-0000-4000-8000-${String(e.seq || out.length + 1).padStart(12, "0")}`,
        actor: { objectType: "Agent", account: { homePage: i.homePage, name: learner } },
        verb: { id: v[0], display: { "en-US": v[1] } },
        object: {
          objectType: "Activity",
          id: i.activityBase + encodeURIComponent(e.data?.taskId || e.data?.ref || e.type),
          definition: { type: "http://adlnet.gov/expapi/activities/assessment" },
        },
        timestamp: e.at,
      };
      if (typeof e.data?.score === "number")
        st.result = {
          score: {
            scaled: Math.max(0, Math.min(1, e.data.score / 100)),
            raw: e.data.score,
            min: 0,
            max: 100,
          },
        };
      for (const k of ["actor", "verb", "object"]) need(st[k], `statement missing ${k}`);
      out.push(st);
    }
    return {
      eventsRead: real.length,
      statements: out.length,
      skipped,
      sample: out.slice(0, 5),
      spec: "xAPI 1.0.3 statement structure: actor, verb, object (+ result, timestamp). Official grades are never sent: autograde scores are advisory.",
    };
  },
});
