import { useEffect, useState } from "react";
import RelatedTools from "../../components/portal/RelatedTools";
import PortalShell from "../../components/portal/PortalShell";
import { StatCard, PortalSection, Table, Badge } from "../../components/portal/Primitives";
import { apiFetch, useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";
import { ErrorState, LoadingState, EmptyState } from "../../components/portal/StateViews";
import AtRiskPanel from "../../components/portal/AtRiskPanel"; // A25

type Dashboard = {
  trainerName: string;
  licenceExpiry: string | null;
  courses: { courseId: string; title: string; studentCount: number; ungradedSubmissions: number }[];
  totalUngraded: number;
  totalStudents: number;
};

export default function TrainerDashboard() {
  const userName = useCurrentUserName();
  const [data, setData] = useState<Dashboard | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<Dashboard>("/trainer-self/dashboard")
      .then(setData)
      .catch((err) =>
        setError(err instanceof Error ? err.message : "Could not load your dashboard."),
      );
  }, []);

  return (
    <PortalShell
      role="Trainer portal"
      links={links}
      userName={data?.trainerName ?? (userName || "…")}
    >
      {error && <ErrorState message={error} />}
      {!data && !error && <LoadingState label="Loading your dashboard…" />}

      {data && (
        <>
          <h1 className="font-display text-2xl">Your teaching load</h1>

          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label="Courses" value={data.courses.length} />
            <StatCard label="Students" value={data.totalStudents} />
            <StatCard label="Ungraded submissions" value={data.totalUngraded} />
            <StatCard
              label="Licence expiry"
              value={data.licenceExpiry ? new Date(data.licenceExpiry).toLocaleDateString() : "—"}
            />
          </div>

          <div className="mt-8">
            <AtRiskPanel canNotify />
          </div>

          <div className="mt-8">
            <PortalSection title="Your courses">
              {data.courses.length === 0 ? (
                <EmptyState
                  title="No courses assigned yet."
                  hint="Ask your department head or the registry to assign you a course."
                />
              ) : (
                <Table
                  columns={["Course", "Students", "Pending grading"]}
                  rows={data.courses.map((c) => [
                    c.title,
                    c.studentCount,
                    c.ungradedSubmissions > 0 ? (
                      <Badge tone="warn">{c.ungradedSubmissions}</Badge>
                    ) : (
                      <Badge tone="ok">0</Badge>
                    ),
                  ])}
                />
              )}
            </PortalSection>
          </div>
        </>
      )}
      <RelatedTools area="trainer" />
    </PortalShell>
  );
}
