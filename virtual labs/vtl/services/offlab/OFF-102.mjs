import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
export default svc({
  id: "OFF-102",
  lab: "OFFLAB",
  title: "Minutes parser & action-item tracker",
  summary:
    'Parses meeting minutes text for ACTION lines ("ACTION: owner - task - by date"), decisions and attendance, then computes which actions are overdue or due soon relative to a reference date and the load per owner.',
  fields: [
    f(
      "minutes",
      "area",
      "Present: Mwangi, Achieng, Otieno\nApologies: Njeri\nDECISION: Lab 2 to be re-wired during the half-term break.\nACTION: Mwangi - Obtain three quotations for cabling - by 2026-11-05\nACTION: Achieng - Update asset register - by 2026-10-20\nACTION: Mwangi - Book contractor - by 2026-11-12\nACTION: Otieno - Circulate minutes",
    ),
    f("asOf", "text", "2026-10-26"),
    f("dueSoonDays", "number", 7),
  ],
  run(i) {
    const L = i.minutes
        .split(/\r?\n/)
        .map((x) => x.trim())
        .filter(Boolean),
      asOf = new Date(i.asOf + "T00:00:00Z");
    need(!Number.isNaN(+asOf), "asOf must be YYYY-MM-DD");
    const actions = L.filter((l) => /^ACTION:/i.test(l)).map((l, k) => {
        const m = l.replace(/^ACTION:\s*/i, "").split(/\s+-\s+/),
          owner = m[0],
          task = m[1],
          by = (m[2] || "").replace(/^by\s+/i, ""),
          due = by ? new Date(by + "T00:00:00Z") : null,
          bad = by && Number.isNaN(+due),
          days = due && !bad ? Math.round((due - asOf) / 864e5) : null;
        return {
          no: k + 1,
          owner,
          task,
          due: by || null,
          daysToDue: days,
          status: !by
            ? "NO DEADLINE (invalid action: every action needs a date)"
            : bad
              ? "INVALID DATE"
              : days < 0
                ? `OVERDUE by ${-days}d`
                : days <= i.dueSoonDays
                  ? "DUE SOON"
                  : "open",
        };
      }),
      list = (key) =>
        L.filter((l) => new RegExp("^" + key + ":", "i").test(l)).map((l) =>
          l.replace(new RegExp("^" + key + ":\\s*", "i"), ""),
        ),
      load = {};
    for (const a of actions) load[a.owner] = (load[a.owner] || 0) + 1;
    return {
      present: (list("Present")[0] || "").split(/,\s*/).filter(Boolean),
      apologies: (list("Apologies")[0] || "").split(/,\s*/).filter(Boolean),
      decisions: list("DECISION"),
      actions,
      summary: {
        total: actions.length,
        overdue: actions.filter((a) => a.status.startsWith("OVERDUE")).length,
        dueSoon: actions.filter((a) => a.status === "DUE SOON").length,
        withoutDeadline: actions.filter((a) => !a.due).length,
      },
      loadPerOwner: load,
      chase: actions
        .filter((a) => a.status.startsWith("OVERDUE"))
        .map((a) => `${a.owner}: "${a.task}" was due ${a.due}`),
    };
  },
});
