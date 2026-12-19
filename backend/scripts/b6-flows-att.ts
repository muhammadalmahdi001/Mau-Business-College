// B6 live flows: attachment agreements, logbook review, outcome reports. Not idempotent.
import { check, call, report, results } from "./b4-lib.js";
import { prisma } from "../src/lib/prisma.js";
const R = (name: string, ok: boolean) => results.push({ name, ok, detail: ok ? "ok" : "failed" });
const B = "/registry-b6-att";
const D = 86_400_000;
const ok = (f: (b: any) => boolean) => (r: { status: number; body: any }) =>
  r.status < 300 && f(r.body);
const terms = {
  duties:
    "Assist the production planner with daily schedules, record stock counts and prepare weekly output summaries.",
  hoursPerWeek: 40,
  stipendKes: 5000,
  insuranceCover: true,
  insuranceRef: "POL-12345",
  confidentiality: true,
  supervisorName: "Jane Supervisor",
};

async function main() {
  const stu = await prisma.user.findFirst({
    where: { role: "STUDENT", isActive: true },
    select: { id: true },
  });
  const st = (await prisma.student.findUnique({ where: { userId: stu!.id } }))!;
  const emp = (await prisma.employerProfile.findFirst({
    where: { user: { email: "employer@b4.test" } },
  }))!;
  const pl = await prisma.attachmentPlacement.create({
    data: {
      studentId: st.id,
      employerId: emp.employerId,
      supervisorName: "Jane Supervisor",
      startDate: new Date(Date.now() + 5 * D),
      endDate: new Date(Date.now() + 95 * D),
      status: "pending",
    },
  });
  const P = `${B}/agreements/${pl.id}`;
  await check("agr: student cannot open desk", "STUDENT", "GET", `${B}/agreements`, undefined, 403);
  await check(
    "agr: desk lists placement without agreement",
    "ATTACHMENT_OFFICER",
    "GET",
    `${B}/agreements`,
    undefined,
    ok((b) => b.items.some((i: any) => i.placementId === pl.id && !i.agreement)),
  );
  await check("agr: trainer cannot draft", "TRAINER", "POST", `${P}/save`, terms, 403);
  await check(
    "agr: short duties refused",
    "ATTACHMENT_OFFICER",
    "POST",
    `${P}/save`,
    { ...terms, duties: "work" },
    400,
  );
  await check(
    "agr: hours out of range",
    "ATTACHMENT_OFFICER",
    "POST",
    `${P}/save`,
    { ...terms, hoursPerWeek: 70 },
    400,
  );
  await check(
    "agr: insurance ref needed",
    "ATTACHMENT_OFFICER",
    "POST",
    `${P}/save`,
    { ...terms, insuranceRef: null },
    400,
  );
  await check(
    "agr: stipend cap",
    "ATTACHMENT_OFFICER",
    "POST",
    `${P}/save`,
    { ...terms, stipendKes: 900000 },
    400,
  );
  await check(
    "agr: unknown placement",
    "ATTACHMENT_OFFICER",
    "POST",
    `${B}/agreements/nope/save`,
    terms,
    404,
  );
  await check(
    "agr: draft",
    "ATTACHMENT_OFFICER",
    "POST",
    `${P}/save`,
    terms,
    ok((b) => b.version === 1),
  );
  await check(
    "agr: send refused without insurance",
    "ATTACHMENT_OFFICER",
    "POST",
    `${P}/save`,
    { ...terms, insuranceCover: false, insuranceRef: null },
    200,
  );
  await check("agr: send blocked (no cover)", "ATTACHMENT_OFFICER", "POST", `${P}/send`, {}, 409);
  await check("agr: draft again with cover", "ATTACHMENT_OFFICER", "POST", `${P}/save`, terms, 200);
  await check(
    "agr: send blocked (no confidentiality)",
    "ATTACHMENT_OFFICER",
    "POST",
    `${P}/save`,
    { ...terms, confidentiality: false },
    200,
  );
  await check("agr: send refused", "ATTACHMENT_OFFICER", "POST", `${P}/send`, {}, 409);
  await check("agr: restore", "ATTACHMENT_OFFICER", "POST", `${P}/save`, terms, 200);
  await check(
    "agr: sign before send refused (student)",
    "STUDENT",
    "POST",
    `${P}/sign-student`,
    { typedName: st.fullName, read: true },
    409,
  );
  await check("agr: send", "ATTACHMENT_OFFICER", "POST", `${P}/send`, {}, 200);
  await check("agr: send twice refused", "ATTACHMENT_OFFICER", "POST", `${P}/send`, {}, 409);
  await check(
    "agr: student sees it",
    "STUDENT",
    "GET",
    `${B}/agreements/mine`,
    undefined,
    ok((b) => b.items.some((i: any) => i.placementId === pl.id && i.canSign)),
  );
  await check(
    "agr: employer sees it",
    "EMPLOYER",
    "GET",
    `${B}/agreements/mine`,
    undefined,
    ok((b) => b.items.some((i: any) => i.placementId === pl.id)),
  );
  await check("agr: college cannot sign first", "PRINCIPAL", "POST", `${P}/sign-college`, {}, 409);
  await check(
    "agr: student must tick read",
    "STUDENT",
    "POST",
    `${P}/sign-student`,
    { typedName: st.fullName, read: false },
    400,
  );
  await check(
    "agr: wrong name refused",
    "STUDENT",
    "POST",
    `${P}/sign-student`,
    { typedName: "Somebody Else", read: true },
    400,
  );
  await check(
    "agr: other employer cannot sign",
    "employer2@b4.test",
    "POST",
    `${P}/sign-employer`,
    { typedName: "Other Person", read: true },
    404,
  );
  await check(
    "agr: student sign",
    "STUDENT",
    "POST",
    `${P}/sign-student`,
    { typedName: st.fullName, read: true },
    200,
  );
  await check(
    "agr: student double sign refused",
    "STUDENT",
    "POST",
    `${P}/sign-student`,
    { typedName: st.fullName, read: true },
    409,
  );
  await check(
    "agr: editing a sent agreement clears signatures",
    "ATTACHMENT_OFFICER",
    "POST",
    `${P}/save`,
    { ...terms, stipendKes: 6000 },
    ok((b) => b.signaturesCleared === true && b.version >= 2),
  );
  await check("agr: resend", "ATTACHMENT_OFFICER", "POST", `${P}/send`, {}, 200);
  await check(
    "agr: start refused before signing",
    "ATTACHMENT_OFFICER",
    "POST",
    `${P}/start-placement`,
    {},
    409,
  );
  await check(
    "agr: student sign v2",
    "STUDENT",
    "POST",
    `${P}/sign-student`,
    { typedName: st.fullName, read: true },
    200,
  );
  await check(
    "agr: employer sign",
    "EMPLOYER",
    "POST",
    `${P}/sign-employer`,
    { typedName: "Acme Manager", read: true },
    200,
  );
  await check("agr: college sign", "PRINCIPAL", "POST", `${P}/sign-college`, {}, 200);
  const dk = await call("ATTACHMENT_OFFICER", "GET", `${B}/agreements`);
  R(
    "agr: fully signed",
    dk.body.items.find((i: any) => i.placementId === pl.id)?.agreement?.status === "signed",
  );
  await check(
    "agr: signed cannot be edited",
    "ATTACHMENT_OFFICER",
    "POST",
    `${P}/save`,
    terms,
    409,
  );
  await check(
    "agr: withdraw needs reason",
    "ATTACHMENT_OFFICER",
    "POST",
    `${P}/withdraw`,
    { reason: "no" },
    400,
  );
  await check("agr: trainer cannot start", "TRAINER", "POST", `${P}/start-placement`, {}, 403);
  await check(
    "agr: start placement",
    "ATTACHMENT_OFFICER",
    "POST",
    `${P}/start-placement`,
    {},
    200,
  );
  await check(
    "agr: start twice refused",
    "ATTACHMENT_OFFICER",
    "POST",
    `${P}/start-placement`,
    {},
    409,
  );
  await check(
    "agr: running placement cannot be withdrawn",
    "ATTACHMENT_OFFICER",
    "POST",
    `${P}/withdraw`,
    { reason: "Changed our mind about this" },
    409,
  );
  const au = await prisma.auditLog.count({ where: { action: { startsWith: "B2_GOV_AGREEMENT" } } });
  R("agr: audited", au >= 7);

  // second placement: withdraw path
  const pl2 = await prisma.attachmentPlacement.create({
    data: {
      studentId: st.id,
      employerId: emp.employerId,
      supervisorName: "J S",
      startDate: new Date(Date.now() + 20 * D),
      endDate: new Date(Date.now() + 80 * D),
      status: "pending",
    },
  });
  const P2 = `${B}/agreements/${pl2.id}`;
  await check("agr2: draft", "ATTACHMENT_OFFICER", "POST", `${P2}/save`, terms, 200);
  await check("agr2: send", "ATTACHMENT_OFFICER", "POST", `${P2}/send`, {}, 200);
  await check(
    "agr2: withdraw",
    "ATTACHMENT_OFFICER",
    "POST",
    `${P2}/withdraw`,
    { reason: "Employer pulled out of the programme" },
    200,
  );
  await check(
    "agr2: cannot sign withdrawn",
    "STUDENT",
    "POST",
    `${P2}/sign-student`,
    { typedName: st.fullName, read: true },
    409,
  );

  // ---- logbook review
  await check("lgr: employer cannot read", "EMPLOYER", "GET", `${B}/logbooks`, undefined, 403);
  const l = await check(
    "lgr: list",
    "ATTACHMENT_OFFICER",
    "GET",
    `${B}/logbooks`,
    undefined,
    ok((b) => b.items.length >= 2 && b.tally.running >= 2),
  );
  const bad = l.body.items.find((i: any) => i.state === "stalled" || i.state === "behind");
  R("lgr: a stalled placement shows missing weeks", !!bad && bad.missingWeeks.length > 0);
  await check(
    "lgr: filter by state",
    "DEPUTY_PRINCIPAL",
    "GET",
    `${B}/logbooks?state=stalled`,
    undefined,
    ok((b) => b.items.every((i: any) => i.state === "stalled")),
  );
  await check(
    "lgr: new placement not due yet",
    "ATTACHMENT_OFFICER",
    "GET",
    `${B}/logbooks`,
    undefined,
    ok((b) => {
      const x = b.items.find((i: any) => i.placementId === pl.id);
      return x && x.missingWeeks.length === 0;
    }),
  );
  await check(
    "lgr: hod cannot chase",
    "REGISTRAR",
    "POST",
    `${B}/logbooks/${bad.placementId}/chase`,
    {},
    403,
  );
  await check(
    "lgr: nothing to chase when on track",
    "ATTACHMENT_OFFICER",
    "POST",
    `${B}/logbooks/${pl.id}/chase`,
    {},
    409,
  );
  await check(
    "lgr: chase",
    "ATTACHMENT_OFFICER",
    "POST",
    `${B}/logbooks/${bad.placementId}/chase`,
    {},
    ok((b) => b.notified >= 1 && /week/.test(b.text)),
  );
  await check(
    "lgr: chase again within 3 days refused",
    "ATTACHMENT_OFFICER",
    "POST",
    `${B}/logbooks/${bad.placementId}/chase`,
    {},
    409,
  );
  await check(
    "lgr: list shows canChase false",
    "ATTACHMENT_OFFICER",
    "GET",
    `${B}/logbooks`,
    undefined,
    ok((b) => b.items.find((i: any) => i.placementId === bad.placementId).canChase === false),
  );
  await check(
    "lgr: chase-all skips chased",
    "ATTACHMENT_OFFICER",
    "POST",
    `${B}/logbooks/chase-all`,
    {},
    ok((b) => b.skipped >= 1),
  );
  await check(
    "lgr: unknown placement",
    "ATTACHMENT_OFFICER",
    "POST",
    `${B}/logbooks/nope/chase`,
    {},
    404,
  );

  // ---- outcomes
  await check("out: employer refused", "EMPLOYER", "GET", `${B}/outcomes`, undefined, 403);
  await check(
    "out: bad range",
    "ATTACHMENT_OFFICER",
    "GET",
    `${B}/outcomes?from=2027-01-01&to=2026-01-01`,
    undefined,
    400,
  );
  await check(
    "out: small groups hidden",
    "ATTACHMENT_OFFICER",
    "GET",
    `${B}/outcomes`,
    undefined,
    ok(
      (b) =>
        b.headline.placements >= 4 &&
        b.byProgramme.every((g: any) => (g.hidden ? g.completedPct === null : g.n >= 5)),
    ),
  );
  const csv = await call("QA_OFFICER", "GET", `${B}/outcomes/csv`);
  R(
    "out: csv",
    csv.status === 200 && typeof csv.body === "string" && csv.body.startsWith("Group,Name"),
  );
  await check("out: csv employer refused", "EMPLOYER", "GET", `${B}/outcomes/csv`, undefined, 403);
  // enough placements to show a group
  const prog = st.programmeId;
  const mk = async (i: number) => {
    const s =
      (await prisma.student.findFirst({
        where: { programmeId: prog, id: { not: st.id } },
        skip: i,
        select: { id: true },
      })) ?? st;
    return prisma.attachmentPlacement.create({
      data: {
        studentId: s.id,
        employerId: emp.employerId,
        supervisorName: "X Y",
        startDate: new Date(Date.now() - 200 * D),
        endDate: new Date(Date.now() - 100 * D),
        status: "completed",
      },
    });
  };
  for (let i = 0; i < 6; i++) {
    const p = await mk(i);
    await prisma.b6CompletionConfirmation.create({
      data: {
        placementId: p.id,
        confirmedById: stu!.id,
        hoursCompleted: 400 + i * 10,
        daysAbsent: i,
        competencies: [
          { name: "a", level: "competent" },
          { name: "b", level: "developing" },
        ],
        outcome: i === 5 ? "completed_with_concerns" : "completed",
        comment: "ok",
        status: "accepted",
      },
    });
  }
  await check(
    "out: group shown at five or more",
    "ATTACHMENT_OFFICER",
    "GET",
    `${B}/outcomes`,
    undefined,
    ok((b) => {
      const g = b.byProgramme.find((x: any) => !x.hidden);
      return g && g.completedPct === 100 && g.concernsPct !== null && g.competentPct === 50;
    }),
  );
  report();
}
main()
  .then(() => prisma.$disconnect())
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
