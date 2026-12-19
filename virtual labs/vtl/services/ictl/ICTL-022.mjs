import { svc, f } from "../../core/define.mjs";
import { need, round, sum, mean, sha, csv, VErr } from "../../core/util.mjs";
export default svc({
  id: "ICTL-022",
  lab: "ICTL",
  title: "Data import, cleaning & deduplication",
  summary:
    "Cleans a CSV (trim, name casing, Kenyan phone normalisation to +254, e-mail validation, date parsing) and merges duplicates by e-mail; returns cleaned CSV and a row-level change log.",
  fields: [
    f(
      "csv",
      "area",
      "name,email,phone,joined\n  amina WANJIRU ,Amina@Example.com,0712 345 678,2024-02-03\nBrian Otieno,brian@example,254722111222,03/04/2024\namina wanjiru,amina@example.com,+254712345678,2024-02-03\nCarol,carol@example.com,12345,2024-13-40",
    ),
  ],
  run(i) {
    const { head, records } = csv(i.csv),
      log = [],
      good = [],
      seen = new Map();
    need(
      ["name", "email"].every((h) => head.includes(h)),
      "CSV needs name and email columns",
    );
    const title = (s) =>
      s
        .trim()
        .toLowerCase()
        .replace(/\b\p{L}/gu, (c) => c.toUpperCase());
    records.forEach((r, k) => {
      const row = k + 2,
        o = { ...r };
      const ch = (f, to, why) => {
        if (o[f] !== to) {
          log.push({ row, field: f, from: o[f], to, why });
          o[f] = to;
        }
      };
      ch("name", title(r.name), "trim/title-case");
      ch("email", r.email.trim().toLowerCase(), "lower-case");
      if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/.test(o.email)) {
        log.push({
          row,
          field: "email",
          from: o.email,
          issue: "invalid e-mail",
          action: "flagged",
        });
        o._invalid = "email";
      }
      if (head.includes("phone")) {
        const d = o.phone.replace(/[\s()-]/g, "");
        let p = null;
        if (/^0[17]\d{8}$/.test(d)) p = "+254" + d.slice(1);
        else if (/^\+?254[17]\d{8}$/.test(d)) p = "+" + d.replace("+", "");
        if (p) ch("phone", p, "E.164 (+254)");
        else {
          log.push({
            row,
            field: "phone",
            from: o.phone,
            issue: "unrecognised phone",
            action: "flagged",
          });
          o._invalid = (o._invalid ? o._invalid + "," : "") + "phone";
        }
      }
      if (head.includes("joined")) {
        let d = o.joined,
          m;
        if ((m = d.match(/^(\d{2})\/(\d{2})\/(\d{4})$/))) d = `${m[3]}-${m[2]}-${m[1]}`;
        const t = new Date(d);
        if (/^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(t) && t.toISOString().slice(0, 10) === d)
          ch("joined", d, "ISO date (dd/mm/yyyy assumed)");
        else {
          log.push({
            row,
            field: "joined",
            from: o.joined,
            issue: "invalid date",
            action: "flagged",
          });
          o._invalid = (o._invalid ? o._invalid + "," : "") + "joined";
        }
      }
      if (seen.has(o.email) && !o._invalid) {
        log.push({ row, issue: `duplicate of row ${seen.get(o.email)}`, action: "removed" });
        return;
      }
      if (!o._invalid) seen.set(o.email, row);
      good.push(o);
    });
    return {
      cleanedCsv: [
        head.join(",") + ",status",
        ...good.map(
          (o) =>
            head.map((h) => o[h]).join(",") + "," + (o._invalid ? "REVIEW:" + o._invalid : "ok"),
        ),
      ].join("\n"),
      rowsIn: records.length,
      rowsOut: good.length,
      duplicatesRemoved: log.filter((l) => l.action === "removed").length,
      flagged: good.filter((o) => o._invalid).length,
      changeLog: log,
    };
  },
});
