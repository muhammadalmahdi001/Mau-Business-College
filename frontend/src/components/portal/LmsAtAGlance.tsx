// A19 (DASH003, ADM001, ADM021, ADM022, ADM023, ADM025, ADM026, ADM039) — the "LMS at a glance" panel on the admin dashboard.
// Shown only to roles the API allows (SUPER_ADMIN, ICT_ADMIN, PRINCIPAL, DEPUTY_PRINCIPAL); everyone else sees nothing.
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { PortalSection, StatCard, Table, Badge } from "./Primitives";
import { LoadingState } from "./StateViews";
import { apiFetch, getRole } from "../../lib/api";

type Job = {
  job: string;
  state: "healthy" | "failing" | "stuck" | "never_run";
  lastStartedAt?: string;
  lastOkAt?: string | null;
  lastError?: string | null;
  failures7d?: number;
  runs7d?: number;
};
type Overview = {
  generatedAt: string;
  counts: {
    courses: number;
    publishedCourses: number;
    activeUsers: number;
    activeUsersLast30Days: number;
    activeEnrolments: number;
    submissionsThisWeek: number;
    awaitingMarking: number;
  } | null;
  health: {
    status: "healthy" | "degraded" | "down";
    reasons: string[];
    databaseMs?: number;
    uptimeSeconds?: number;
    queue?: { integrationWaiting: number; notificationsUnsent: number };
  };
  jobs?: Job[];
  integrationFailures?: {
    total: number;
    deadLetters: number;
    groups: {
      eventType: string;
      direction: string;
      count: number;
      deadLetters: number;
      lastError: string | null;
    }[];
    recent: {
      eventId: string;
      eventType: string;
      status: string;
      attempts: number;
      lastError: string | null;
    }[];
  };
  dataJobs?: {
    imports: {
      id: string;
      type: string;
      fileName: string;
      by: string;
      status: string;
      totalRows: number;
      successRows: number;
      errorRows: number;
      at: string;
    }[];
    exports: { id: string; name: string; by: string; at: string; rows: number }[];
  };
  usage?: {
    activeByRole: { role: string; total: number; active: number }[];
    submissionsPerDay: { day: string; count: number }[];
    note: string;
  };
};
const OVERVIEW_ROLES = ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL"];
const tone = (s: string): "ok" | "warn" | "danger" | "neutral" =>
  s === "healthy"
    ? "ok"
    : s === "down" || s === "failing" || s === "stuck"
      ? "danger"
      : s === "degraded"
        ? "warn"
        : "neutral";

