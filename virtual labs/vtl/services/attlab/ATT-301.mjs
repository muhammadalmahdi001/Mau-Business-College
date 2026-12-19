import { svc, f } from "../../core/define.mjs";
import { need, forbid } from "../../core/util.mjs";
import {
  docHash,
  createRequest,
  signByToken,
  viewByToken,
  revoke,
  verifyRecord,
  certificate,
  getRequest,
  listRequests,
  publicKeyInfo,
  statement,
  MAX_OTP_TRIES,
} from "../../core/lib/esign.mjs";
const ENTRIES = [
  {
    date: "2026-09-07",
    from: "08:00",
    to: "17:00",
    task: "Configured VLANs on a 24-port switch and documented the port map",
  },
  {
    date: "2026-09-08",
    from: "08:00",
    to: "17:00",
    task: "Installed Ubuntu Server on two machines and set up SSH key login",
  },
  {
    date: "2026-09-09",
    from: "08:00",
    to: "16:00",
    task: "Crimped and tested 20 patch cables; fixed two failed runs",
  },
];
const pub = (r) => ({
  id: r.id,
  student: r.studentName,
  period: r.period,
  employer: r.employer.name,
  status: r.status,
  createdAt: r.createdAt,
  expiresAt: r.expiresAt,
  docHash: r.docHash,
  entries: r.entries.length,
});
export default svc({
  id: "ATT-301",
  lab: "ATTLAB",
  title: "Employer e-signature of attachment logbooks",
  summary:
    "The student sends a logbook period for signature; the workplace supervisor (no VTL account needed) receives a one-time link by email and a separate one-time code by SMS, reads the entries on a signing page, types their name and confirms. The record is fingerprinted (SHA-256 of the canonical entries), signed with an Ed25519 key, protected by a hash-chained evidence log, locked after 5 wrong codes, expiring after 7 days and revocable by staff. Anyone can later verify that the content, signature and log are intact, and a certificate of signature can be printed. Delivery uses the shared outbox (AUT-301 sends it).",
  stateful: true,
  untested:
    "not exercised with a real employer on a real phone and mailbox, and not reviewed against the institution's or CDACC's rules on what counts as an acceptable electronic signature: the cryptography, one-time-code, lock-out and tamper checks are tested; legal acceptance and the signing page in real browsers are not.",
  fields: [
    f(
      "action",
      "text",
      "demo",
      "demo | request | status | sign | verify | certificate | revoke | list | key",
      ["demo", "request", "status", "sign", "verify", "certificate", "revoke", "list", "key"],
    ),
    f("entries", "json", ENTRIES),
    f("period", "text", "Attachment weeks 1-2 (7-18 Sep 2026)"),
    f("employerName", "text", "Peter Mwangi Kamau"),
    f("employerEmail", "text", "p.kamau@acme-networks.example"),
    f("employerPhone", "text", "+254722000111"),
    f(
      "delivery",
      "text",
      "queue",
      "queue = outbox only; return = show link and code (classroom sandbox, staff only)",
      ["queue", "return"],
    ),
    f("id", "text", ""),
    f("token", "text", ""),
    f("otp", "text", ""),
    f("typedName", "text", ""),
    f("agree", "text", "no", "", ["no", "yes"]),
    f("reason", "text", ""),
  ],
  async run(i, ctx) {
    const st = ctx.store,
      now = ctx.now().toISOString(),
      staff = ["trainer", "admin"].includes(ctx.user.role),
      mine = (r) => r && (staff || r.studentId === ctx.user.id);
    if (i.action === "key") return publicKeyInfo(st);
    if (i.action === "list")
      return {
        requests: listRequests(st)
          .filter((r) => staff || r.studentId === ctx.user.id)
          .map(pub),
      };
    if (["status", "verify", "certificate", "revoke"].includes(i.action)) {
      const r = getRequest(st, i.id);
      need(r, `no such request "${i.id}"`, undefined);
      forbid(mine(r), "This request belongs to another student");
      if (i.action === "status")
        return {
          ...pub(r),
          signed: r.status === "SIGNED",
          signedAt: r.signature?.body.signedAt || null,
          wrongCodeAttempts: r.tries,
        };
      if (i.action === "verify") return verifyRecord(st, i.id);
      if (i.action === "certificate") return { certificate: certificate(st, i.id) };
      forbid(staff || r.studentId === ctx.user.id, "Not allowed");
      need(i.reason.length >= 3, "give a reason");
      revoke(st, i.id, ctx.user.id, i.reason, now);
      ctx.audit("esign.revoke", i.id, { reason: i.reason });
      return { id: i.id, status: "REVOKED" };
    }
    if (i.action === "sign") {
      forbid(i.delivery === "return" || staff || !!i.token, "Signing needs the link token");
      const r = signByToken(
        st,
        i.token,
        {
          otp: i.otp,
          typedName: i.typedName,
          agree: i.agree === "yes",
          ip: "service",
          ua: "ATT-301 service",
        },
        now,
      );
      ctx.audit("esign.sign", r.requestId, {});
      return r;
    }
    if (i.action === "request") {
      need(
        i.delivery === "queue" || staff,
        "delivery=return (showing the link and code) is for staff in classroom sandboxes only: otherwise the student could sign for the employer",
      );
      const q = createRequest(st, {
          studentId: ctx.user.id,
          studentName: ctx.user.name || ctx.user.id,
          entries: i.entries,
          period: i.period,
          employerName: i.employerName,
          employerEmail: i.employerEmail,
          employerPhone: i.employerPhone,
          nowIso: now,
        }),
        box = ctx.sys.get("outbox") || [];
      box.push(
        {
          to: i.employerEmail,
          channel: "email",
          stage: "Logbook signature request",
          message: `Dear ${i.employerName},\n\n${q.rec.studentName} asks you to confirm their attachment logbook (${i.period}).\nOpen: /sign.html#${q.token}\nYou will need the one-time code we send to your phone ending ${i.employerPhone.slice(-3)}. The link expires ${q.rec.expiresAt.slice(0, 10)}.`,
          queuedAt: now,
        },
        {
          to: i.employerPhone,
          channel: "sms",
          stage: "Logbook signature code",
          message: `VTL code ${q.otp} to sign ${q.rec.studentName}'s logbook. Do not share it.`,
          queuedAt: now,
        },
      );
      ctx.sys.put("outbox", box);
      ctx.audit("esign.request", q.id, { employer: i.employerEmail });
      return {
        id: q.id,
        status: "PENDING",
        docHash: q.rec.docHash,
        expiresAt: q.rec.expiresAt,
        queued: ["email with link", "sms with code"],
        ...(i.delivery === "return"
          ? { sandbox: { signingPath: `/sign.html#${q.token}`, token: q.token, otp: q.otp } }
          : {}),
      };
    }
    // demo: a complete scripted signing on a scratch store entry
    const q = createRequest(st, {
        studentId: ctx.user.id,
        studentName: ctx.user.name || ctx.user.id,
        entries: i.entries,
        period: i.period,
        employerName: i.employerName,
        employerEmail: i.employerEmail,
        employerPhone: i.employerPhone,
        nowIso: now,
      }),
      steps = [],
      tryStep = (label, fn) => {
        try {
          const r = fn();
          steps.push({ step: label, result: "OK", ...r });
        } catch (e) {
          steps.push({ step: label, result: "REFUSED", reason: e.message });
        }
      };
    tryStep("employer opens link", () => ({
      entries: viewByToken(st, q.token, now).entries.length,
    }));
    tryStep("wrong code", () =>
      signByToken(
        st,
        q.token,
        { otp: "000000" === q.otp ? "111111" : "000000", typedName: i.employerName, agree: true },
        now,
      ),
    );
    tryStep("right code, wrong typed name", () =>
      signByToken(st, q.token, { otp: q.otp, typedName: "Someone Else", agree: true }, now),
    );
    tryStep("right code, box not ticked", () =>
      signByToken(st, q.token, { otp: q.otp, typedName: i.employerName, agree: false }, now),
    );
    tryStep("signs", () => {
      const r = signByToken(
        st,
        q.token,
        { otp: q.otp, typedName: i.employerName, agree: true, ip: "203.0.113.9", ua: "demo" },
        now,
      );
      return { signature: r.signature.sig.slice(0, 24) + "…" };
    });
    tryStep("signs a second time", () =>
      signByToken(st, q.token, { otp: q.otp, typedName: i.employerName, agree: true }, now),
    );
    const good = verifyRecord(st, q.id),
      forged = structuredClone(getRequest(st, q.id));
    forged.entries[0].task = "Did nothing";
    const tamperDetected =
      !(
        forged.entries &&
        JSON.stringify(forged.entries) === JSON.stringify(getRequest(st, q.id).entries)
      ) && forged.signature.body.docHash !== docHash(forged.entries);
    return {
      id: q.id,
      steps,
      verification: good,
      tamperTest: { editedAfterSigning: true, detected: tamperDetected },
      certificatePreview: certificate(st, q.id).split("\n").slice(0, 7),
      maxWrongCodes: MAX_OTP_TRIES,
      statement: statement(getRequest(st, q.id)),
      note: "The demo signs a scratch request created for you; real requests deliver the link by email and the code by SMS and never show them to the student.",
    };
  },
});
