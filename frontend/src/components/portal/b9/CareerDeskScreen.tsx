// B9 CAR-004/009/011 — career office: events and attendance, placement outcomes with verification, statistics.
// Routes called: GET/POST /registry-b9-desk/career/events, /career/events/:id/roster, POST /career/events/:id/attendance, /career/events/:id/cancel,
//   GET /career/outcomes, POST /career/outcomes/:id/verify, GET /career/statistics
import { useState } from "react";
import { Loaded, Notice, TabPanel, Tabs, useAction, useGet, when, words } from "../ui51";
import { Card, Figure, FigureRow } from "../ui56";
import { Empty, PageHeader } from "../ui57";
import { ActionButton, NumberBox, SelectField, toNumberOrNull } from "../b3shared";
import { Pill, TextBox, statusTone, toLocalIso } from "./b9ui";

const BASE = "/registry-b9-desk";
type Ev = {
  id: string;
  title: string;
  kind: string;
  venue: string;
  startsAt: string;
  capacity: number | null;
  status: string;
  going: number;
  attended: number;
};
type Ro = { userId: string; name: string; role: string; attended: boolean }[];
type Out = {
  id: string;
  person: string;
  outcome: string;
  employer: string | null;
  jobTitle: string | null;
  verified: boolean;
  verifiedBy: string;
  canVerify: boolean;
};
type Stats = {
  minimumGroup: number;
  people: number | null;
  cells: { outcome: string; count: number | null; share: number | null; suppressed: boolean }[];
  suppressedGroups: number;
  unverifiedWaiting: number;
  note: string;
};
const KINDS = [
  { id: "fair", label: "Career fair" },
  { id: "workshop", label: "Workshop" },
  { id: "employer_visit", label: "Employer visit" },
  { id: "talk", label: "Talk" },
];

function Roster({ ev, reload }: { ev: Ev; reload: () => void }) {
  const r = useGet<Ro>(`${BASE}/career/events/${ev.id}/roster`);
  const [ticked, setTicked] = useState<Record<string, boolean> | null>(null);
  const act = useAction(() => {
    reload();
    r.reload();
  });
  return (
    <Loaded q={r} empty={<Empty>Nobody booked.</Empty>}>
      {(rows) => {
        const cur = ticked ?? Object.fromEntries(rows.map((x) => [x.userId, x.attended]));
        return rows.length === 0 ? (
          <Empty>Nobody has booked yet.</Empty>
        ) : (
          <div className="space-y-2">
            <ul>
              {rows.map((x) => (
                <li key={x.userId}>
                  <label className="flex min-h-[44px] items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={!!cur[x.userId]}
                      onChange={(e) => setTicked({ ...cur, [x.userId]: e.target.checked })}
                    />{" "}
                    {x.name}{" "}
                    <span className="text-xs text-ink/60">({words(x.role.toLowerCase())})</span>
                  </label>
                </li>
              ))}
            </ul>
            <ActionButton
              onClick={() =>
                void act.run(
                  `${BASE}/career/events/${ev.id}/attendance`,
                  "POST",
                  { attendedIds: Object.keys(cur).filter((k) => cur[k]) },
                  "Attendance saved.",
                )
              }
              busy={act.busy}
            >
              Save attendance
            </ActionButton>
            <Notice msg={act.msg} err={act.err} />
          </div>
        );
      }}
    </Loaded>
  );
}

