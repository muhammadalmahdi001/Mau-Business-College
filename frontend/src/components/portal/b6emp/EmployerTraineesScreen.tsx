// B6 EMP-012 trainees you may see (employer portal). What shows depends on what the trainee and the college allowed you to see.
// Routes called: GET /registry-b6-emp/trainees; POST /trainees/:id/logbook/:week/sign-off
import { Loaded, useGet, day, words } from "../ui51";
import { Banner, Empty, PageHeader, ToneBadge } from "../ui57";
import { ActionButton, tone } from "../b3shared";
import { Item, useDo } from "../b6shared/b6kit";

const BASE = "/registry-b6-emp";
type Tr = {
  id: string;
  name: string;
  status: string;
  startDate: string;
  endDate: string;
  shared: string[];
  programme: string | null;
  contact: { email: string; phone: string | null } | null;
  logbook: { weekNumber: number; summary: string; supervisorSignOff: boolean }[] | null;
  incidents: number | null;
};
type D = { employer: string; orgRole: string; scope: string; items: Tr[] };
const CAT: Record<string, string> = {
  programme: "programme",
  contact: "contact details",
  logbook: "logbook",
  conduct: "conduct record",
};

export default function EmployerTraineesScreen() {
  const q = useGet<D>(`${BASE}/trainees`);
  const act = useDo(q.reload);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Your trainees"
        intro="Only what the trainee and the college have allowed you to see is shown."
      />
      {act.view}
      <Loaded q={q}>
        {(d) => (
          <div className="space-y-3">
            <p className="text-sm text-ink/70">You can see {d.scope}.</p>
            {d.items.length === 0 && (
              <Empty>
                No trainees to show. If you expected someone, ask the owner or manager to assign
                them to you.
              </Empty>
            )}
            {d.items.map((t) => (
              <Item
                key={t.id}
                title={t.name}
                sub={`${day(t.startDate)} to ${day(t.endDate)}${t.programme ? ` · ${t.programme}` : ""}`}
                badges={<ToneBadge text={words(t.status)} tone={tone(t.status)} />}
              >
                <p className="text-xs text-ink/60">
                  Shared with you:{" "}
                  {t.shared.length ? t.shared.map((c) => CAT[c] ?? c).join(", ") : "nothing yet"}.
                </p>
                {t.contact && (
                  <p>
                    Email {t.contact.email}
                    {t.contact.phone ? ` · phone ${t.contact.phone}` : ""}
                  </p>
                )}
                {t.incidents !== null && (
                  <p>
                    {t.incidents === 0
                      ? "No incidents recorded."
                      : `${t.incidents} incident(s) recorded. The attachment office follows these up.`}
                  </p>
                )}
                {t.logbook &&
                  (t.logbook.length === 0 ? (
                    <p className="text-ink/70">No logbook weeks submitted yet.</p>
                  ) : (
                    <ul className="space-y-2">
                      {t.logbook.map((w) => (
                        <li key={w.weekNumber} className="rounded border border-line p-2">
                          <div className="flex items-center justify-between gap-2">
                            <strong>Week {w.weekNumber}</strong>
                            {w.supervisorSignOff ? (
                              <ToneBadge text="Signed off" tone="ok" />
                            ) : (
                              <ActionButton
                                kind="plain"
                                busy={act.busy}
                                onClick={() =>
                                  void act.run(
                                    `${BASE}/trainees/${t.id}/logbook/${w.weekNumber}/sign-off`,
                                    "POST",
                                    {},
                                    `Week ${w.weekNumber} signed off.`,
                                  )
                                }
                              >
                                Sign off
                              </ActionButton>
                            )}
                          </div>
                          <p className="mt-1 whitespace-pre-wrap">{w.summary}</p>
                        </li>
                      ))}
                    </ul>
                  ))}
              </Item>
            ))}
            <Banner tone="neutral" title="Why some details are missing">
              Contact details, logbooks and conduct records appear only when the trainee has agreed
              and the college has authorised it. Ask the attachment office if you need more.
            </Banner>
          </div>
        )}
      </Loaded>
    </div>
  );
}
