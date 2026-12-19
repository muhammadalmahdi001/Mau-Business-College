// B10 — alumni events and engagement. Routes: GET /registry-b10-engage/events, /engagement; POST /registry-b10-engage/events/:id/rsvp
import { Loaded, Notice, when, useAction, useGet, words } from "../ui51";
import { Empty, PageHeader } from "../ui57";
import { Card } from "../ui56";
import { ActionButton } from "../b3shared";
import { Pill } from "../b9/b9ui";
import { Stats } from "./b10ui";

const BASE = "/registry-b10-engage";
type Ev = {
  id: string;
  title: string;
  description: string;
  startsAt: string;
  location: string;
  past: boolean;
  going: number;
  mine: string | null;
}[];
type Eng = {
  attended: number;
  upcoming: number;
  last12Months: number;
  level: string;
  history: { title: string; date: string }[];
  clubs: string[];
};

export default function EventsEngagementScreen() {
  const ev = useGet<Ev>(`${BASE}/events`);
  const en = useGet<Eng>(`${BASE}/engagement`);
  const act = useAction(() => {
    ev.reload();
    en.reload();
  });
  return (
    <div className="space-y-4">
      <PageHeader
        title="Events and my engagement"
        intro="Tell us which events you are coming to, and see how you have taken part."
      />
      <Loaded q={en}>
        {(e) => (
          <div className="space-y-2">
            <Stats
              items={[
                { label: "Events attended", value: e.attended },
                { label: "Coming up", value: e.upcoming },
                { label: "Last 12 months", value: e.last12Months },
                { label: "Engagement level", value: e.level },
              ]}
            />
            {e.clubs.length > 0 && <p className="text-sm">Clubs: {e.clubs.join(", ")}</p>}
            {e.history.length > 0 && (
              <ul className="text-sm">
                {e.history.map((h, i) => (
                  <li key={i}>
                    {h.title} — {when(h.date)}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </Loaded>
      <Notice msg={act.msg} err={act.err} />
      <Loaded q={ev}>
        {(rows) =>
          rows.filter((r) => !r.past).length === 0 ? (
            <Empty>No upcoming events right now.</Empty>
          ) : (
            <div className="space-y-3">
              {rows
                .filter((r) => !r.past)
                .map((r) => (
                  <Card key={r.id} title={r.title}>
                    <p className="text-sm">
                      {when(r.startsAt)}
                      {r.location ? ` · ${r.location}` : ""} · {r.going} going{" "}
                      {r.mine && (
                        <Pill
                          text={`You: ${words(r.mine)}`}
                          tone={r.mine === "going" ? "ok" : "neutral"}
                        />
                      )}
                    </p>
                    {r.description && <p className="text-sm">{r.description}</p>}
                    <div className="mt-2 flex flex-wrap gap-2">
                      {(["going", "interested", "declined"] as const).map((s) => (
                        <ActionButton
                          key={s}
                          kind={r.mine === s ? "primary" : "plain"}
                          onClick={() =>
                            void act.run(
                              `${BASE}/events/${r.id}/rsvp`,
                              "POST",
                              { status: s },
                              "Saved.",
                            )
                          }
                          busy={act.busy}
                        >{`${s === "declined" ? "Not going" : words(s)}: ${r.title}`}</ActionButton>
                      ))}
                    </div>
                  </Card>
                ))}
            </div>
          )
        }
      </Loaded>
    </div>
  );
}
