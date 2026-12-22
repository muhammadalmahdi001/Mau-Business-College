import { Loaded, useGet, when } from "./ui51";

type LiveClassConfig = {
  enabled: boolean;
  role: string | null;
  status: string;
  message: string | null;
  launchUrl: string | null;
  directUrl: string | null;
};

type GradeRow = {
  cohortLabel: string;
  studentExternalId: string;
  studentName: string;
  quizPct: number | null;
  attendancePct: number | null;
  counted: number;
  receivedAt: string;
};

type AttendanceRow = {
  cohortLabel: string;
  studentExternalId: string;
  studentName: string;
  classTitle: string;
  status: string;
  attendedMin: number;
  receivedAt: string;
};

type LiveClassResults = { grades: GradeRow[]; attendance: AttendanceRow[] };

const pct = (value: number | null) => (value === null ? "Not graded" : `${value.toFixed(1)}%`);

export default function LiveClassPortalIntegration() {
  const config = useGet<LiveClassConfig>("/sync/live/config");
  const results = useGet<LiveClassResults>("/sync/live/results");

  return (
    <section className="rounded-xl border border-line bg-white p-4 shadow-sm" aria-labelledby="live-class-portal-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="live-class-portal-title" className="font-display text-xl">
          Live Class
        </h2>
        <span className="rounded-full bg-slate-100 px-3 py-1 text-sm font-medium text-ink">
          Portal connection
        </span>
      </div>
      <div className="mt-3">
        <Loaded q={config}>
          {(value) =>
            value.enabled && value.launchUrl ? (
              <a
                href={value.launchUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 items-center rounded-lg bg-navy px-4 py-2 font-medium text-white hover:bg-navy/90 focus:outline-none focus:ring-2 focus:ring-navy focus:ring-offset-2"
              >
                Open Live Class with portal sign-in
              </a>
            ) : (
              <div role="status" className="space-y-2">
                <p className="text-sm text-ink/80">
                  {value.message ?? "Single sign-on is not available for this account."}
                </p>
                {value.directUrl && (
                  <a
                    href={value.directUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-11 items-center rounded-lg border border-line px-4 py-2 font-medium text-navy hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-navy focus:ring-offset-2"
                  >
                    Open Live Class login
                  </a>
                )}
              </div>
            )
          }
        </Loaded>
      </div>
      <div className="mt-5 border-t border-line pt-4">
          <h3 className="font-semibold">Results and attendance received</h3>
          <p className="mt-1 text-sm text-ink/65">
            Advisory Live Class results. Official grades and attendance are unchanged.
          </p>
          <Loaded
            q={results}
            empty={<p className="mt-3 text-sm text-ink/65">No results have been received yet.</p>}
          >
            {(data) =>
              !data.grades.length && !data.attendance.length ? (
                <p className="mt-3 text-sm text-ink/65">No results have been received yet.</p>
              ) : (
                <div className="mt-3 space-y-5">
                  {!!data.grades.length && (
                    <div>
                      <h4 className="mb-2 font-medium">Quiz and attendance summaries</h4>
                      <div
                        className="overflow-x-auto rounded-lg border border-line"
                        role="region"
                        aria-label="Live Class grade summaries"
                        tabIndex={0}
                      >
                        <table className="w-full min-w-[44rem] text-left text-sm">
                          <thead className="bg-slate-50">
                            <tr>
                              <th scope="col" className="p-3">Student</th>
                              <th scope="col" className="p-3">Course group</th>
                              <th scope="col" className="p-3">Quiz average</th>
                              <th scope="col" className="p-3">Attendance</th>
                              <th scope="col" className="p-3">Quizzes</th>
                              <th scope="col" className="p-3">Received</th>
                            </tr>
                          </thead>
                          <tbody>
                            {data.grades.map((row) => (
                              <tr key={`${row.cohortLabel}-${row.studentExternalId}`} className="border-t border-line">
                                <td className="p-3">{row.studentName}</td>
                                <td className="p-3">{row.cohortLabel}</td>
                                <td className="p-3">{pct(row.quizPct)}</td>
                                <td className="p-3">{pct(row.attendancePct)}</td>
                                <td className="p-3">{row.counted}</td>
                                <td className="p-3">{when(row.receivedAt)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                  {!!data.attendance.length && (
                    <div>
                      <h4 className="mb-2 font-medium">Final attendance records</h4>
                      <div
                        className="overflow-x-auto rounded-lg border border-line"
                        role="region"
                        aria-label="Live Class attendance records"
                        tabIndex={0}
                      >
                        <table className="w-full min-w-[38rem] text-left text-sm">
                          <thead className="bg-slate-50">
                            <tr>
                              <th scope="col" className="p-3">Student</th>
                              <th scope="col" className="p-3">Course group</th>
                              <th scope="col" className="p-3">Class</th>
                              <th scope="col" className="p-3">Status</th>
                              <th scope="col" className="p-3">Minutes attended</th>
                              <th scope="col" className="p-3">Received</th>
                            </tr>
                          </thead>
                          <tbody>
                            {data.attendance.map((row) => (
                              <tr key={`${row.cohortLabel}-${row.studentExternalId}-${row.receivedAt}`} className="border-t border-line">
                                <td className="p-3">{row.studentName}</td>
                                <td className="p-3">{row.cohortLabel}</td>
                                <td className="p-3">{row.classTitle}</td>
                                <td className="p-3 capitalize">{row.status.replace(/_/g, " ")}</td>
                                <td className="p-3">{row.attendedMin}</td>
                                <td className="p-3">{when(row.receivedAt)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>
              )
            }
          </Loaded>
        </div>
    </section>
  );
}
