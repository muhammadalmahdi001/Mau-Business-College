import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
export default svc({
  id: "AUT-203",
  lab: "AUTLAB",
  title:
    "Fee-arrears reminder engine: staged dunning, idempotent per stage, certificate/exam holds",
  summary:
    "Reads the fee ledger (pushed by the portal or supplied), works out each learner's balance and days overdue, moves them through reminder stages (pre-due nudge, first notice, warning, final demand, access/certificate hold), queues exactly one message per stage per learner so reruns never spam, releases holds when the balance clears and records every action in the audit log.",
  actor: "admin",
  stateful: true,
  fields: [
    f("asOf", "text", "", "blank = today"),
    f("ledger", "json", [], "empty = use the ledger pushed by the portal"),
    f("stages", "json", [
      {
        name: "upcoming",
        fromDay: -7,
        channel: "sms",
        template: "Fee of {balance} is due on {due}.",
      },
      {
        name: "notice",
        fromDay: 1,
        channel: "email",
        template: "Your fee balance of {balance} is overdue by {days} day(s).",
      },
      {
        name: "warning",
        fromDay: 14,
        channel: "email",
        template: "Second notice: {balance} overdue {days} days. Pay to avoid restrictions.",
      },
      {
        name: "final",
        fromDay: 30,
        channel: "email+sms",
        template: "FINAL DEMAND: {balance} overdue {days} days.",
      },
      {
        name: "hold",
        fromDay: 45,
        channel: "system",
        template: "Certificate and exam-card release on hold until {balance} is cleared.",
        hold: true,
      },
    ]),
    f("minBalance", "number", 1),
  ],
  auto: { every: "6h", input: {} },
  run(i, ctx) {
    const L = i.ledger.length ? i.ledger : ctx.sys.get("fee-ledger") || [];
    const now = i.asOf ? new Date(i.asOf + "T00:00:00Z") : ctx.now();
    need(!isNaN(now) && Array.isArray(L), "valid date and ledger");
    const S = [...i.stages].sort((a, b) => a.fromDay - b.fromDay),
      state = ctx.sys.get("dunning") || {},
      outbox = ctx.sys.get("outbox") || [],
      queued = [],
      released = [],
      holds = [];
    let totalOverdue = 0;
    for (const e of L) {
      need(
        e.learner && e.due && Number.isFinite(+e.invoiced) && Number.isFinite(+e.paid),
        "ledger rows need learner, due, invoiced, paid",
      );
      const bal = +e.invoiced - +e.paid,
        due = new Date(e.due + "T00:00:00Z"),
        days = Math.floor((now - due) / 864e5),
        key = `${e.learner}|${e.due}`,
        st = state[key] || { stages: [], hold: false };
      if (bal < i.minBalance) {
        if (st.hold) {
          released.push(e.learner);
          st.hold = false;
          ctx.audit("fees.hold.release", e.learner, { due: e.due });
        }
        state[key] = st;
        continue;
      }
      if (days > 0) totalOverdue += bal;
      const stage = [...S].reverse().find((s) => days >= s.fromDay);
      if (stage && !st.stages.includes(stage.name)) {
        const msg = stage.template
          .replace("{balance}", bal.toLocaleString("en-US"))
          .replace("{due}", e.due)
          .replace("{days}", String(Math.max(0, days)));
        outbox.push({
          to: e.learner,
          channel: stage.channel,
          stage: stage.name,
          message: msg,
          queuedAt: now.toISOString(),
        });
        queued.push({
          learner: e.learner,
          stage: stage.name,
          channel: stage.channel,
          balance: bal,
          daysOverdue: days,
        });
        st.stages.push(stage.name);
        ctx.emit("reminder.queued", { learner: e.learner, stage: stage.name });
      }
      if (stage?.hold && !st.hold) {
        st.hold = true;
        ctx.audit("fees.hold.apply", e.learner, { balance: bal, days });
      }
      if (st.hold) holds.push(e.learner);
      state[key] = st;
    }
    ctx.sys.put("dunning", state);
    ctx.sys.put("outbox", outbox.slice(-2000));
    return {
      asOf: now.toISOString().slice(0, 10),
      ledgerRows: L.length,
      messagesQueuedThisRun: queued.length,
      queued,
      holdsActive: [...new Set(holds)],
      holdsReleased: released,
      totalOverdueAmount: round(totalOverdue, 2),
      idempotent:
        "each (learner, invoice, stage) is queued once: running again changes nothing until a later stage is reached",
      note: "Messages go to the outbox: delivery is done by the portal or the notification service. Legal and consumer rules on debt reminders vary: have the finance office approve the wording.",
    };
  },
});
