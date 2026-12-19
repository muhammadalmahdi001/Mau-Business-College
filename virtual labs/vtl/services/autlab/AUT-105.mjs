import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
export default svc({
  id: "AUT-105",
  lab: "AUTLAB",
  title: "Roster-driven workspace auto-provisioning & deactivation",
  summary:
    "Compares the portal roster (pushed to /portal/roster, or supplied) with provisioned workspaces: creates a profile for every new active user, marks users removed from the roster as deactivated (data retained), and re-activates returning users, all idempotently.",
  actor: "admin",
  stateful: true,
  fields: [
    f("roster", "json", [], "empty = use the roster pushed by the portal"),
    f("defaultCohort", "text", "UNASSIGNED"),
  ],
  auto: { every: "5m", input: {} },
  run(i, ctx) {
    const dir = ctx.sys.get("directory"),
      users = i.roster.length ? i.roster : Object.values(dir?.users || {});
    const active = users.filter((u) => u.active !== false);
    for (const u of users) need(/^[\w.@-]{1,64}$/.test(u.id || ""), `invalid user id "${u.id}"`);
    const P = ctx.sys.get("provisioned") || {},
      created = [],
      reactivated = [],
      deactivated = [],
      ids = new Set(active.map((u) => u.id));
    for (const u of active) {
      const p = P[u.id];
      if (!p) {
        P[u.id] = {
          id: u.id,
          name: u.name || u.id,
          role: u.role || "student",
          cohort: u.cohort || i.defaultCohort,
          status: "active",
          since: ctx.now().toISOString(),
        };
        ctx.store.scope(`ws:${u.id}`).put("profile", {
          id: u.id,
          name: u.name || u.id,
          cohort: u.cohort || i.defaultCohort,
          createdBy: "AUT-105",
        });
        created.push(u.id);
        ctx.audit("workspace.provisioned", u.id, { cohort: P[u.id].cohort });
      } else if (p.status !== "active") {
        p.status = "active";
        reactivated.push(u.id);
      } else if (u.cohort && p.cohort !== u.cohort) p.cohort = u.cohort;
    }
    for (const [id, p] of Object.entries(P))
      if (!ids.has(id) && p.status === "active") {
        p.status = "deactivated";
        p.deactivatedAt = ctx.now().toISOString();
        deactivated.push(id);
      }
    ctx.sys.put("provisioned", P);
    return {
      rosterSource: i.roster.length
        ? "supplied"
        : dir
          ? `portal roster v${dir.version}`
          : "none (no roster received yet)",
      rosterSize: users.length,
      created,
      reactivated,
      deactivated,
      totalActive: Object.values(P).filter((p) => p.status === "active").length,
      note: "Deactivation never deletes learner evidence: retention rules (AUT-111) govern deletion.",
    };
  },
});
