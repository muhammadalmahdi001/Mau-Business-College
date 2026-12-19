// B3 ADS-005 — the applicant reads the entry-requirement result once staff have released it.
// Routes called: GET /registry-b3-applicant/me/eligibility
import { Loaded, useGet, when } from "../ui51";
import { Card } from "../ui56";
import { Banner, Empty, Hint, PageHeader } from "../ui57";

const BASE = "/registry-b3-applicant";
type Row = {
  applicationId: string;
  refNumber: string;
  programme: string;
  released: boolean;
  outcome: string | null;
  wording: string | null;
  at: string | null;
};

export default function ApplicantEligibilityScreen() {
  const q = useGet<Row[]>(`${BASE}/me/eligibility`);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Do I meet the entry requirements?"
        intro="Staff check your grades and details against the programme's entry rules. You will see the result here when they release it."
      />
      <Loaded q={q} empty={<Empty>You have no application yet.</Empty>}>
        {(rows) =>
          rows.length === 0 ? (
            <Empty>You have no application yet.</Empty>
          ) : (
            <ul className="space-y-3">
              {rows.map((r) => (
                <li key={r.applicationId}>
                  <Card title={`${r.programme} · ${r.refNumber}`}>
                    {r.released ? (
                      <Banner
                        tone={
                          r.outcome === "pass" ? "ok" : r.outcome === "fail" ? "danger" : "warn"
                        }
                        title="Result"
                      >
                        {r.wording}
                      </Banner>
                    ) : (
                      <Hint>Not released yet. We will tell you when it is ready.</Hint>
                    )}
                    {r.at && <p className="mt-1 text-xs text-ink/60">Released {when(r.at)}</p>}
                  </Card>
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </div>
  );
}
