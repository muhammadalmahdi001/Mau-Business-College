import { useEffect, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { StatCard, PortalSection, Table, Badge } from "../../components/portal/Primitives";
import { LoadingState } from "../../components/portal/StateViews";
import { apiFetch, useCurrentUserName } from "../../lib/api";
import { employerLinks } from "./employerLinks";

type Posting = {
  id: string;
  status: string;
};

type Placement = {
  id: string;
  student: { fullName: string; studentNumber: string };
  startDate: string;
  endDate: string;
  status: string;
  logbookEntries: { weekNumber: number; supervisorSignOff: boolean }[];
};

const formatDate = (value: string) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleDateString("en-KE", { dateStyle: "medium" });
};

export default function EmployerDashboard() {
  const userName = useCurrentUserName();
  const [postings, setPostings] = useState<Posting[] | null>(null);
  const [placements, setPlacements] = useState<Placement[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([
      apiFetch<Posting[]>("/employers/postings"),
      apiFetch<Placement[]>("/employers/placements"),
    ])
      .then(([postingRows, placementRows]) => {
        if (!active) return;
        setPostings(postingRows);
        setPlacements(placementRows);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Could not load your employer overview.");
      });
    return () => {
      active = false;
    };
  }, []);

  const openPostings = (postings ?? []).filter((p) => p.status.toLowerCase() === "open").length;
  const activePlacements = (placements ?? []).filter((p) => p.status.toLowerCase() === "active");
  const signOffsDue = activePlacements.reduce(
    (sum, p) => sum + p.logbookEntries.filter((e) => !e.supervisorSignOff).length,
    0,
  );

  return (
    <PortalShell role="Employer portal" links={employerLinks} userName={userName}>
      <h1 className="font-display text-2xl">Overview</h1>

      {error && (
        <p role="alert" className="mt-4 rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}

      {!error && (postings === null || placements === null) ? (
        <LoadingState label="Loading your overview…" />
      ) : !error ? (
        <>
          <div className="mt-8 grid gap-4 sm:grid-cols-3">
            <StatCard label="Open postings" value={openPostings} />
            <StatCard label="Students on placement" value={activePlacements.length} />
            <StatCard label="Logbook sign-offs due" value={signOffsDue} />
          </div>

          <div className="mt-8">
            <PortalSection title="Students currently placed with you">
              {activePlacements.length === 0 ? (
                <p className="text-sm text-ink/60">No students are currently on active placement.</p>
              ) : (
                <Table
                  columns={["Student", "Student No.", "Started", "Ends", "Status"]}
                  rows={activePlacements.map((p) => [
                    p.student.fullName,
                    p.student.studentNumber,
                    formatDate(p.startDate),
                    formatDate(p.endDate),
                    <Badge tone="ok">{p.status}</Badge>,
                  ])}
                />
              )}
            </PortalSection>
          </div>
        </>
      ) : null}
    </PortalShell>
  );
}
