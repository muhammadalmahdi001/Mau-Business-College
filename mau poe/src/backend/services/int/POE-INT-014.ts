import { createHash } from "node:crypto";
import { conflict, defineService, ensure, needRt, notFound } from "../../core/service";
import { scrub } from "../ops/POE-OPS-008";
export interface IntegrationFailure {
  id: string;
  integration: string;
  operation: string;
  fingerprint: string;
  message: string;
  status?: number;
  firstAt: string;
  lastAt: string;
  count: number;
  state: "open" | "acknowledged" | "resolved";
  acknowledgedBy?: string;
  resolvedBy?: string;
  resolvedAt?: string;
  resolution?: string;
  sample: { entityKind?: string; entityId?: string };
}
type In =
  | {
      op: "record";
      integration: string;
      operation: string;
      message: string;
      status?: number;
      entityKind?: string;
      entityId?: string;
    }
  | { op: "list"; integration?: string; state?: IntegrationFailure["state"] }
  | { op: "ack"; id: string }
  | { op: "resolve"; id: string; resolution: string };
/** Integration failure log: repeated identical failures are folded into ONE record with a count (fingerprint = integration + operation + normalised message), messages are scrubbed of secrets/personal data (OPS-008), and failures need a human to acknowledge and resolve them with a note. A resolved failure that recurs reopens. Publishes an event only on first occurrence and on reopen so noise does not become alert fatigue. */
export default defineService<In, any>(
  {
    code: "POE-INT-014",
    name: "Record integration failures",
    roles: ["system_admin", "institution_admin", "registrar", "qa_officer"],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const col = "integration.failures";
    const now = ctx.now().toISOString();
    if (i.op === "list")
      return {
        failures: rt.store
          .list<IntegrationFailure>(
            col,
            (f) =>
              (!i.integration || f.integration === i.integration) &&
              (!i.state || f.state === i.state),
          )
          .map((x) => x.doc)
          .sort((a, b) => b.lastAt.localeCompare(a.lastAt)),
      };
    if (i.op === "record") {
      ensure(
        /^[a-z0-9_.-]{2,40}$/.test(i.integration),
        "integration name must be 2-40 lowercase characters",
      );
      const msg = scrub(i.message).slice(0, 300);
      const fp = createHash("sha256")
        .update(`${i.integration}|${i.operation}|${msg.replace(/\d+/g, "N")}`)
        .digest("hex")
        .slice(0, 16);
      const cur = rt.store.get<IntegrationFailure>(col, fp);
      const doc: IntegrationFailure = cur
        ? {
            ...cur,
            count: cur.count + 1,
            lastAt: now,
            state: cur.state === "resolved" ? "open" : cur.state,
            status: i.status ?? cur.status,
          }
        : {
            id: fp,
            integration: i.integration,
            operation: i.operation,
            fingerprint: fp,
            message: msg,
            status: i.status,
            firstAt: now,
            lastAt: now,
            count: 1,
            state: "open",
            sample: { entityKind: i.entityKind, entityId: i.entityId },
          };
      rt.store.put(col, fp, doc);
      if (!cur || cur.state === "resolved")
        rt.bus.publish("integration.failure", {
          id: fp,
          integration: i.integration,
          operation: i.operation,
          reopened: !!cur,
        });
      return { id: fp, count: doc.count, state: doc.state };
    }
    const f = rt.store.get<IntegrationFailure>(col, i.id);
    if (!f) throw notFound("failure not found");
    if (i.op === "ack") {
      if (f.state !== "open") throw conflict(`failure is ${f.state}`);
      rt.store.put(col, f.id, { ...f, state: "acknowledged", acknowledgedBy: ctx.actor.id });
      return { state: "acknowledged" };
    }
    ensure(i.resolution.trim().length >= 10, "say what fixed it (at least 10 characters)");
    if (f.state === "resolved") throw conflict("already resolved");
    rt.store.put(col, f.id, {
      ...f,
      state: "resolved",
      resolvedBy: ctx.actor.id,
      resolvedAt: now,
      resolution: i.resolution.trim(),
    });
    rt.audit({
      actor: ctx.actor.id,
      action: "integration.failure_resolved",
      entity: "integration",
      entityId: f.integration,
      data: { id: f.id },
    });
    return { state: "resolved" };
  },
);
