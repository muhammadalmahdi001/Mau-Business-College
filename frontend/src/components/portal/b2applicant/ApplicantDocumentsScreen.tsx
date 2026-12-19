// B2 APP-004 — which documents are still needed, which were accepted and which must be replaced.
// Routes called: GET /registry-b2-applicant/me/applications/:id/documents
import { Link } from "react-router-dom";
import { Loaded, useGet, when } from "../ui51";
import { Figure, FigureRow } from "../ui56";
import { Banner, PageHeader, ToneBadge } from "../ui57";
import { WithApplication } from "./applicantShared";

const BASE = "/registry-b2-applicant";
type Row = {
  category: string;
  label: string;
  hint: string;
  status: "missing" | "received" | "accepted" | "needs_replacement";
  fileName: string | null;
  uploadedAt: string | null;
  reason: string | null;
};
type Data = {
  refNumber: string;
  rows: Row[];
  counts: { missing: number; received: number; accepted: number; needsReplacement: number };
  complete: boolean;
};

const WORDS = {
  missing: "Missing",
  received: "Received, waiting for a check",
  accepted: "Accepted",
  needs_replacement: "Please replace",
} as const;
const TONE = {
  missing: "warn",
  received: "neutral",
  accepted: "ok",
  needs_replacement: "danger",
} as const;

export default function ApplicantDocumentsScreen() {
  return (
    <div className="space-y-4">
      <PageHeader
        title="My documents"
        intro="Everything admissions needs from you, and what they think of each one."
      />
      <WithApplication>{(app) => <Docs id={app.id} />}</WithApplication>
    </div>
  );
}

function Docs({ id }: { id: string }) {
  const q = useGet<Data>(`${BASE}/me/applications/${id}/documents`, [id]);
  return (
    <Loaded q={q}>
      {(d) => (
        <div className="space-y-3">
          <FigureRow>
            <Figure label="Accepted" value={d.counts.accepted} tone="ok" />
            <Figure label="Waiting for a check" value={d.counts.received} />
            <Figure
              label="Missing"
              value={d.counts.missing}
              tone={d.counts.missing ? "warn" : "ok"}
            />
            <Figure
              label="To replace"
              value={d.counts.needsReplacement}
              tone={d.counts.needsReplacement ? "danger" : "ok"}
            />
          </FigureRow>
          {d.complete ? (
            <Banner tone="ok" title="Your documents are complete">
              Admissions will check any that are still waiting.
            </Banner>
          ) : (
            <Banner tone="warn" title="Some documents still need your attention">
              Upload them from the Admissions page, then come back to see them checked.
            </Banner>
          )}
          <ul className="space-y-2">
            {d.rows.map((r) => (
              <li key={r.category} className="border border-line bg-white p-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-medium">{r.label}</p>
                  <ToneBadge text={WORDS[r.status]} tone={TONE[r.status]} />
                </div>
                <p className="text-xs text-ink/65">{r.hint}</p>
                {r.fileName && (
                  <p className="mt-1 text-xs">
                    File: {r.fileName}
                    {r.uploadedAt ? ` · uploaded ${when(r.uploadedAt)}` : ""}
                  </p>
                )}
                {r.reason && <p className="mt-1 text-red-700">Why: {r.reason}</p>}
              </li>
            ))}
          </ul>
          <p className="text-sm">
            <Link className="underline" to="/admissions">
              Go to Admissions to upload a document
            </Link>
          </p>
        </div>
      )}
    </Loaded>
  );
}
