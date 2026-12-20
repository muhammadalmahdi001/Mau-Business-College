import { C } from "./collections";
import type { DomainEvent, Runtime } from "./types";

export interface AutomationRule {
  id: string;
  description: string;
  on: string;
  enabled: boolean;
  when?: unknown;
  actions: Array<{ service: string; input: unknown; priority?: number; delaySec?: number }>;
}

/** Built-in rules: what the subsystem does by itself when something happens. Operators can add or disable rules in the store. */
export const DEFAULT_RULES: AutomationRule[] = [
  {
    id: "assign-on-submit",
    description: "When a portfolio is submitted, choose an assessor automatically",
    on: "portfolio.submitted",
    enabled: true,
    actions: [
      {
        service: "POE-AUTO-003",
        input: { portfolioId: { $: "event.data.portfolioId" } },
        priority: 3,
      },
    ],
  },
  {
    id: "start-review-on-assign",
    description: "Move a submitted portfolio into review once an assessor has been assigned",
    on: "review.assigned",
    enabled: true,
    actions: [
      {
        service: "POE-CORE-010",
        input: {
          portfolioId: { $: "event.data.portfolioId" },
          to: "under_review",
          reason: "assessor assigned automatically",
        },
        priority: 3,
      },
    ],
  },
  {
    id: "recheck-readiness-on-evidence",
    description: "Re-evaluate submission readiness when evidence is accepted",
    on: "evidence.accepted",
    enabled: true,
    actions: [
      {
        service: "POE-AUTO-010",
        input: { portfolioId: { $: "event.data.portfolioId" } },
        priority: 6,
      },
    ],
  },
  {
    id: "handle-quarantine",
    description: "Alert the right people when an upload is quarantined",
    on: "evidence.quarantined",
    enabled: true,
    actions: [
      {
        service: "POE-AUTO-011",
        input: { evidenceId: { $: "event.data.evidenceId" }, reason: { $: "event.data.reason" } },
        priority: 2,
      },
    ],
  },
  {
    id: "prepare-export-on-verify",
    description: "Prepare an export manifest when a portfolio is verified",
    on: "portfolio.verified",
    enabled: true,
    actions: [
      {
        service: "POE-AUTO-020",
        input: { portfolioId: { $: "event.data.portfolioId" } },
        priority: 6,
      },
    ],
  },
  {
    id: "triage-dead-jobs",
    description: "Classify dead-lettered jobs and decide whether to re-drive",
    on: "job.dead",
    enabled: true,
    actions: [
      { service: "POE-AUTO-012", input: { jobId: { $: "event.data.jobId" } }, priority: 8 },
    ],
  },
  {
    id: "track-integration-failures",
    description: "Feed integration failures to the circuit breaker",
    on: "integration.failed",
    enabled: true,
    actions: [
      {
        service: "POE-AUTO-019",
        input: {
          op: "record",
          integration: { $: "event.data.integration" },
          ok: false,
          errorKind: { $: "event.data.errorKind" },
        },
        priority: 4,
      },
    ],
  },
];

/**
 * Turns domain events into queued service calls. Matching and template expansion are done by POE-AUTO-001 (a service, so the
 * rules are testable and the same logic can be previewed in the UI); this class only wires events to the queue.
 * Each (rule, event, action) gets an idempotency key, so replays of an event never run an action twice.
 */
export class Automation {
  constructor(private rt: Runtime) {}

  seed(): void {
    for (const r of DEFAULT_RULES)
      if (this.rt.store.version(C.rules, r.id) === 0) this.rt.store.put(C.rules, r.id, r);
  }
  rules(): AutomationRule[] {
    return this.rt.store.list<AutomationRule>(C.rules).map((v) => v.doc);
  }

  attach(): () => void {
    return this.rt.bus.subscribe("automation", "*", async (e) => {
      await this.onEvent(e);
    });
  }

  async onEvent(e: DomainEvent): Promise<number> {
    const svc = this.rt.services["POE-AUTO-001"];
    if (!svc) throw new Error("POE-AUTO-001 (rule evaluation) is not registered");
    const out: {
      matches: Array<{
        ruleId: string;
        actions: Array<{ service: string; input: unknown; priority?: number; delaySec?: number }>;
      }>;
    } = await svc.execute(
      { rules: this.rules(), event: e },
      {
        actor: { id: "system:automation", roles: ["system_admin"] },
        now: this.rt.clock,
        rt: this.rt,
      },
    );
    let n = 0;
    for (const m of out.matches)
      m.actions.forEach((a, i) => {
        const runAt = a.delaySec
          ? new Date(this.rt.clock().getTime() + a.delaySec * 1000).toISOString()
          : undefined;
        this.rt.queue.enqueue({
          type: `service:${a.service}`,
          input: a.input,
          key: `rule:${m.ruleId}:evt:${e.seq}:${i}`,
          priority: a.priority ?? 5,
          runAt,
        });
        this.rt.store.put(C.ruleRuns, `${m.ruleId}:${e.seq}:${i}`, {
          ruleId: m.ruleId,
          eventSeq: e.seq,
          eventType: e.type,
          service: a.service,
          at: this.rt.clock().toISOString(),
        });
        n++;
      });
    return n;
  }
}
