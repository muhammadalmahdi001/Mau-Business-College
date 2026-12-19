// B2 admissions journey desk — find an applicant and open their whole file; links to the other desks.
// Routes called: GET /registry-b2-applicant/staff/search (via ApplicantFinder) and the file routes in ApplicantFilePanel
import { useState } from "react";
import { Link } from "react-router-dom";
import { Hint, PageHeader } from "../ui57";
import ApplicantFilePanel from "./ApplicantFilePanel";
import ApplicantFinder from "./ApplicantFinder";
import type { Applicant } from "./applicantShared";

const BASE = "/registry-b2-applicant";
export const DESKS = [
  { to: "/admin/admissions-info-requests", label: "Information requests" },
  { to: "/admin/admissions-offers", label: "Offers" },
  { to: "/admin/admissions-capacity", label: "Intake capacity" },
  { to: "/admin/admissions-overview", label: "Admissions overview" },
  { to: "/admin/admissions-appeals", label: "Appeals" },
  { to: "/admin/admissions-corrections", label: "Corrections" },
  { to: "/admin/admissions-support", label: "Applicant help desk" },
  { to: "/admin/admissions-retention", label: "Record retention" },
];

export default function AdmissionsJourneyHubScreen() {
  const [picked, setPicked] = useState<Applicant | null>(null);
  return (
    <div className="space-y-4" data-base={BASE}>
      <PageHeader
        title="Admissions journey desk"
        intro="Open any applicant's file: their documents, requests, messages and history in one place."
      />
      <nav aria-label="Admissions desks" className="flex flex-wrap gap-2">
        {DESKS.map((d) => (
          <Link
            key={d.to}
            to={d.to}
            className="min-h-[44px] border border-line bg-white px-3 py-2 text-sm underline"
          >
            {d.label}
          </Link>
        ))}
      </nav>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
        <ApplicantFinder picked={picked?.id ?? ""} onPick={setPicked} />
        <div>
          {picked ? (
            <ApplicantFilePanel key={picked.id} id={picked.id} />
          ) : (
            <Hint>Find an applicant to open their file.</Hint>
          )}
        </div>
      </div>
    </div>
  );
}
