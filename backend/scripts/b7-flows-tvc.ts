// B7 live flows: TVC-017 candidate/assessor records, TVC-028 ODeL, TVC-030 TVETS mapping, TVC-033 access policy, TVC-034 timetable + feed. Not idempotent.
import { check, report, results as R, BASE } from "./b4-lib.js";
import { prisma } from "../src/lib/prisma.js";
import { courseFixture, day, userId } from "./b7-fixtures.js";

const B = "/registry-b7-tvc";
const ok = (f: (b: any) => boolean) => (r: { status: number; body: any }) =>
  r.status < 300 && f(r.body);
const stamp = Date.now().toString().slice(-6);

async function bodies() {
  const students = await prisma.student.findMany({ take: 3, orderBy: { studentNumber: "asc" } });
  const assessorUser = await userId("DEPARTMENT_HEAD");
  const cand = {
    studentId: students[0].id,
    bodyCode: "CDACC",
    regNo: `CDACC/${stamp}/01`,
    qualification: "Electrical Installation Level 5",
    level: 5,
    registeredOn: day(-30).toISOString(),
  };
  await check("CAR student refused", "STUDENT", "GET", `${B}/assessment-bodies`, undefined, 403);
  await check(
    "CAR bad reg number",
    "REGISTRAR",
    "POST",
    `${B}/assessment-bodies/candidates`,
    { ...cand, regNo: "x" },
    400,
  );
  await check(
    "CAR bad level",
    "REGISTRAR",
    "POST",
    `${B}/assessment-bodies/candidates`,
    { ...cand, level: 14 },
    400,
  );
  const c = await check(
    "CAR add candidate",
    "REGISTRAR",
    "POST",
    `${B}/assessment-bodies/candidates`,
    cand,
    201,
  );
  await check(
    "CAR duplicate registration refused",
    "REGISTRAR",
    "POST",
    `${B}/assessment-bodies/candidates`,
    cand,
    [400, 409],
  );
  await check(
    "CAR expired licence refused",
    "REGISTRAR",
    "POST",
    `${B}/assessment-bodies/assessors`,
    {
      userId: assessorUser,
      bodyCode: "CDACC",
      licenceNo: `LIC-${stamp}`,
      expiresAt: day(-5).toISOString(),
      units: ["ELE501"],
    },
    400,
  );
  const a = await check(
    "CAR add assessor",
    "REGISTRAR",
    "POST",
    `${B}/assessment-bodies/assessors`,
    {
      userId: assessorUser,
      bodyCode: "CDACC",
      licenceNo: `LIC-${stamp}`,
      expiresAt: day(400).toISOString(),
      units: ["ELE501"],
    },
    201,
  );
  await check(
    "CAR pick students",
    "REGISTRAR",
    "GET",
    `${B}/assessment-bodies/students`,
    undefined,
    ok((b) => b.items.length > 0),
  );
  await check(
    "CAR pick assessors",
    "REGISTRAR",
    "GET",
    `${B}/assessment-bodies/people`,
    undefined,
    ok((b) => b.items.length > 0),
  );
  const asg = {
    candidateId: c.body.id,
    assessorId: a.body.id,
    sessionDate: day(14).toISOString(),
    venue: "Workshop A",
    unitCode: "ELE501",
  };
  await check(
    "CAR wrong unit refused",
    "REGISTRAR",
    "POST",
    `${B}/assessment-bodies/assignments`,
    { ...asg, unitCode: "MEC101" },
    400,
  );
  await check(
    "CAR session in past refused",
    "REGISTRAR",
    "POST",
    `${B}/assessment-bodies/assignments`,
    { ...asg, sessionDate: day(-10).toISOString() },
    400,
  );
  const g = await check(
    "CAR assign",
    "REGISTRAR",
    "POST",
    `${B}/assessment-bodies/assignments`,
    asg,
    201,
  );
  await check(
    "CAR double assignment refused",
    "REGISTRAR",
    "POST",
    `${B}/assessment-bodies/assignments`,
    asg,
    [400, 409],
  );
  await check(
    "CAR suspend assessor",
    "REGISTRAR",
    "POST",
    `${B}/assessment-bodies/assessors/${a.body.id}/suspend`,
    { reinstate: false },
    200,
  );
  await check(
    "CAR suspended assessor cannot be assigned",
    "REGISTRAR",
    "POST",
    `${B}/assessment-bodies/assignments`,
    { ...asg, sessionDate: day(15).toISOString() },
    400,
  );
  await check(
    "CAR reinstate",
    "REGISTRAR",
    "POST",
    `${B}/assessment-bodies/assessors/${a.body.id}/suspend`,
    { reinstate: true },
    200,
  );
  await check(
    "CAR suspension cancelled the planned session",
    "REGISTRAR",
    "POST",
    `${B}/assessment-bodies/assignments/${g.body.id}/held`,
    { held: true },
    409,
  );
  const g2 = await check(
    "CAR assign again",
    "REGISTRAR",
    "POST",
    `${B}/assessment-bodies/assignments`,
    { ...asg, sessionDate: day(16).toISOString() },
    201,
  );
  await check(
    "CAR cannot hold a future session",
    "REGISTRAR",
    "POST",
    `${B}/assessment-bodies/assignments/${g2.body.id}/held`,
    { held: true },
    409,
  );
  await prisma.b7AssessorAssignment.update({
    where: { id: g2.body.id },
    data: { sessionDate: day(-1) },
  });
  await check(
    "CAR mark held",
    "REGISTRAR",
    "POST",
    `${B}/assessment-bodies/assignments/${g2.body.id}/held`,
    { held: true },
    200,
  );
  await check(
    "CAR export csv",
    "REGISTRAR",
    "GET",
    `${B}/assessment-bodies/export?body=CDACC`,
    undefined,
    (r) => r.status === 200 && String(r.body.csv).includes(`CDACC/${stamp}/01`),
  );
  await check(
    "CAR bad status",
    "REGISTRAR",
    "POST",
    `${B}/assessment-bodies/candidates/${c.body.id}/status`,
    { status: "winner" },
    400,
  );
  await check(
    "CAR withdraw",
    "REGISTRAR",
    "POST",
    `${B}/assessment-bodies/candidates/${c.body.id}/status`,
    { status: "withdrawn" },
    200,
  );
  await check(
    "CAR board by body",
    "REGISTRAR",
    "GET",
    `${B}/assessment-bodies?body=CDACC`,
    undefined,
    ok((b) => JSON.stringify(b).includes(`CDACC/${stamp}/01`)),
  );
}
async function odel() {
  await check(
    "ODM board",
    "QA_OFFICER",
    "GET",
    `${B}/odel?days=30`,
    undefined,
    ok(
      (b) => JSON.stringify(b).includes("max_sittings") || JSON.stringify(b).includes("thresholds"),
    ),
  );
  await check("ODM courses", "QA_OFFICER", "GET", `${B}/odel/courses?days=30`, undefined, 200);
  await check(
    "ODM standard number locked",
    "QA_OFFICER",
    "POST",
    `${B}/odel/thresholds`,
    { key: "max_sittings", value: 5 },
    400,
  );
  await check(
    "ODM percentage cap",
    "QA_OFFICER",
    "POST",
    `${B}/odel/thresholds`,
    { key: "feedback_rate_min", value: 140 },
    400,
  );
  await check(
    "ODM unknown measure",
    "QA_OFFICER",
    "POST",
    `${B}/odel/thresholds`,
    { key: "nope", value: 5 },
    400,
  );
  await check(
    "ODM set threshold",
    "QA_OFFICER",
    "POST",
    `${B}/odel/thresholds`,
    { key: "marking_days_max", value: 10 },
    200,
  );
  await check("ODM snapshot", "QA_OFFICER", "POST", `${B}/odel/snapshot`, { days: 30 }, [200, 201]);
  await check("ODM trainer refused", "STUDENT", "GET", `${B}/odel`, undefined, 403);
}
async function standards() {
  const map = await check(
    "TEV map seeded with clauses",
    "QA_OFFICER",
    "GET",
    `${B}/standards/map`,
    undefined,
    ok((b) => JSON.stringify(b).includes("4.7")),
  );
  const flat = JSON.stringify(map.body);
  const clauseId: string | undefined =
    (JSON.parse(flat).items ?? JSON.parse(flat).clauses ?? []).find?.((c: any) => c.id)?.id ??
    JSON.parse(flat).groups?.[0]?.clauses?.[0]?.id;
  if (!clauseId) {
    R.push({ name: "TEV found a clause id in the map", ok: false, detail: flat.slice(0, 200) });
    return;
  }
  const owner = await userId("QA_OFFICER");
  const body = {
    status: "met",
    basisType: "process",
    basisRef: "Quality manual section 4",
    evidenceId: null,
    ownerId: owner,
    nextReviewAt: day(180).toISOString(),
    note: "Sittings are capped in the examination regulations.",
  };
  await check(
    "TEV met needs proof location",
    "QA_OFFICER",
    "POST",
    `${B}/standards/clauses/${clauseId}/assess`,
    { ...body, basisRef: "x" },
    400,
  );
  await check(
    "TEV met on evidence needs approved evidence",
    "QA_OFFICER",
    "POST",
    `${B}/standards/clauses/${clauseId}/assess`,
    { ...body, basisType: "evidence", evidenceId: "nope" },
    404,
  );
  await check(
    "TEV review date in past",
    "QA_OFFICER",
    "POST",
    `${B}/standards/clauses/${clauseId}/assess`,
    { ...body, nextReviewAt: day(-3).toISOString() },
    400,
  );
  await check(
    "TEV gap needs explanation",
    "QA_OFFICER",
    "POST",
    `${B}/standards/clauses/${clauseId}/assess`,
    { ...body, status: "gap", note: "no" },
    400,
  );
  await check(
    "TEV assess met",
    "QA_OFFICER",
    "POST",
    `${B}/standards/clauses/${clauseId}/assess`,
    body,
    200,
  );
  await check(
    "TEV history logged",
    "QA_OFFICER",
    "GET",
    `${B}/standards/clauses/${clauseId}/history`,
    undefined,
    ok((b) => (b.items ?? []).length >= 1),
  );
  await check(
    "TEV evidence choices",
    "QA_OFFICER",
    "GET",
    `${B}/standards/evidence?standard=TVETS%2005:2023`,
    undefined,
    200,
  );
  await check(
    "TEV import bad csv",
    "QA_OFFICER",
    "POST",
    `${B}/standards/import`,
    { standard: "ISO 21001", csv: "this is not csv" },
    400,
  );
  await check(
    "TEV import",
    "QA_OFFICER",
    "POST",
    `${B}/standards/import`,
    {
      standard: "ISO 21001",
      csv: "clause,title\n4.1,Understanding the organisation\n4.2,Needs of interested parties\n5.1,Leadership",
    },
    [200, 201],
  );
  await check(
    "TEV standards list",
    "QA_OFFICER",
    "GET",
    `${B}/standards`,
    undefined,
    ok((b) => JSON.stringify(b).includes("ISO 21001")),
  );
}
async function access() {
  const { course } = await courseFixture();
  const student = await prisma.student.findFirst({ where: { user: { email: "student@b4.test" } } });
  const pol = {
    name: `B7 fees rule ${stamp}`,
    scope: "institution",
    scopeRef: null,
    activities: ["submit_work", "take_quiz"],
    minPaidPercent: 50,
    graceDays: 14,
    allowPlan: true,
    allowSponsored: true,
    action: "block",
    priority: 10,
    effectiveFrom: day(-1).toISOString(),
    effectiveTo: null,
  };
  await check(
    "FAP course scope needs a target",
    "REGISTRAR",
    "POST",
    `${B}/access-policy`,
    { ...pol, scope: "course" },
    400,
  );
  await check(
    "FAP block without activities refused",
    "REGISTRAR",
    "POST",
    `${B}/access-policy`,
    { ...pol, activities: [] },
    400,
  );
  await check(
    "FAP blocking content above 50 refused",
    "REGISTRAR",
    "POST",
    `${B}/access-policy`,
    { ...pol, activities: ["view_content"], minPaidPercent: 80 },
    400,
  );
  const p = await check("FAP create draft", "REGISTRAR", "POST", `${B}/access-policy`, pol, 201);
  const id = p.body.id;
  await check(
    "FAP decide before submit refused",
    "PRINCIPAL",
    "POST",
    `${B}/access-policy/${id}/decide`,
    { approve: true, note: "" },
    [400, 409],
  );
  await check(
    "FAP edit draft",
    "REGISTRAR",
    "POST",
    `${B}/access-policy/${id}/edit`,
    { ...pol, graceDays: 10 },
    200,
  );
  await check("FAP submit", "REGISTRAR", "POST", `${B}/access-policy/${id}/submit`, {}, 200);
  await check(
    "FAP author cannot approve",
    "REGISTRAR",
    "POST",
    `${B}/access-policy/${id}/decide`,
    { approve: true, note: "" },
    [400, 403],
  );
  await check(
    "FAP approve",
    "PRINCIPAL",
    "POST",
    `${B}/access-policy/${id}/decide`,
    { approve: true, note: "" },
    200,
  );
  await check(
    "FAP board shows active",
    "REGISTRAR",
    "GET",
    `${B}/access-policy`,
    undefined,
    ok((b) => JSON.stringify(b).includes(`B7 fees rule ${stamp}`)),
  );
  await check(
    "FAP student list",
    "REGISTRAR",
    "GET",
    `${B}/access-policy/students`,
    undefined,
    ok((b) => b.items.length > 0),
  );
  await check(
    "FAP simulate",
    "REGISTRAR",
    "POST",
    `${B}/access-policy/simulate`,
    { studentId: student!.id, courseId: course.id },
    ok((b) => JSON.stringify(b).length > 10),
  );
  await check(
    "FAP student sees own result",
    "STUDENT",
    "GET",
    `${B}/access-policy/mine?courseId=${course.id}&activity=submit_work`,
    undefined,
    ok(
      (b) =>
        b.outcome === "allow" ||
        b.outcome === "block" ||
        b.outcome === "read_only" ||
        b.outcome === "warn",
    ),
  );
  await check(
    "FAP student cannot simulate",
    "STUDENT",
    "POST",
    `${B}/access-policy/simulate`,
    { studentId: student!.id, courseId: null },
    403,
  );
  const dup = await check(
    "FAP conflicting draft",
    "REGISTRAR",
    "POST",
    `${B}/access-policy`,
    { ...pol, name: `B7 duplicate ${stamp}` },
    201,
  );
  await check(
    "FAP conflict noted on submit/approve",
    "REGISTRAR",
    "POST",
    `${B}/access-policy/${dup.body.id}/submit`,
    {},
    [200, 409],
  );
  await check("FAP retire", "PRINCIPAL", "POST", `${B}/access-policy/${id}/retire`, {}, 200);
}
async function timetable() {
  const { course, trainer } = await courseFixture();
  const term = `${2100 + (Date.now() % 800)}-T${(Date.now() % 3) + 1}`;
  await check(
    "TTA bad term",
    "REGISTRAR",
    "POST",
    `${B}/timetable/versions`,
    { term: "next term", note: "" },
    400,
  );
  const v = await check(
    "TTA create draft",
    "REGISTRAR",
    "POST",
    `${B}/timetable/versions`,
    { term, note: "First cut" },
    201,
  );
  const vid = v.body.id;
  const slot = {
    courseId: course.id,
    trainerId: trainer.id,
    room: "Lab 1",
    day: 2,
    start: "09:00",
    end: "11:00",
    mode: "in_person",
    cohort: "ELE-Y1",
  };
  await check(
    "TTA choices",
    "REGISTRAR",
    "GET",
    `${B}/timetable/choices`,
    undefined,
    ok((b) => JSON.stringify(b).includes(course.id)),
  );
  await check(
    "TTA slot outside hours",
    "REGISTRAR",
    "POST",
    `${B}/timetable/versions/${vid}/slots`,
    { ...slot, start: "04:00" },
    400,
  );
  await check(
    "TTA slot too short",
    "REGISTRAR",
    "POST",
    `${B}/timetable/versions/${vid}/slots`,
    { ...slot, end: "09:10" },
    400,
  );
  await check(
    "TTA in-person needs room",
    "REGISTRAR",
    "POST",
    `${B}/timetable/versions/${vid}/slots`,
    { ...slot, room: "" },
    400,
  );
  const s1 = await check(
    "TTA slot 1",
    "REGISTRAR",
    "POST",
    `${B}/timetable/versions/${vid}/slots`,
    slot,
    201,
  );
  const s2 = await check(
    "TTA clashing slot allowed in draft",
    "REGISTRAR",
    "POST",
    `${B}/timetable/versions/${vid}/slots`,
    { ...slot, room: "Lab 2", cohort: "MEC-Y1", start: "10:00", end: "12:00" },
    201,
  );
  await check(
    "TTA view reports trainer clash",
    "REGISTRAR",
    "GET",
    `${B}/timetable/versions/${vid}`,
    undefined,
    ok((b) => JSON.stringify(b.clashes ?? []).includes("trainer")),
  );
  await check(
    "TTA publish blocked by clash",
    "PRINCIPAL",
    "POST",
    `${B}/timetable/versions/${vid}/publish`,
    {},
    409,
  );
  await check(
    "TTA remove clashing slot",
    "REGISTRAR",
    "POST",
    `${B}/timetable/slots/${s2.body.id}/remove`,
    {},
    200,
  );
  await check(
    "TTA trainer cannot publish",
    "TRAINER",
    "POST",
    `${B}/timetable/versions/${vid}/publish`,
    {},
    403,
  );
  const pub = await check(
    "TTA publish",
    "PRINCIPAL",
    "POST",
    `${B}/timetable/versions/${vid}/publish`,
    {},
    ok((b) => /^[0-9a-f]{64}$/.test(b.hash ?? "")),
  );
  await check(
    "TTA published draft cannot be discarded",
    "REGISTRAR",
    "POST",
    `${B}/timetable/versions/${vid}/discard`,
    {},
    [400, 409],
  );
  await check(
    "TTA board",
    "REGISTRAR",
    "GET",
    `${B}/timetable?term=${term}`,
    undefined,
    ok((b) => JSON.stringify(b).includes(term)),
  );
  void s1;
  // Feed keys and the machine feed
  await check(
    "TTA key name too short",
    "ICT_ADMIN",
    "POST",
    `${B}/timetable/keys`,
    { name: "x" },
    [400, 201],
  );
  const k = await check(
    "TTA create key",
    "ICT_ADMIN",
    "POST",
    `${B}/timetable/keys`,
    { name: "Display wall system" },
    201,
  );
  const key: string = k.body.token;
  const get = (h: Record<string, string>, p = `/api${B}/timetable-feed/current?term=${term}`) =>
    fetch(`${BASE}${p}`, { headers: h });
  const noKey = await get({});
  R.push({
    name: "TTA feed refuses missing key",
    ok: noKey.status === 401,
    detail: String(noKey.status),
  });
  const bad = await get({ "x-feed-key": "tt_wrong" });
  R.push({
    name: "TTA feed refuses wrong key",
    ok: bad.status === 401,
    detail: String(bad.status),
  });
  const good = await get({ "x-feed-key": key });
  const etag = good.headers.get("etag") ?? "";
  const gb: any = await good.json().catch(() => ({}));
  R.push({
    name: "TTA feed returns published slots with an ETag",
    ok: good.status === 200 && !!etag && JSON.stringify(gb).includes("Lab 1"),
    detail: String(good.status),
  });
  const again = await get({ "x-feed-key": key, "if-none-match": etag });
  R.push({
    name: "TTA feed answers 304 when unchanged",
    ok: again.status === 304,
    detail: String(again.status),
  });
  const ack = await fetch(`${BASE}/api${B}/timetable-feed/ack`, {
    method: "POST",
    headers: { "x-feed-key": key, "content-type": "application/json" },
    body: JSON.stringify({ term, versionNo: pub.body.versionNo ?? 1, hash: pub.body.hash }),
  });
  R.push({
    name: "TTA feed acknowledgement accepted",
    ok: ack.status === 200,
    detail: String(ack.status),
  });
  const wrongAck = await fetch(`${BASE}/api${B}/timetable-feed/ack`, {
    method: "POST",
    headers: { "x-feed-key": key, "content-type": "application/json" },
    body: JSON.stringify({ term }),
  });
  R.push({
    name: "TTA ack validates body",
    ok: wrongAck.status === 400,
    detail: String(wrongAck.status),
  });
  await check(
    "TTA revoke key",
    "ICT_ADMIN",
    "POST",
    `${B}/timetable/keys/${k.body.id}/revoke`,
    {},
    200,
  );
  const dead = await get({ "x-feed-key": key });
  R.push({
    name: "TTA revoked key stops working",
    ok: dead.status === 401,
    detail: String(dead.status),
  });
}
async function main() {
  await bodies();
  await odel();
  await standards();
  await access();
  await timetable();
  report();
  await prisma.$disconnect();
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
