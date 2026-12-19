// B8 SCR-031 live check: actions that may only happen once survive being fired many times at the same moment.
import { call } from "./b4-lib.js";
const P = "/registry-b5-std/scholarships";
const D = 86400000;
const iso = (d: number) => new Date(Date.now() + d).toISOString();
let pass = 0,
  fail = 0;
const ok = (name: string, cond: boolean, extra = "") => {
  cond ? pass++ : fail++;
  console.log(`${cond ? "PASS" : "FAIL"}  ${name} ${extra}`);
};
const tally = (rs: { status: number }[]) =>
  rs.reduce((m, r) => ((m[r.status] = (m[r.status] ?? 0) + 1), m), {} as Record<number, number>);
const statement =
  "I need support to finish my diploma because my family income is low and I attend every class. ".repeat(
    2,
  );
async function main() {
  const mk = (title: string, places: number) =>
    call("FINANCE_OFFICER", "POST", `${P}/calls`, {
      title,
      sponsorName: "B8 Foundation",
      kind: "scholarship",
      amountKes: 50000,
      places,
      semester: "2027 Semester 1",
      criteria: "Active students in good standing who show financial need.",
      needBased: true,
      eligibleProgrammeIds: [],
      opensAt: iso(-D),
      closesAt: iso(10 * D),
    });
  // A. one student double-clicks Apply 10 times at once: exactly one application may exist
  const a = await mk("B8 race A", 1);
  ok("setup call A", a.status === 201, String(a.status));
  const apps = await Promise.all(
    Array.from({ length: 10 }, () =>
      call("STUDENT", "POST", `${P}/calls/${a.body.id}/apply`, {
        statement,
        householdIncomeKes: 12000,
        dependants: 2,
        referee: null,
      }),
    ),
  );
  const t = tally(apps);
  ok("10 parallel applications -> exactly one created", t[201] === 1, JSON.stringify(t));
  const list = await call("FINANCE_OFFICER", "GET", `${P}/calls/${a.body.id}/applications`);
  ok(
    "only one application row exists for that student",
    list.body.items.filter((i: any) => i.studentName?.includes("Student One") || true).length === 1,
    `rows=${list.body.items.length}`,
  );
  // B. two students, ONE place: the Principal's award clicked twice at once for different applications
  const b = await mk("B8 race B", 1);
  const s1 = await call("STUDENT", "POST", `${P}/calls/${b.body.id}/apply`, {
    statement,
    householdIncomeKes: 12000,
    dependants: 3,
    referee: null,
  });
  const s2 = await call("STUDENT2", "POST", `${P}/calls/${b.body.id}/apply`, {
    statement,
    householdIncomeKes: 60000,
    dependants: 0,
    referee: null,
  });
  ok("setup two applications", s1.status === 201 && s2.status === 201, `${s1.status}/${s2.status}`);
  for (const x of [s1, s2])
    await call("FINANCE_OFFICER", "POST", `${P}/applications/${x.body.id}/decide`, {
      outcome: "shortlisted",
      note: "Shortlisted for the award decision.",
    });
  const award = (id: string) =>
    call("PRINCIPAL", "POST", `${P}/applications/${id}/decide`, {
      outcome: "awarded",
      awardedKes: 50000,
      note: "Awarding the bursary after committee.",
    });
  const wins = await Promise.all([
    award(s1.body.id),
    award(s2.body.id),
    award(s1.body.id),
    award(s2.body.id),
    award(s1.body.id),
    award(s2.body.id),
  ]);
  const tw = tally(wins);
  ok(
    "6 parallel awards for 1 place -> never more than one 200",
    (tw[200] ?? 0) <= 1,
    JSON.stringify(tw),
  );
  const after = await call("FINANCE_OFFICER", "GET", `${P}/calls/${b.body.id}/applications`);
  const awarded = after.body.items.filter((i: any) => i.status === "awarded").length;
  ok("exactly one application is awarded", awarded === 1, `awarded=${awarded}`);
  console.log(`\n${pass}/${pass + fail} passed`);
  process.exit(fail ? 1 : 0);
}
main();