function Events() {
  const q = useGet<Ev[]>(`${BASE}/career/events`);
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState("workshop");
  const [venue, setVenue] = useState("");
  const [at, setAt] = useState("");
  const [cap, setCap] = useState("");
  const [open, setOpen] = useState("");
  const act = useAction(() => {
    setTitle("");
    setVenue("");
    setAt("");
    setCap("");
    q.reload();
  });
  const bad =
    title.trim().length < 3
      ? "Add a title."
      : venue.trim().length < 2
        ? "Add a venue."
        : !at
          ? "Choose when it starts."
          : "";
  return (
    <div className="space-y-3">
      <Card title="Schedule an event">
        <div className="grid gap-3 sm:grid-cols-2">
          <TextBox label="Title" value={title} onChange={setTitle} />
          <SelectField label="Kind" value={kind} onChange={setKind} options={KINDS} />
          <TextBox label="Venue" value={venue} onChange={setVenue} />
          <TextBox label="Starts" type="datetime-local" value={at} onChange={setAt} />
          <NumberBox label="Places (optional)" value={cap} onChange={setCap} min={1} />
        </div>
        <div className="mt-3">
          <ActionButton
            onClick={() =>
              void act.run(
                `${BASE}/career/events`,
                "POST",
                { title, kind, venue, startsAt: toLocalIso(at), capacity: toNumberOrNull(cap) },
                "Event scheduled.",
              )
            }
            disabled={!!bad}
            why={bad}
            busy={act.busy}
          >
            Schedule
          </ActionButton>
        </div>
        <Notice msg={act.msg} err={act.err} />
      </Card>
      <Loaded q={q} empty={<Empty>No events.</Empty>}>
        {(rows) =>
          rows.length === 0 ? (
            <Empty>No events.</Empty>
          ) : (
            <ul className="space-y-2">
              {rows.map((e) => (
                <li key={e.id} className="border border-line bg-white p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-medium">{e.title}</p>
                      <p className="text-xs text-ink/65">
                        {words(e.kind)} · {e.venue} · {when(e.startsAt)} · {e.going} booked ·{" "}
                        {e.attended} attended
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Pill text={words(e.status)} tone={statusTone(e.status)} />
                      <button
                        type="button"
                        className="min-h-[44px] px-2 text-sm text-navy underline"
                        aria-expanded={open === e.id}
                        onClick={() => setOpen(open === e.id ? "" : e.id)}
                      >
                        Attendance
                      </button>
                    </div>
                  </div>
                  {open === e.id && (
                    <div className="mt-2 border-t border-line pt-2">
                      <Roster ev={e} reload={q.reload} />
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </div>
  );
}

function Outcomes() {
  const [v, setV] = useState("no");
  const q = useGet<Out[]>(`${BASE}/career/outcomes?verified=${v}`, [v]);
  const act = useAction(q.reload);
  return (
    <div className="space-y-3">
      <SelectField
        label="Show"
        value={v}
        onChange={setV}
        options={[
          { id: "no", label: "Waiting to be verified" },
          { id: "yes", label: "Verified" },
          { id: "all", label: "All" },
        ]}
      />
      <Loaded q={q} empty={<Empty>Nothing here.</Empty>}>
        {(rows) =>
          rows.length === 0 ? (
            <Empty>Nothing here.</Empty>
          ) : (
            <ul className="space-y-2">
              {rows.map((o) => (
                <li
                  key={o.id}
                  className="flex flex-wrap items-center justify-between gap-2 border border-line bg-white p-3"
                >
                  <div>
                    <p className="font-medium">
                      {o.person}: {words(o.outcome)}
                    </p>
                    <p className="text-xs text-ink/65">
                      {[o.employer, o.jobTitle].filter(Boolean).join(" · ")}
                      {o.verified ? ` · verified by ${o.verifiedBy}` : ""}
                    </p>
                  </div>
                  {o.verified ? (
                    <Pill text="Verified" tone="ok" />
                  ) : (
                    <ActionButton
                      onClick={() =>
                        void act.run(
                          `${BASE}/career/outcomes/${o.id}/verify`,
                          "POST",
                          {},
                          "Verified.",
                        )
                      }
                      disabled={!o.canVerify}
                      why="Someone other than the person who entered it must verify."
                      busy={act.busy}
                    >
                      Verify
                    </ActionButton>
                  )}
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
      <Notice msg={act.msg} err={act.err} />
    </div>
  );
}

function Statistics() {
  const q = useGet<Stats>(`${BASE}/career/statistics`);
  return (
    <Loaded q={q}>
      {(s) => (
        <div className="space-y-3">
          <FigureRow>
            <Figure label="People counted" value={s.people ?? "Hidden"} />
            <Figure label="Groups hidden (too small)" value={s.suppressedGroups} />
            <Figure label="Waiting for verification" value={s.unverifiedWaiting} />
          </FigureRow>
          <table className="w-full text-sm">
            <caption className="sr-only">Verified outcomes</caption>
            <thead>
              <tr className="text-left">
                <th>Outcome</th>
                <th>People</th>
                <th>Share</th>
              </tr>
            </thead>
            <tbody>
              {s.cells.map((c) => (
                <tr key={c.outcome} className="border-t border-line">
                  <td className="py-2">{words(c.outcome)}</td>
                  <td>{c.count ?? (c.suppressed ? `Fewer than ${s.minimumGroup}` : "0")}</td>
                  <td>{c.share !== null ? `${c.share}%` : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-xs text-ink/60">{s.note}</p>
        </div>
      )}
    </Loaded>
  );
}

export default function CareerDeskScreen() {
  const [tab, setTab] = useState("events");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Career desk"
        intro="Events and who attended, what graduates went on to do, and statistics that never expose small groups."
      />
      <Tabs
        label="Career desk"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "events", label: "Events" },
          { id: "outcomes", label: "Outcomes" },
          { id: "stats", label: "Statistics" },
        ]}
      />
      <TabPanel id={tab}>
        {tab === "events" ? <Events /> : tab === "outcomes" ? <Outcomes /> : <Statistics />}
      </TabPanel>
    </div>
  );
}
