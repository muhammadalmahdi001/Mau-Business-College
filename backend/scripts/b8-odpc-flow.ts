// B8 DPR-041: the ODPC notice builder (unit) and the live endpoint.
import { buildOdpcNotice, type OdpcInput } from "../src/lib/b4-dpr-odpc.js";
import { call } from "./b4-lib.js";
let pass = 0,
  fail = 0;
const ok = (name: string, cond: boolean, extra = "") => {
  cond ? pass++ : fail++;
  console.log(`${cond ? "PASS" : "FAIL"}  ${name} ${extra}`);
};
const H = 3_600_000;
const base = (over: Partial<OdpcInput> = {}): OdpcInput => ({
  code: "NA-2026-0007",
  title: "Results email sent to the wrong list",
  summary: "A results email with names and marks reached the wrong class list.",
  discoveredAt: new Date("2026-12-10T09:00:00Z"),
  containedAt: new Date("2026-12-10T10:00:00Z"),
  dataCategories: ["identity", "academic", "contact"],
  subjectGroups: [{ group: "students", count: 120 }],
  totalSubjects: 120,
  factors: {
    encrypted: false,
    exfiltrated: true,
    sensitive: false,
    childrenInvolved: false,
    publiclyExposed: false,
    malicious: false,
    mitigated: true,
  } as never,
  score: 11,
  recommendation: "notify_subjects",
  decision: "notify_subjects",
  decisionRationale: "People must be told.",
  odpcDeadline: new Date("2026-12-13T09:00:00Z"),
  odpcNotifiedAt: null,
  subjectsNotifiedAt: null,
  ...over,
});
const org = {
  name: "B8 Technical College",
  registrationNo: "REG-1",
  dpoName: "Dr A. Otieno",
  dpoEmail: "dpo@college.ac.ke",
};
async function main() {
  const n = buildOdpcNotice(base(), org, new Date("2026-12-12T09:00:00Z"));
  ok("on time: not late", !n.late && n.hoursLate === 0);
  ok(
    "six sections plus the title line",
    n.sections.length === 6 && n.text.startsWith("NOTIFICATION OF A PERSONAL DATA BREACH"),
  );
  ok(
    "reporter section names the DPO and reference",
    n.sections[0].body.includes("Dr A. Otieno") && n.sections[0].body.includes("NA-2026-0007"),
  );
  ok(
    "people and categories stated",
    n.text.includes("about 120") && n.text.includes("identity, academic and contact"),
  );
  ok(
    "likely consequences come from the categories",
    n.sections[4].body.includes("identity fraud") && n.sections[4].body.includes("phishing"),
  );
  ok(
    "nothing missing when the record is complete",
    n.missing.length === 0,
    JSON.stringify(n.missing),
  );
  const l = buildOdpcNotice(base(), org, new Date("2026-12-14T09:00:00Z"));
  ok(
    "48h after discovery +72 -> 24h late flagged",
    l.late && l.hoursLate === 24 && l.text.includes("7. Reasons for the delay"),
  );
  ok(
    "late notice lists the delay reason as missing",
    l.missing.some((m) => /past the 72-hour deadline/.test(m)),
  );
  const m = buildOdpcNotice(
    base({
      containedAt: null,
      decision: "pending",
      factors: { ...(base().factors as object), mitigated: false } as never,
    }),
    { name: "B8 Technical College" },
    new Date("2026-12-11T00:00:00Z"),
  );
  ok(
    "missing: DPO contact, DPO name, containment, decision, mitigation",
    m.missing.length === 5,
    `${m.missing.length}: ${m.missing.map((x) => x.slice(0, 22)).join(" | ")}`,
  );
  ok(
    "sent notice uses the real notified time",
    buildOdpcNotice(
      base({ odpcNotifiedAt: new Date("2026-12-12T00:00:00Z") }),
      org,
      new Date("2026-12-30T00:00:00Z"),
    ).late === false,
  );
  // live
  const mk = await call("REGISTRAR", "POST", "/registry-b4-dpr/notification-assessments", {
    title: "B8 mis-sent results email",
    summary:
      "A results email with names and marks was sent to the wrong class list for about ten minutes.",
    incidentId: null,
    discoveredAt: new Date(Date.now() - 20 * H).toISOString(),
    containedAt: new Date(Date.now() - 19 * H).toISOString(),
    dataCategories: ["identity", "academic", "contact"],
    subjectGroups: [{ group: "students", count: 120 }],
    factors: {
      encrypted: false,
      exfiltrated: true,
      sensitive: false,
      childrenInvolved: false,
      publiclyExposed: false,
      malicious: false,
      mitigated: true,
      recoverable: true,
    },
  });
  ok(
    "live: assessment created",
    mk.status === 201,
    String(mk.status) + " " + JSON.stringify(mk.body).slice(0, 80),
  );
  const d = await call(
    "PRINCIPAL",
    "GET",
    `/registry-b4-dpr/notification-assessments/${mk.body.id}/odpc-draft`,
  );
  ok("live: draft returned", d.status === 200 && typeof d.body.text === "string", String(d.status));
  ok(
    "live: draft carries the real record",
    d.body.text.includes(mk.body.code ?? "NA-") &&
      d.body.text.includes("about 120") &&
      d.body.subject.includes("B8 mis-sent results email"),
  );
  ok(
    "live: DPO details from settings used, none missing for them",
    !d.body.missing.some((x: string) => /Data Protection Officer/.test(x)),
    JSON.stringify(d.body.missing),
  );
  ok(
    "live: pending decision flagged",
    d.body.missing.some((x: string) => /decision/i.test(x)),
  );
  ok("live: not late (20h in)", d.body.late === false);
  const bad = await call(
    "STUDENT",
    "GET",
    `/registry-b4-dpr/notification-assessments/${mk.body.id}/odpc-draft`,
  );
  ok("live: a student cannot read it", [401, 403].includes(bad.status), String(bad.status));
  const nf = await call(
    "PRINCIPAL",
    "GET",
    `/registry-b4-dpr/notification-assessments/nope/odpc-draft`,
  );
  ok("live: unknown assessment is 404", nf.status === 404, String(nf.status));
  console.log(`\n${pass}/${pass + fail} passed`);
  process.exit(fail ? 1 : 0);
}
main();
