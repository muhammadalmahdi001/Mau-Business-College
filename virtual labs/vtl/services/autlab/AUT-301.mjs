import { svc, f } from "../../core/define.mjs";
import { need, sha, round } from "../../core/util.mjs";
import { sendMail, buildMime, SmtpError, EMAIL_RE, E164_RE } from "../../core/lib/smtp.mjs";
import { sendSms, SmsError } from "../../core/lib/sms.mjs";
const env = process.env,
  FINAL = new Set(["SENT", "FAILED", "DEAD", "OPTED_OUT", "UNDELIVERABLE", "UNSUPPORTED"]);
const smtpCfg = (c) => {
  const e = {
    host: env.VTL_SMTP_HOST,
    port: +env.VTL_SMTP_PORT || undefined,
    secure: env.VTL_SMTP_SECURE === "1",
    user: env.VTL_SMTP_USER,
    pass: env.VTL_SMTP_PASS,
    from: env.VTL_SMTP_FROM,
  };
  return {
    ...Object.fromEntries(Object.entries(e).filter(([, v]) => v !== undefined && v !== "")),
    ...c,
  };
};
const smsCfg = (c) => {
  const e = {
    provider: env.VTL_SMS_PROVIDER,
    baseUrl: env.VTL_SMS_URL,
    apiKey: env.VTL_SMS_KEY,
    username: env.VTL_SMS_USERNAME,
    accountSid: env.VTL_SMS_SID,
    authToken: env.VTL_SMS_TOKEN,
    from: env.VTL_SMS_FROM,
  };
  return {
    ...Object.fromEntries(Object.entries(e).filter(([, v]) => v !== undefined && v !== "")),
    ...c,
  };
};
export const normPhone = (p) => {
  const s = String(p || "").replace(/[\s()-]/g, "");
  if (/^\+\d+$/.test(s)) return s;
  if (/^254\d{9}$/.test(s)) return "+" + s;
  if (/^0[17]\d{8}$/.test(s)) return "+254" + s.slice(1);
  return s;
};
const DEMO = [
  {
    to: "amina@college.example",
    channel: "email",
    stage: "Fee reminder 1",
    message:
      "Dear Amina, your fee balance of KES 12,400 is overdue. Please pay via M-Pesa paybill 123456.\n\nAccounts Office",
    queuedAt: "2026-10-30T08:00:00Z",
  },
  {
    to: "brian",
    channel: "sms",
    stage: "Exam notice",
    message: "Brian: Networking exam is Mon 9am, Lab 2. Bring your ID.",
    queuedAt: "2026-10-30T08:00:00Z",
  },
  {
    to: "chebet",
    channel: "digest",
    stage: "digest",
    message: "You have 3 new notifications: 1 result, 2 timetable changes.",
    queuedAt: "2026-10-30T08:00:00Z",
  },
  {
    to: "ghost",
    channel: "sms",
    stage: "Notice",
    message: "Hello",
    queuedAt: "2026-10-30T08:00:00Z",
  },
];
export default svc({
  id: "AUT-301",
  lab: "AUTLAB",
  title:
    "Email and SMS delivery of outbox messages: SMTP, STARTTLS/AUTH, SMS gateways, retry and opt-out",
  summary:
    "Delivers the messages other services queue in the shared outbox. Email goes out through a built-in SMTP client (EHLO, STARTTLS or implicit TLS, AUTH PLAIN/LOGIN, dot-stuffing, UTF-8 MIME, header-injection checks, credentials refused over plain text); SMS goes through Africa's Talking, Twilio or a generic JSON gateway. It resolves learners to addresses from the directory, normalises Kenyan phone numbers to E.164, honours opt-outs and SMS quiet hours, classifies failures as permanent or transient, retries with exponential back-off, dead-letters after the limit and is idempotent per message. With no provider configured it validates and renders every message but sends nothing (dry run).",
  actor: "admin",
  stateful: true,
  auto: { every: "2m", input: {} },
  untested:
    "never run against a real SMTP relay or SMS gateway account (no credentials in the build environment): the SMTP client is tested against an in-process SMTP server (plain, STARTTLS and AUTH) and the SMS adapters against local HTTP servers that mimic the documented request formats.",
  fields: [
    f("smtp", "json", {}, "{host,port,secure,starttls,user,pass,from} (or VTL_SMTP_* env)"),
    f(
      "sms",
      "json",
      {},
      "{provider,baseUrl,apiKey,username,accountSid,authToken,from} (or VTL_SMS_* env)",
    ),
    f("outbox", "json", [], "messages to deliver (empty = the shared outbox)"),
    f("maxPerRun", "number", 50),
    f("maxAttempts", "number", 5),
    f("quietStartHour", "number", 21),
    f("quietEndHour", "number", 6),
    f("tzOffsetMinutes", "number", 180),
    f("asOf", "text", "", "ISO time override"),
    f("allowInsecureLocal", "text", "no", "tests only: plain auth / http to loopback", [
      "no",
      "yes",
    ]),
  ],
  async run(i, ctx) {
    need(
      i.maxPerRun >= 1 &&
        i.maxPerRun <= 500 &&
        i.maxAttempts >= 1 &&
        i.maxAttempts <= 10 &&
        i.quietStartHour >= 0 &&
        i.quietStartHour <= 23 &&
        i.quietEndHour >= 0 &&
        i.quietEndHour <= 23,
      "maxPerRun 1-500, maxAttempts 1-10, quiet hours 0-23",
    );
    const now = i.asOf ? new Date(i.asOf) : ctx.now();
    need(!Number.isNaN(+now), "asOf is not a valid time");
    const local = new Date(+now + i.tzOffsetMinutes * 60000),
      hr = local.getUTCHours(),
      quiet =
        i.quietStartHour > i.quietEndHour
          ? hr >= i.quietStartHour || hr < i.quietEndHour
          : hr >= i.quietStartHour && hr < i.quietEndHour;
    const smtp = smtpCfg(i.smtp),
      sms = smsCfg(i.sms),
      emailLive = !!(smtp.host && smtp.from),
      smsLive = !!sms.provider,
      box = i.outbox.length ? i.outbox : ctx.sys.get("outbox") || [],
      dir = ctx.sys.get("directory")?.users || {},
      opt = ctx.sys.get("optout") || {},
      state = ctx.sys.get("delivery") || {},
      local_ = i.allowInsecureLocal === "yes";
    const tally = {
        sent: 0,
        retry: 0,
        failed: 0,
        dead: 0,
        deferred: 0,
        optedOut: 0,
        undeliverable: 0,
        dryRun: 0,
        unsupported: 0,
        alreadyDone: 0,
        waiting: 0,
      },
      detail = [];
    let tried = 0;
    for (const m of box) {
      const id = sha(JSON.stringify([m.to, m.channel, m.stage, m.queuedAt, m.message])).slice(
          0,
          16,
        ),
        st = state[id];
      if (st && FINAL.has(st.status)) {
        tally.alreadyDone++;
        continue;
      }
      if (st?.nextAt && new Date(st.nextAt) > now) {
        tally.waiting++;
        continue;
      }
      if (tried >= i.maxPerRun) break;
      const ch =
          m.channel === "sms" ? "sms" : ["email", "digest"].includes(m.channel) ? "email" : null,
        rec = (s, extra = {}) => {
          state[id] = {
            ...(st || {}),
            status: s,
            updatedAt: now.toISOString(),
            channel: ch,
            to: m.to,
            ...extra,
          };
        };
      if (!ch) {
        rec("UNSUPPORTED");
        tally.unsupported++;
        detail.push({
          id,
          to: m.to,
          status: "UNSUPPORTED",
          why: `channel "${m.channel}" is not delivered by email/SMS`,
        });
        continue;
      }
      const u = dir[m.to],
        addr =
          ch === "email"
            ? String(m.to).includes("@")
              ? m.to
              : u?.email
            : normPhone(String(m.to).startsWith("+") || /^\d/.test(m.to) ? m.to : u?.phone),
        who = u?.id || m.to;
      if (!addr || !(ch === "email" ? EMAIL_RE.test(addr) : E164_RE.test(addr))) {
        rec("UNDELIVERABLE", {
          reason: !addr
            ? "no address on file"
            : `invalid ${ch === "email" ? "email address" : "phone number"}`,
        });
        tally.undeliverable++;
        detail.push({ id, to: m.to, status: "UNDELIVERABLE", why: state[id].reason });
        continue;
      }
      if (opt[who]?.[ch] || opt[addr]?.[ch]) {
        rec("OPTED_OUT");
        tally.optedOut++;
        detail.push({ id, to: m.to, status: "OPTED_OUT" });
        continue;
      }
      if (ch === "sms" && quiet) {
        tally.deferred++;
        detail.push({
          id,
          to: m.to,
          status: "DEFERRED",
          why: `SMS quiet hours (${i.quietStartHour}:00-${i.quietEndHour}:00 local)`,
        });
        continue;
      }
      tried++;
      const subject = `[VTL] ${m.stage || "Notification"}`;
      if ((ch === "email" && !emailLive) || (ch === "sms" && !smsLive)) {
        let note;
        try {
          if (ch === "email") {
            const b = buildMime({
              from: smtp.from || "vtl@localhost.example",
              to: addr,
              subject,
              text: String(m.message),
            });
            note = `MIME ok (${b.raw.length} bytes)`;
          } else {
            need(String(m.message).length <= 1000, "too long");
            note = `E.164 ok, ${/^[\x00-\x7f]*$/.test(m.message) ? Math.ceil(m.message.length / 153) || 1 : Math.ceil(m.message.length / 67) || 1} segment(s)`;
          }
          tally.dryRun++;
          detail.push({ id, to: m.to, resolved: addr, status: "DRY_RUN", note });
        } catch (e) {
          rec("FAILED", { error: e.message });
          tally.failed++;
          detail.push({ id, to: m.to, status: "FAILED", why: e.message });
        }
        continue;
      }
      try {
        const r =
          ch === "email"
            ? await sendMail({
                ...smtp,
                to: addr,
                subject,
                text: String(m.message),
                allowPlainAuth: local_,
                rejectUnauthorized: !local_,
              })
            : await sendSms({
                ...sms,
                to: addr,
                message: String(m.message),
                allowInsecureLocal: local_,
              });
        rec("SENT", { providerId: r.messageId || r.id || null, attempts: (st?.attempts || 0) + 1 });
        tally.sent++;
        detail.push({
          id,
          to: m.to,
          resolved: addr,
          status: "SENT",
          providerId: state[id].providerId,
        });
      } catch (e) {
        if (!(e instanceof SmtpError || e instanceof SmsError || e?.status === 422)) throw e;
        const attempts = (st?.attempts || 0) + 1,
          permanent = !!e.permanent;
        if (permanent) {
          rec("FAILED", { attempts, error: e.message });
          tally.failed++;
          detail.push({ id, to: m.to, status: "FAILED", why: e.message });
        } else if (attempts >= i.maxAttempts) {
          rec("DEAD", { attempts, error: e.message });
          tally.dead++;
          detail.push({
            id,
            to: m.to,
            status: "DEAD",
            why: `gave up after ${attempts} attempts: ${e.message}`,
          });
        } else {
          const wait = Math.min(2 ** attempts, 360);
          rec("RETRY", {
            attempts,
            error: e.message,
            nextAt: new Date(+now + wait * 60000).toISOString(),
          });
          tally.retry++;
          detail.push({ id, to: m.to, status: "RETRY", why: e.message, retryInMinutes: wait });
        }
      }
    }
    const keys = Object.keys(state);
    if (keys.length > 5000)
      for (const k of keys
        .sort((a, b) => (state[a].updatedAt < state[b].updatedAt ? -1 : 1))
        .slice(0, keys.length - 5000))
        delete state[k];
    if (!i.outbox.length || Object.keys(state).length) ctx.sys.put("delivery", state);
    if (tally.sent || tally.failed || tally.dead) ctx.audit("delivery.run", "AUT-301", tally);
    return {
      providers: {
        email: emailLive ? `smtp ${smtp.host}:${smtp.port || 587}` : "not configured (dry run)",
        sms: smsLive ? sms.provider : "not configured (dry run)",
      },
      quietHoursNow: quiet,
      outboxSize: box.length,
      ...tally,
      detail,
      note: "Idempotent: a message that was SENT, permanently FAILED, DEAD or opted out is never processed again. Credentials come from the input or VTL_SMTP_* / VTL_SMS_* environment variables and are never stored or logged.",
    };
  },
});
