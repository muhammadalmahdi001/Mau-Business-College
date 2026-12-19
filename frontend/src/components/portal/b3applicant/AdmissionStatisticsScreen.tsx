// B3 ADS-014 — admission statistics by programme and month, with CSV download.
// Routes called: GET /registry-b3-applicant/staff/statistics, /staff/statistics/csv, /staff/checklists
import { useState } from "react";
import { Loaded, Notice, useGet } from "../ui51";
import { Card, Figure, FigureRow, Meter } from "../ui56";
import { DataTable, Empty, PageHeader } from "../ui57";
import { ActionButton, DateBox, SelectField } from "../b3shared";
import { apiFetch } from "../../../lib/api";

const BASE = "/registry-b3-applicant";
type Line = {
  programmeId: string;
  name: string;
  applications: number;
  underReview: number;
  admitted: number;
  waitlisted: number;
  rejected: number;
  registered: number;
  admitPct: number;
  registerPct: number;
  medianDaysToDecision: number | null;
};
type Stats = {
  totals: {
    applications: number;
    inReview: number;
    decided: number;
    admitted: number;
    registered: number;
    admitPct: number;
  };
  programmes: Line[];
  months: { month: string; applications: number; admitted: number }[];
  offers: {
    issued: number;
    accepted: number;
    declined: number;
    expired: number;
    withdrawn: number;
    pending: number;
    acceptancePct: number;
    medianDaysToReply: number | null;
  };
};

export default function AdmissionStatisticsScreen() {
  const programmes = useGet<{ id: string; name: string }[]>(`${BASE}/staff/checklists`);
  const [programmeId, setProgrammeId] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const qs = new URLSearchParams({
    ...(programmeId ? { programmeId } : {}),
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
  }).toString();
  const q = useGet<Stats>(`${BASE}/staff/statistics${qs ? `?${qs}` : ""}`, [qs]);
  const [err, setErr] = useState("");
  const bad = from && to && from > to ? "The start date is after the end date." : "";
  const download = async () => {
    setErr("");
    try {
      const out = await apiFetch<{ filename: string; csv: string }>(
        `${BASE}/staff/statistics/csv${qs ? `?${qs}` : ""}`,
      );
      const url = URL.createObjectURL(new Blob([out.csv], { type: "text/csv" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = out.filename;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setErr((e as Error).message || "Could not prepare the download.");
    }
  };
  const max = Math.max(1, ...(q.data?.months.map((m) => m.applications) ?? [1]));
  return (
    <div className="space-y-4">
      <PageHeader
        title="Admission statistics"
        intro="Applications, decisions and offers, by programme and by month. Narrow by programme or dates, and download the programme table."
      />
      <Card title="Filters">
        <div className="grid gap-3 sm:grid-cols-3">
          <Loaded q={programmes}>
            {(p) => (
              <SelectField
                label="Programme"
                value={programmeId}
                onChange={setProgrammeId}
                blank="All programmes"
                options={p.map((x) => ({ id: x.id, label: x.name }))}
              />
            )}
          </Loaded>
          <DateBox label="Applied from" value={from} onChange={setFrom} />
          <DateBox label="Applied to" value={to} onChange={setTo} />
        </div>
        {bad && (
          <p role="alert" className="mt-2 text-sm text-red-700">
            {bad}
          </p>
        )}
      </Card>
      <Loaded q={q} empty={<Empty>No applications match.</Empty>}>
        {(s) => (
          <>
            <FigureRow>
              <Figure label="Applications" value={s.totals.applications} />
              <Figure label="Still in review" value={s.totals.inReview} />
              <Figure label="Admitted" value={s.totals.admitted} tone="ok" />
              <Figure label="Admit rate of decided" value={`${s.totals.admitPct}%`} />
            </FigureRow>
            <Card title="Offers">
              <FigureRow>
                <Figure label="Issued" value={s.offers.issued} />
                <Figure label="Accepted" value={s.offers.accepted} tone="ok" />
                <Figure label="Declined or expired" value={s.offers.declined + s.offers.expired} />
                <Figure
                  label="Acceptance rate"
                  value={`${s.offers.acceptancePct}%`}
                  hint={
                    s.offers.medianDaysToReply === null
                      ? undefined
                      : `Median ${s.offers.medianDaysToReply} days to reply`
                  }
                />
              </FigureRow>
            </Card>
            <Card title="By month (last 12)">
              {s.months.length === 0 ? (
                <Empty>No applications in this period.</Empty>
              ) : (
                <ul className="space-y-1">
                  {s.months.map((m) => (
                    <li key={m.month}>
                      <Meter
                        label={`${m.month}: ${m.applications} applied, ${m.admitted} admitted`}
                        value={Math.round((m.applications / max) * 100)}
                      />
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            <Card
              title="By programme"
              action={
                <ActionButton kind="plain" onClick={() => void download()}>
                  Download CSV
                </ActionButton>
              }
            >
              <DataTable
                caption="Programme statistics"
                rows={s.programmes}
                rowKey={(r) => r.programmeId}
                columns={[
                  { key: "n", head: "Programme", cell: (r) => r.name, sort: (r) => r.name },
                  {
                    key: "a",
                    head: "Applied",
                    cell: (r) => r.applications,
                    align: "right",
                    sort: (r) => r.applications,
                  },
                  {
                    key: "u",
                    head: "In review",
                    cell: (r) => r.underReview,
                    align: "right",
                    sort: (r) => r.underReview,
                  },
                  {
                    key: "ad",
                    head: "Admitted",
                    cell: (r) => `${r.admitted} (${r.admitPct}%)`,
                    align: "right",
                    sort: (r) => r.admitted,
                  },
                  {
                    key: "w",
                    head: "Waitlisted",
                    cell: (r) => r.waitlisted,
                    align: "right",
                    sort: (r) => r.waitlisted,
                  },
                  {
                    key: "r",
                    head: "Rejected",
                    cell: (r) => r.rejected,
                    align: "right",
                    sort: (r) => r.rejected,
                  },
                  {
                    key: "g",
                    head: "Registered",
                    cell: (r) => `${r.registered} (${r.registerPct}%)`,
                    align: "right",
                    sort: (r) => r.registered,
                  },
                  {
                    key: "d",
                    head: "Median days to decision",
                    cell: (r) => r.medianDaysToDecision ?? "—",
                    align: "right",
                    sort: (r) => r.medianDaysToDecision ?? -1,
                  },
                ]}
              />
              <Notice err={err} />
            </Card>
          </>
        )}
      </Loaded>
    </div>
  );
}
