// B8 ADS-011 / APP-008 / APP-009 live check: applicant SMS end to end against a local gateway that speaks the
// Africa's Talking contract. Start the API with AFRICASTALKING_API_KEY / _USERNAME / SMS_GATEWAY_BASE_URL set.
import http from "node:http";
import { call } from "./b4-lib.js";
import { prisma } from "../src/lib/prisma.js";
const A = "/registry-b3-applicant",
  A2 = "/registry-b2-applicant";
let pass = 0,
  fail = 0;
const ok = (name: string, cond: boolean, extra = "") => {
  cond ? pass++ : fail++;
  console.log(`${cond ? "PASS" : "FAIL"}  ${name} ${extra}`);
};
type Hit = { apiKey: string | undefined; form: URLSearchParams };
const hits: Hit[] = [];
let mode: "ok" | "reject" = "ok";
const server = http.createServer((req, res) => {
  let b = "";
  req.on("data", (c) => (b += c));
  req.on("end", () => {
    if (req.method !== "POST" || req.url !== "/version1/messaging") {
      res.statusCode = 404;
      return res.end("{}");
    }
    const form = new URLSearchParams(b);
    hits.push({ apiKey: req.headers["apikey"] as string | undefined, form });
    res.setHeader("content-type", "application/json");
    const to = form.get("to") ?? "";
    res.end(
      JSON.stringify({
        SMSMessageData: {
          Message: "Sent to 1/1",
          Recipients: [
            mode === "ok"
              ? { statusCode: 101, number: to, status: "Success" }
              : { statusCode: 403, number: to, status: "InvalidPhoneNumber" },
          ],
        },
      }),
    );
  });
});
const send = (subject: string, body: string, id: string) =>
  call("ADMISSIONS_OFFICER", "POST", `${A}/staff/comms/applications/${id}/send`, {
    topic: "reminders",
    subject,
    body,
  });
async function main() {
  await new Promise<void>((r) => server.listen(9099, "127.0.0.1", r));
  const app = await prisma.application.findFirst({
    where: { refNumber: { startsWith: "B4-APP" } },
    orderBy: { refNumber: "asc" },
  });
  if (!app) {
    console.log("no B4 application — run the b4 seed first");
    process.exit(2);
  }
  await prisma.application.update({ where: { id: app.id }, data: { phone: "0712 345 678" } });
  const prefs = (over: object) =>
    call("APPLICANT", "PUT", `${A2}/me/preferences`, {
      emailEnabled: true,
      smsEnabled: true,
      statusUpdates: true,
      offers: true,
      reminders: true,
      ...over,
    });
  const delivery = () =>
    prisma.admCommDelivery.findFirst({
      where: { applicationId: app.id, channel: "sms" },
      orderBy: { createdAt: "desc" },
    });
  // APP-008: preferences decide whether an SMS is sent
  ok("applicant turns SMS on", (await prefs({})).status === 200);
  const before = hits.length;
  const s1 = await send("Documents due", "Please upload your KCSE slip by Friday.", app.id);
  ok("staff message accepted", [200, 201].includes(s1.status), String(s1.status));
  ok(
    "gateway received exactly one SMS",
    hits.length === before + 1,
    `hits=${hits.length - before}`,
  );
  const h = hits[hits.length - 1];
  ok("API key sent in the apiKey header", h?.apiKey === process.env.AFRICASTALKING_API_KEY);
  ok(
    "number normalised to +254 format",
    h?.form.get("to") === "+254712345678",
    String(h?.form.get("to")),
  );
  ok(
    "username and sender id sent",
    h?.form.get("username") === process.env.AFRICASTALKING_USERNAME && !!h?.form.get("from"),
  );
  ok(
    "message carries subject and body",
    (h?.form.get("message") ?? "").startsWith("Documents due: Please upload"),
  );
  const d1 = await delivery();
  ok("delivery row recorded as sent", d1?.status === "sent", `${d1?.status} ${d1?.reason ?? ""}`);
  ok(
    "applicant sees it in correspondence",
    JSON.stringify(
      (await call("APPLICANT", "GET", `${A2}/me/applications/${app.id}/messages`)).body,
    ).includes("Documents due"),
  );
  // preference off -> no SMS
  await prefs({ smsEnabled: false });
  const b2 = hits.length;
  await send("Second reminder", "Another reminder.", app.id);
  ok(
    "SMS switched off: gateway receives nothing",
    hits.length === b2,
    `new hits=${hits.length - b2}`,
  );
  // APP-009 / ADS-011: gateway refuses -> failed with the reason, then retry succeeds
  await prefs({ smsEnabled: true });
  mode = "reject";
  await send("Will be refused", "This one is rejected by the gateway.", app.id);
  const d2 = await delivery();
  ok(
    "rejected SMS recorded as failed with the gateway's reason",
    d2?.status === "failed" && /rejected|InvalidPhoneNumber/i.test(d2?.reason ?? ""),
    `${d2?.status} | ${d2?.reason}`,
  );
  mode = "ok";
  const rt = await call(
    "ADMISSIONS_OFFICER",
    "POST",
    `${A}/staff/comms/deliveries/${d2?.id}/retry`,
    {},
  );
  ok(
    "staff retry accepted",
    [200, 201].includes(rt.status),
    `${rt.status} ${JSON.stringify(rt.body).slice(0, 80)}`,
  );
  const d3 = await prisma.admCommDelivery.findUnique({ where: { id: d2!.id } });
  ok(
    "retry delivered and attempt counted",
    d3?.status === "sent" && (d3?.attempts ?? 0) >= 1,
    `${d3?.status} attempts=${d3?.attempts}`,
  );
  // gateway down
  await new Promise<void>((r) => server.close(() => r()));
  await send("Gateway down", "Nobody is listening.", app.id);
  const d4 = await delivery();
  ok(
    "unreachable gateway recorded as failed, nothing thrown",
    d4?.status === "failed" && /unreachable|fetch/i.test(d4?.reason ?? ""),
    `${d4?.status} | ${d4?.reason}`,
  );
  // bad phone number
  await prisma.application.update({ where: { id: app.id }, data: { phone: "12ab" } });
  await send("Bad number", "Wrong number on file.", app.id);
  const d5 = await delivery();
  ok(
    "invalid phone number recorded as failed",
    d5?.status === "failed",
    `${d5?.status} | ${d5?.reason}`,
  );
  await prisma.application.update({ where: { id: app.id }, data: { phone: app.phone } });
  console.log(`\n${pass}/${pass + fail} passed`);
  process.exit(fail ? 1 : 0);
}
main().finally(() => prisma.$disconnect());
