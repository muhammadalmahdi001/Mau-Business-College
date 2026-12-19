// B3 APP-003 — what documents my programme asks for, where each one stands, and a check before I upload.
// Routes called: GET /registry-b3-applicant/me/applications/:id/requirements; POST /me/applications/:id/check-upload
import { useState } from "react";
import { Loaded, Notice, useGet, when, words } from "../ui51";
import { Card, Meter } from "../ui56";
import { Banner, Empty, Hint, PageHeader, ToneBadge } from "../ui57";
import { WithApplication } from "../b2applicant/applicantShared";
import { apiFetch } from "../../../lib/api";

const BASE = "/registry-b3-applicant";
type Row = {
  category: string;
  label: string;
  hint: string;
  status: string;
  fileName: string | null;
  uploadedAt: string | null;
  reason: string | null;
  mandatory: boolean;
  acceptedFormats: string[];
  maxSizeMb: number;
};
type Data = {
  refNumber: string;
  programme: string;
  standard: boolean;
  rows: Row[];
  outstanding: string[];
  readyToReview: boolean;
};
const TONE: Record<string, "ok" | "warn" | "danger" | "neutral"> = {
  accepted: "ok",
  received: "neutral",
  missing: "warn",
  needs_replacement: "danger",
};

export default function ApplicantRequirementsScreen() {
  return (
    <div className="space-y-4">
      <PageHeader
        title="Documents I need"
        intro="This is the list for your programme: what to upload, which file types are accepted and how large a file can be. Check a file here before you upload it on the Documents page."
      />
      <WithApplication>{(app) => <List applicationId={app.id} />}</WithApplication>
    </div>
  );
}

function List({ applicationId }: { applicationId: string }) {
  const q = useGet<Data>(`${BASE}/me/applications/${applicationId}/requirements`, [applicationId]);
  return (
    <Loaded q={q} empty={<Empty>No list found.</Empty>}>
      {(d) => {
        const have = d.rows.filter(
          (r) => r.status === "accepted" || r.status === "received",
        ).length;
        return (
          <>
            {d.readyToReview ? (
              <Banner tone="ok" title="You have everything required">
                Your application can be reviewed.
              </Banner>
            ) : (
              <Banner tone="warn" title="Still needed">
                {d.outstanding.join(", ")}
              </Banner>
            )}
            <Meter
              label={`${have} of ${d.rows.length} documents received`}
              value={d.rows.length ? Math.round((have / d.rows.length) * 100) : 0}
            />
            {d.standard && (
              <Hint>
                Your programme has not set a special list, so the standard documents apply.
              </Hint>
            )}
            <ul className="space-y-3">
              {d.rows.map((r) => (
                <li key={r.category}>
                  <DocCard applicationId={applicationId} r={r} />
                </li>
              ))}
            </ul>
          </>
        );
      }}
    </Loaded>
  );
}

function DocCard({ applicationId, r }: { applicationId: string; r: Row }) {
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const check = async (file: File | undefined) => {
    setMsg("");
    setErr("");
    if (!file) return;
    try {
      const out = await apiFetch<{ ok: boolean; problem: string | null }>(
        `${BASE}/me/applications/${applicationId}/check-upload`,
        {
          method: "POST",
          body: JSON.stringify({ category: r.category, fileName: file.name, sizeBytes: file.size }),
        },
      );
      if (out.ok) setMsg("This file is fine. Upload it on the Documents page.");
      else setErr(out.problem ?? "This file cannot be used.");
    } catch (e) {
      setErr((e as Error).message || "Could not check the file.");
    }
  };
  const id = `chk-${r.category}`;
  return (
    <Card title={r.label}>
      <p className="text-sm">
        <ToneBadge text={words(r.status)} tone={TONE[r.status] ?? "neutral"} />{" "}
        {r.mandatory ? "Required" : "Optional"}
        {r.uploadedAt ? ` · uploaded ${when(r.uploadedAt)}` : ""}
        {r.fileName ? ` · ${r.fileName}` : ""}
      </p>
      <p className="mt-1 text-sm">{r.hint}</p>
      <p className="text-xs text-ink/65">
        Accepted: {r.acceptedFormats.map((f) => f.toUpperCase()).join(", ")} · up to {r.maxSizeMb}{" "}
        MB
      </p>
      {r.reason && (
        <Banner tone="danger" title="Please replace this file">
          {r.reason}
        </Banner>
      )}
      <div className="mt-2">
        <label htmlFor={id} className="block text-sm font-medium">
          Check a file before uploading
        </label>
        <input
          id={id}
          type="file"
          className="mt-1 min-h-[44px] text-sm"
          onChange={(e) => void check(e.target.files?.[0])}
        />
        <Notice msg={msg} err={err} />
      </div>
    </Card>
  );
}
