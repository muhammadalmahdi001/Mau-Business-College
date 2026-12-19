import { svc, f } from "../../core/define.mjs";
import { need, round, sum, mean, sha, csv, VErr } from "../../core/util.mjs";
const sym = (m) => ["r", "w", "x"].map((c, k) => ((m >> (2 - k)) & 1 ? c : "-")).join("");
export default svc({
  id: "ICTL-002",
  lab: "ICTL",
  title: "File permissions & access-check exercise",
  summary:
    "Converts octal↔symbolic modes, applies umask, and decides whether named users (with group memberships) can read/write/execute each file using owner/group/other rules.",
  fields: [
    f("files", "json", [
      { path: "/srv/reports/q3.xlsx", owner: "amina", group: "finance", mode: "640" },
      { path: "/srv/scripts/backup.sh", owner: "root", group: "ops", mode: "750" },
      { path: "/srv/public/readme.txt", owner: "amina", group: "finance", mode: "644" },
    ]),
    f("users", "json", [
      { user: "amina", groups: ["finance"] },
      { user: "brian", groups: ["finance", "ops"] },
      { user: "carol", groups: ["staff"] },
    ]),
    f("umask", "text", "027"),
  ],
  run(i) {
    const um = parseInt(i.umask, 8);
    need(/^[0-7]{3,4}$/.test(i.umask), "umask must be octal like 022");
    const rows = [];
    for (const fl of i.files) {
      need(/^[0-7]{3}$/.test(fl.mode), `${fl.path}: mode must be 3 octal digits`);
      const m = parseInt(fl.mode, 8);
      for (const u of i.users) {
        const cls =
            u.user === "root"
              ? "root"
              : u.user === fl.owner
                ? "owner"
                : u.groups.includes(fl.group)
                  ? "group"
                  : "other",
          bits =
            cls === "root"
              ? 7
              : cls === "owner"
                ? (m >> 6) & 7
                : cls === "group"
                  ? (m >> 3) & 7
                  : m & 7;
        rows.push({
          file: fl.path,
          user: u.user,
          appliedClass: cls,
          read: !!(bits & 4),
          write: !!(bits & 2),
          execute: !!(bits & 1),
        });
      }
    }
    return {
      files: i.files.map((x) => ({
        ...x,
        symbolic: "-" + [6, 3, 0].map((s) => sym((parseInt(x.mode, 8) >> s) & 7)).join(""),
      })),
      access: rows,
      umaskEffect: {
        newFile: (0o666 & ~um).toString(8).padStart(3, "0"),
        newDirectory: (0o777 & ~um).toString(8).padStart(3, "0"),
      },
      note: "Owner class takes precedence over group even if group has more rights; directory x = traverse.",
    };
  },
});
