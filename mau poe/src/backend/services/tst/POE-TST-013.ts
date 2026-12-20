import { defineService } from "../../core/service";
import { expect, expectEq, runProbe, type ProbeReport } from "../../core/probe";
import { ACTORS, submitDemo, type Scratch } from "../../runtime/scratch";
import { C } from "../../runtime/collections";
import { queueNotification } from "../../runtime/domain";
import type { Notifier } from "../../runtime/types";

type Sent = Parameters<Notifier["send"]>[0];
const SECRET_RATIONALE = "ZEBRA-SECRET-RATIONALE-4471";
/**
 * Integration test of notifications through the real outbox, dispatcher and a recording delivery adapter. A submission produces the
 * assessor's assignment message; a transient delivery failure is retried and delivered once under one dedupe key; queueing the same
 * notification again sends nothing more; quiet hours hold ordinary messages but not urgent ones; a recipient with no address is
 * suppressed with a reason rather than dropped; the per-recipient hourly cap defers the excess; and message text never carries an
 * assessor's rationale or a file name.
 */
export default defineService<Record<string, never>, ProbeReport>(
  {
    code: "POE-TST-013",
    name: "Integration-test notifications",
    roles: ["system_admin", "institution_admin", "qa_officer"],
  },
  (_i, ctx) => {
    const sent: Sent[] = [];
    let failNext = 0;
    const notifier: Notifier = {
      async send(m) {
        if (failNext-- > 0) throw new Error("smtp 451 try again later");
        sent.push(m);
        return { ref: `ref-${sent.length}` };
      },
    };
    return runProbe(
      ctx,
      {
        code: "POE-TST-013",
        title: "Notifications",
        profile: "smoke",
        scratch: { demo: true, notifier },
      },
      async (p, s) => {
        const sc = s as Scratch;
        const dispatch = (o: object = {}) => sc.call<any>("POE-AUTO-021", o, ACTORS.admin);
        const outbox = () => sc.rt.store.list<any>(C.outbox).map((x) => x.doc);
        await p.check(
          "submitting queues the assignment message for the assessor, addressed from the staff directory and not yet sent",
          async () => {
            await submitDemo(sc);
            await sc.settle();
            const m = outbox().find((n) => n.template === "review.assigned");
            expect(!!m, "no review.assigned message queued");
            expectEq([m.to, m.channel, m.status], ["A1", "email", "pending"], "queued message");
            expect(!!m.dedupeKey, "no dedupe key");
            expectEq(sent.length, 0, "messages delivered before dispatch");
          },
        );
        await p.check(
          "a transient delivery failure is retried after a back-off and the message is delivered exactly once under one dedupe key",
          async () => {
            failNext = 1;
            const r1 = await dispatch();
            expectEq([r1.sent, r1.deferred], [0, 1], "first dispatch");
            const m1 = outbox().find((n) => n.template === "review.assigned");
            expectEq([m1.status, m1.attempts], ["pending", 1], "after the failure");
            expect(/451/.test(m1.lastError), "failure reason not kept");
            expectEq((await dispatch()).sent, 0, "dispatch before the back-off ends");
            sc.tick(2 * 3600_000);
            const r2 = await dispatch();
            expectEq(r2.sent, 1, "second dispatch");
            expectEq(sent.length, 1, "messages delivered");
            expectEq([sent[0].to, sent[0].channel], ["asha@example.test", "email"], "delivered to");
            expect(/P1/.test(sent[0].subject), `subject: ${sent[0].subject}`);
            expectEq((await dispatch()).sent, 0, "a third dispatch");
            expectEq(sent.length, 1, "duplicates after a third dispatch");
            expectEq(
              outbox().find((n) => n.template === "review.assigned").status,
              "sent",
              "final status",
            );
          },
        );
        await p.check(
          "queueing the same notification again does not send a second message",
          async () => {
            const m = outbox().find((n) => n.template === "review.assigned");
            const again = queueNotification(
              sc.rt.store,
              {
                to: m.to,
                channel: "email",
                template: m.template,
                vars: m.vars,
                dedupeKey: m.dedupeKey,
              },
              sc.clock.now.toISOString(),
            );
            expectEq(again.queued, false, "queued again");
            await dispatch();
            expectEq(sent.length, 1, "messages after the repeat");
          },
        );
        await p.check(
          "quiet hours hold ordinary messages until the morning; urgent messages go through",
          async () => {
            const n0 = sent.length;
            const at = sc.clock.now.toISOString();
            const q = (key: string, priority: "normal" | "urgent") =>
              queueNotification(
                sc.rt.store,
                {
                  to: "A1",
                  channel: "email",
                  template: "review.reminder",
                  vars: { portfolioId: "P1", pctUsed: "80", dueAt: "2026-10-29" },
                  dedupeKey: key,
                  priority,
                },
                at,
              );
            sc.clock.now = new Date("2026-10-22T20:30:00Z");
            /* 23:30 in Nairobi */ q("quiet-1", "normal");
            q("quiet-2", "urgent");
            const r = await dispatch();
            expectEq([r.sent, r.deferred], [1, 1], "dispatch at 23:30");
            expectEq(sent.length - n0, 1, "delivered at night");
            expect(
              sent.at(-1)!.dedupeKey === "quiet-2",
              "the urgent message should be the one delivered",
            );
            sc.clock.now = new Date("2026-10-23T04:30:00Z");
            /* 07:30 */ const r2 = await dispatch();
            expectEq(r2.sent, 1, "dispatch at 07:30");
            expect(
              sent.at(-1)!.dedupeKey === "quiet-1",
              "the held message was not delivered in the morning",
            );
          },
        );
        await p.check(
          "a recipient with no address is suppressed with a reason; the others are still delivered",
          async () => {
            const n0 = sent.length;
            sc.rt.store.put(C.person, "L9", {
              id: "L9",
              kind: "student",
              name: "No Email",
              roles: ["student"],
            });
            const at = sc.clock.now.toISOString();
            queueNotification(
              sc.rt.store,
              {
                to: "L9",
                channel: "email",
                template: "nudge.learner",
                vars: { portfolioId: "P9", idleDays: "9" },
                dedupeKey: "noaddr-1",
              },
              at,
            );
            queueNotification(
              sc.rt.store,
              {
                to: "T1",
                channel: "email",
                template: "nudge.trainer",
                vars: { portfolioId: "P1", idleDays: "9" },
                dedupeKey: "noaddr-2",
              },
              at,
            );
            const r = await dispatch();
            expectEq([r.sent, r.suppressed], [1, 1], "dispatch");
            const sup = outbox().find((n) => n.dedupeKey === "noaddr-1");
            expectEq(sup.status, "suppressed", "status");
            expect(/no email address/.test(sup.lastError), `reason: ${sup.lastError}`);
            expectEq(sent.length - n0, 1, "delivered");
          },
        );
        await p.check(
          "the per-recipient hourly cap defers the excess instead of dropping it",
          async () => {
            const n0 = sent.length;
            const at = sc.clock.now.toISOString();
            sc.tick(2 * 3600_000);
            for (let k = 0; k < 7; k++)
              queueNotification(
                sc.rt.store,
                {
                  to: "V1",
                  channel: "email",
                  template: "nudge.coordinator",
                  vars: { portfolioId: `P${k}`, idleDays: "3" },
                  dedupeKey: `cap-${k}`,
                },
                at,
              );
            const r = await dispatch({ perRecipientPerHour: 5 });
            expectEq([r.sent, r.deferred], [5, 2], "dispatch");
            sc.tick(61 * 60_000);
            const r2 = await dispatch({ perRecipientPerHour: 5 });
            expectEq(r2.sent, 2, "next hour");
            expectEq(sent.length - n0, 7, "all delivered in the end");
          },
        );
        await p.check(
          "message text never carries an assessor's rationale, a file name or another learner's details",
          async () => {
            await sc.call(
              "POE-AUD-008",
              {
                op: "record",
                portfolioId: "P1",
                criterionId: "C1",
                outcome: "competent",
                rationale: `Confidential note ${SECRET_RATIONALE} about bench.png`,
              },
              ACTORS.assessor,
            );
            await sc.call(
              "POE-CORE-010",
              { portfolioId: "P1", to: "returned", reason: "Please add a witness statement" },
              ACTORS.assessor,
            );
            await sc.settle();
            sc.tick(3 * 3600_000);
            await dispatch();
            const all = JSON.stringify([...sent, ...outbox()]);
            expect(!all.includes(SECRET_RATIONALE), "the rationale appears in a notification");
            expect(!all.includes("bench.png"), "a file name appears in a notification");
            expect(
              sent.every((m) => !/L2|learner2/i.test(m.body + m.subject)),
              "another learner is named in a message",
            );
          },
        );
      },
    );
  },
);
