import { defineService } from "../../core/service";
export default defineService<
  {
    events: Array<{
      actor: string;
      action: string;
      at: string;
      success: boolean;
      evidenceId?: string;
      learnerId?: string;
    }>;
    windowMin: number;
    thresholds: { downloads: number; failures: number; distinctLearners: number };
    asOf: string;
  },
  {
    alerts: Array<{
      actor: string;
      kind: "bulk_download" | "repeated_failures" | "wide_learner_access";
      count: number;
    }>;
  }
>(
  {
    code: "POE-SEC-034",
    name: "Support security incident alerts",
    roles: ["system_admin", "qa_officer", "auditor"],
  },
  ({ events, windowMin, thresholds, asOf }) => {
    const since = new Date(Date.parse(asOf) - windowMin * 60000).toISOString();
    const recent = events.filter((e) => e.at >= since && e.at <= asOf);
    const by = new Map<string, typeof recent>();
    for (const e of recent) by.set(e.actor, [...(by.get(e.actor) ?? []), e]);
    const alerts: Array<{
      actor: string;
      kind: "bulk_download" | "repeated_failures" | "wide_learner_access";
      count: number;
    }> = [];
    for (const [actor, es] of [...by].sort(([a], [b]) => a.localeCompare(b))) {
      const dl = es.filter((e) => e.action === "download" && e.success).length;
      const fail = es.filter((e) => !e.success).length;
      const learners = new Set(es.filter((e) => e.learnerId).map((e) => e.learnerId)).size;
      if (dl >= thresholds.downloads) alerts.push({ actor, kind: "bulk_download", count: dl });
      if (fail >= thresholds.failures)
        alerts.push({ actor, kind: "repeated_failures", count: fail });
      if (learners >= thresholds.distinctLearners)
        alerts.push({ actor, kind: "wide_learner_access", count: learners });
    }
    return { alerts };
  },
);
