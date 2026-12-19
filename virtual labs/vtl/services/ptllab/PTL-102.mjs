import { svc, f } from "../../core/define.mjs";
import { DEFAULT_ROLE_MAP } from "../../core/portal.mjs";
export default svc({
  id: "PTL-102",
  lab: "PTLLAB",
  title: "Portal roster import validator & change preview",
  summary:
    "Validates a roster payload before it is accepted from the portal: id format, duplicate ids and emails, role mappability (default-deny), cohort presence and e-mail syntax, and previews exactly which users would be added, updated or left unchanged against the current directory.",
  actor: "admin",
  fields: [
    f("users", "json", [
      {
        id: "stu-001",
        name: "Amina Wanjiru",
        role: "student",
        cohort: "ICT-2026A",
        email: "amina@college.ac.ke",
      },
      {
        id: "stu-002",
        name: "Brian Otieno",
        role: "learner",
        cohort: "ICT-2026A",
        email: "brian@college",
      },
      { id: "stu-001", name: "Dup", role: "student" },
      { id: "staff 7", name: "Bad id", role: "lecturer" },
      { id: "x-9", name: "Cleaner", role: "cleaner" },
      { id: "lec-3", name: "J. Mwangi", role: "lecturer", cohort: "" },
    ]),
    f("roleMap", "json", DEFAULT_ROLE_MAP),
  ],
  run(i, ctx) {
    const dir = ctx.sys?.get("directory")?.users || {},
      seen = new Set(),
      emails = new Map(),
      ok = [],
      bad = [],
      warn = [];
    for (const [k, u] of i.users.entries()) {
      const e = [];
      if (!/^[\w.@-]{1,64}$/.test(u?.id || ""))
        e.push("id must be 1-64 chars of letters, digits . _ - @");
      if (u?.id && seen.has(u.id))
        e.push(
          `duplicate id ${u.id} in this payload (first at row ${[...seen].indexOf(u.id) + 1})`,
        );
      if (!u?.name) e.push("name missing");
      if (!i.roleMap[String(u?.role || "").toLowerCase()])
        e.push(`role "${u?.role}" has no mapping: would be denied (default-deny)`);
      if (u?.email) {
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(u.email))
          e.push(`email "${u.email}" is not valid`);
        else if (emails.has(u.email.toLowerCase()))
          e.push(`email shared with row ${emails.get(u.email.toLowerCase())}`);
        else emails.set(u.email.toLowerCase(), k + 1);
      }
      if (u?.id) seen.add(u.id);
      if (i.roleMap[String(u?.role || "").toLowerCase()] === "student" && !u?.cohort)
        warn.push(`row ${k + 1} (${u?.id}): student without a cohort`);
      if (e.length) bad.push({ row: k + 1, id: u?.id, errors: e });
      else ok.push(u);
    }
    const diff = ok.map((u) => {
      const cur = dir[u.id];
      if (!cur) return { id: u.id, change: "ADD" };
      const changed = ["name", "role", "cohort", "email"].filter(
        (x) => u[x] !== undefined && u[x] !== cur[x],
      );
      return { id: u.id, change: changed.length ? `UPDATE (${changed.join(", ")})` : "unchanged" };
    });
    const roleCounts = ok.reduce((a, u) => {
      const r = i.roleMap[String(u.role).toLowerCase()];
      a[r] = (a[r] || 0) + 1;
      return a;
    }, {});
    return {
      rows: i.users.length,
      acceptable: ok.length,
      rejected: bad.length,
      rejections: bad,
      warnings: warn,
      preview: diff,
      effectiveRoles: roleCounts,
      verdict: bad.length
        ? "Fix the rejected rows (the importer accepts good rows and reports bad ones; it never guesses)."
        : "Payload is clean.",
    };
  },
});
