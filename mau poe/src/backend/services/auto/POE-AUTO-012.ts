import { defineService, ensure, needRt, notFound } from "../../core/service";
import { C } from "../../runtime/collections";
import { queueNotification, type StaffDoc } from "../../runtime/domain";
import type { Job } from "../../runtime/types";

export type FailureClass =
  | "infrastructure"
  | "validation"
  | "permission"
  | "not_found"
  | "conflict"
  | "bug";
/** Classifies a failure message. Order matters: the most specific signals first. */
export function classifyFailure(message: string): FailureClass {
  const m = message.toLowerCase();
  if (
    /econn|etimedout|timeout|socket hang|enotfound|eai_again|503|temporar|unavailable|ebusy|emfile/.test(
      m,
    )
  )
    return "infrastructure";
  if (/role not permitted|forbidden|not authori[sz]ed|403/.test(m)) return "permission";
  if (/not found|unknown service|404/.test(m)) return "not_found";
  if (/version conflict|conflict|409|already/.test(m)) return "conflict";
  if (/required|invalid|must |validation|422|malformed/.test(m)) return "validation";
  return "bug";
}

/**
 * Decides what to do with a dead-lettered job. Infrastructure failures are re-driven up to twice (after a cooldown). Validation,
 * permission and missing-data failures are NOT retried (retrying cannot fix them) and are reported to an administrator. When the
 * same job type has died for 3 different inputs inside an hour, it is treated as a defect: an incident is raised and a schedule
 * that feeds it is disabled so a broken job cannot loop all night.
 */
export default defineService<
  { jobId: string; maxRedrives?: number; poisonThreshold?: number },
  {
    jobId: string;
    class: FailureClass;
    decision: "redrive" | "report" | "incident";
    redrives: number;
    disabledSchedules: string[];
  }
>(
  {
    code: "POE-AUTO-012",
    name: "Triage dead-lettered jobs and stop poison loops",
    roles: ["system_admin", "institution_admin"],
  },
  ({ jobId, maxRedrives = 2, poisonThreshold = 3 }, ctx) => {
    const rt = needRt(ctx);
    const job = rt.queue.get(jobId);
    if (!job) throw notFound(`job ${jobId} not found`);
    ensure(job.status === "dead", `job is ${job.status}, not dead`);
    const cls = classifyFailure(job.lastError?.message ?? "");
    const nowMs = ctx.now().getTime();
    const nowIso = ctx.now().toISOString();
    const prior = rt.store.get<{ redrives: number }>("ops.triage", jobId) ?? { redrives: 0 };
    const sameType = rt.store.list<Job>(
      "queue.jobs",
      (j) =>
        j.type === job.type && j.status === "dead" && nowMs - Date.parse(j.updatedAt) <= 3600_000,
    );
    const distinctInputs = new Set(sameType.map((j) => JSON.stringify(j.doc.input))).size;
    const disabled: string[] = [];
    let decision: "redrive" | "report" | "incident" = "report";
    if (distinctInputs >= poisonThreshold) {
      decision = "incident";
      for (const s of rt.store.list<{ id: string; service: string; enabled: boolean }>(
        C.schedules,
        (x) => x.enabled && `service:${x.service}` === job.type,
      )) {
        rt.store.put(C.schedules, s.id, {
          ...s.doc,
          enabled: false,
          disabledReason: `auto-disabled after ${distinctInputs} dead jobs of ${job.type} within an hour`,
        });
        disabled.push(s.id);
      }
      rt.bus.publish("ops.incident", {
        kind: "poison_job",
        jobType: job.type,
        distinctInputs,
        disabledSchedules: disabled,
      });
    } else if (cls === "infrastructure" && prior.redrives < maxRedrives) {
      rt.queue.redrive(jobId);
      decision = "redrive";
      prior.redrives++;
    }
    if (decision !== "redrive")
      for (const { doc: s } of rt.store.list<StaffDoc>(
        C.staff,
        (x) => x.active && x.roles.includes("system_admin"),
      ))
        queueNotification(
          rt.store,
          {
            to: s.id,
            channel: "email",
            template: "ops.job_dead",
            vars: { jobId, type: job.type, class: cls, error: job.lastError?.message ?? "" },
            dedupeKey: `dead:${jobId}:${s.id}`,
            priority: "urgent",
          },
          nowIso,
        );
    rt.store.put("ops.triage", jobId, { ...prior, class: cls, decision, at: nowIso });
    return { jobId, class: cls, decision, redrives: prior.redrives, disabledSchedules: disabled };
  },
);