export default function LmsAtAGlance() {
  const role = getRole();
  const allowed = !!role && OVERVIEW_ROLES.includes(role);
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const load = useCallback(() => {
    apiFetch<Overview>("/admin-overview")
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Could not load the LMS overview."));
  }, []);
  useEffect(() => {
    if (allowed) load();
  }, [allowed, load]);
  if (!allowed) return null;

  async function requeue(eventId: string) {
    setNote(null);
    try {
      await apiFetch(`/integration/v1/outbox/${encodeURIComponent(eventId)}/requeue`, {
        method: "POST",
      });
      setNote("Event queued to be sent again.");
      load();
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Could not requeue that event.");
    }
  }

  const max = Math.max(1, ...(data?.usage?.submissionsPerDay.map((d) => d.count) ?? [1]));
  return (
    <div className="mt-8 space-y-6" data-testid="lms-at-a-glance">
      <PortalSection
        title="LMS at a glance"
        action={data && <Badge tone={tone(data.health.status)}>{data.health.status}</Badge>}
      >
        {!data && !error && <LoadingState />}
        {error && <p className="text-sm text-navy-dark">{error}</p>}
        {data && (
          <>
            {data.health.reasons.length > 0 && (
              <ul className="mb-4 list-disc pl-5 text-sm text-ink/70">
                {data.health.reasons.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            )}
            {data.counts && (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <StatCard
                  label="Courses"
                  value={data.counts.courses}
                  hint={`${data.counts.publishedCourses} published`}
                />
                <StatCard
                  label="Active users"
                  value={data.counts.activeUsers}
                  hint={`${data.counts.activeUsersLast30Days} signed in, last 30 days`}
                />
                <StatCard label="Active enrolments" value={data.counts.activeEnrolments} />
                <StatCard
                  label="Submissions this week"
                  value={data.counts.submissionsThisWeek}
                  hint={`${data.counts.awaitingMarking} awaiting marking`}
                />
              </div>
            )}
            {data.health.databaseMs !== undefined && (
              <p className="mt-4 text-xs text-ink/50">
                Database answered in {data.health.databaseMs} ms · up{" "}
                {Math.round((data.health.uptimeSeconds ?? 0) / 3600)} h ·{" "}
                {data.health.queue?.integrationWaiting ?? 0} integration events waiting ·{" "}
                {data.health.queue?.notificationsUnsent ?? 0} notifications unsent.{" "}
                <Link className="underline" to="/admin/operations">
                  More in Operations
                </Link>
              </p>
            )}
          </>
        )}
      </PortalSection>

      {data?.jobs && (
        <PortalSection title="Background jobs">
          <Table
            columns={["Job", "State", "Last run", "Failures (7 d)", "Last error"]}
            rows={data.jobs.map((j) => [
              j.job,
              <Badge tone={tone(j.state)}>{j.state.replace("_", " ")}</Badge>,
              j.lastStartedAt ? new Date(j.lastStartedAt).toLocaleString() : "Never",
              String(j.failures7d ?? 0),
              j.lastError ?? "",
            ])}
          />
        </PortalSection>
      )}

      {data?.integrationFailures && (
        <PortalSection title="Integration failures">
          {note && <p className="mb-3 text-sm text-ink/70">{note}</p>}
          {data.integrationFailures.total === 0 ? (
            <p className="text-sm text-ink/50">No failed integration events.</p>
          ) : (
            <Table
              columns={["Event", "Status", "Attempts", "Last error", ""]}
              rows={data.integrationFailures.recent.map((e) => [
                e.eventType,
                <Badge tone={e.status === "DEAD_LETTER" ? "danger" : "warn"}>
                  {e.status.replace("_", " ")}
                </Badge>,
                String(e.attempts),
                e.lastError ?? "",
                e.status === "DEAD_LETTER" ? (
                  <button type="button" className="underline" onClick={() => requeue(e.eventId)}>
                    Retry
                  </button>
                ) : (
                  ""
                ),
              ])}
            />
          )}
        </PortalSection>
      )}

      {data?.dataJobs && (
        <PortalSection
          title="Import and export jobs"
          action={
            <span className="flex gap-3 text-sm">
              <Link className="underline" to="/admin/data-import">
                Imports
              </Link>
              <Link className="underline" to="/admin/data-export">
                Exports
              </Link>
            </span>
          }
        >
          <Table
            columns={["Kind", "What", "By", "When", "Rows"]}
            rows={[
              ...data.dataJobs.imports.map((i) => [
                "Import",
                `${i.type} · ${i.fileName} (${i.status})`,
                i.by,
                new Date(i.at).toLocaleString(),
                `${i.successRows}/${i.totalRows}${i.errorRows ? ` · ${i.errorRows} errors` : ""}`,
              ]),
              ...data.dataJobs.exports.map((x) => [
                "Export",
                x.name,
                x.by,
                new Date(x.at).toLocaleString(),
                String(x.rows),
              ]),
            ]}
          />
        </PortalSection>
      )}

      {data?.usage && (
        <PortalSection title="Usage">
          <div className="grid gap-6 lg:grid-cols-2">
            <div>
              <p className="mb-2 text-sm text-ink/60">Submissions per day, last 14 days</p>
              <div
                className="flex h-24 items-end gap-1"
                role="img"
                aria-label="Submissions per day"
              >
                {data.usage.submissionsPerDay.map((d) => (
                  <div
                    key={d.day}
                    title={`${d.day}: ${d.count}`}
                    className="flex-1 bg-navy/70"
                    style={{ height: `${Math.max(4, (d.count / max) * 100)}%` }}
                  />
                ))}
              </div>
            </div>
            <Table
              columns={["Role", "Accounts", "Active 30 d"]}
              rows={data.usage.activeByRole
                .slice(0, 8)
                .map((r) => [r.role, String(r.total), String(r.active)])}
            />
          </div>
        </PortalSection>
      )}
    </div>
  );
}
