// A60 LMS004, LMS005 — campuses and terms for the platform desk: open and close campuses, see who belongs to each, attach people and programmes,
// and set when terms start and how long they run, with a preview of the coming terms before anything is saved.
// Real routes (under /registry-lms38): GET|POST /campuses, POST /campuses/:id/active, POST /campuses/:id/members, POST /campus-members/:id/release,
// POST|GET /campuses/:id/programmes, GET /campuses/:id/roster, GET /term-context, GET /term-context/upcoming, POST /term-context.
import { useMemo, useState } from "react";
import { Loaded, Notice, useAction, useGet } from "../ui51";
import { Chip, Figure, FigureRow, Meter, TwoStep } from "../ui56";
import { Field } from "../ui56";
import { Pick } from "../ui52";
import { Banner, DataTable, Hint, NumberField, asArr, num, rec, str, type Rec } from "../ui57";
import { PersonPicker, useDirectory } from "../ui58";
import { Go, ItemList, Panel, dayOf, idOf, num0, pick, stampOf } from "../ui59";
import { Aside, Block, FormCard, Select, listIn, sortBy } from "../ui60";

const B = "/registry-lms38";
const KINDS = [
  { id: "student", label: "Student" },
  { id: "staff", label: "Staff member" },
  { id: "head", label: "Head of campus" },
];
const kindWord = (k: string) => KINDS.find((x) => x.id === k)?.label ?? k;

/* ---------- one campus ---------- */
function CampusDetail({ campus, onChanged }: { campus: Rec; onChanged: () => void }) {
  const id = idOf(campus);
  const roster = useGet<Rec>(`${B}/campuses/${encodeURIComponent(id)}/roster`);
  const progs = useGet<unknown>(`${B}/campuses/${encodeURIComponent(id)}/programmes`);
  const all = useGet<unknown>("/programmes");
  const dir = useDirectory();
  const act = useAction(() => {
    roster.reload();
    progs.reload();
    onChanged();
  });
  const [person, setPerson] = useState("");
  const [kind, setKind] = useState("student");
  const [programme, setProgramme] = useState("");
  const members = asArr<Rec>(roster.data, "members");
  const nameOf = (uid: string) =>
    dir.people.find((p) => p.id === uid)?.label.split(" · ")[0] || `Person ${uid.slice(0, 6)}`;
  const taught = listIn(progs.data);
  const options = useMemo(() => {
    const have = new Set(taught.map(idOf));
    return asArr<Rec>(all.data, "items", "programmes")
      .filter((p) => !have.has(idOf(p)))
      .map((p) => ({
        id: idOf(p),
        label: `${pick(p, "code") ? `${pick(p, "code")} · ` : ""}${pick(p, "title", "name")}`,
      }));
  }, [all.data, taught]);
  const students = members.filter((m) => str(m.kind) === "student");
  const staff = members.filter((m) => str(m.kind) !== "student");
  const [show, setShow] = useState<"student" | "staff">("student");
  const rows = show === "student" ? students : staff;
  return (
    <div className="space-y-4 border-t border-line pt-4">
      <FigureRow>
        <Figure label="Students" value={num(rec(roster.data).students, students.length)} />
        <Figure label="Staff" value={num(rec(roster.data).staff, staff.length)} />
        <Figure label="Programmes taught" value={taught.length} />
        <Figure label="Time zone" value={pick(campus, "timeZone") || "College default"} />
      </FigureRow>
      <div className="grid gap-4 lg:grid-cols-2">
        <Block
          title="Who belongs here"
          hint="Current members only. A student can belong to one campus at a time; moving them ends the old one."
        >
          <div className="flex gap-2" role="group" aria-label="Show">
            <Chip
              on={show === "student"}
              onClick={() => setShow("student")}
              count={students.length}
            >
              Students
            </Chip>
            <Chip on={show === "staff"} onClick={() => setShow("staff")} count={staff.length}>
              Staff
            </Chip>
          </div>
          <Loaded q={roster}>
            {() => (
              <DataTable
                caption={`Members of ${pick(campus, "name")}`}
                rows={rows}
                rowKey={(r, i) => idOf(r) || String(i)}
                empty={
                  show === "student"
                    ? "No students are attached to this campus."
                    : "No staff are attached to this campus."
                }
                pageSize={10}
                columns={[
                  {
                    key: "who",
                    head: "Person",
                    cell: (r) => nameOf(str(r.userId)),
                    sort: (r) => nameOf(str(r.userId)),
                  },
                  {
                    key: "kind",
                    head: "Role here",
                    cell: (r) => kindWord(str(r.kind)),
                    sort: (r) => str(r.kind),
                  },
                  {
                    key: "since",
                    head: "Since",
                    cell: (r) => dayOf(r.since),
                    sort: (r) => str(r.since),
                  },
                  {
                    key: "act",
                    head: "",
                    cell: (r) => (
                      <TwoStep
                        label="Remove"
                        danger
                        sure="Yes, remove"
                        onYes={() =>
                          act.run(
                            `${B}/campus-members/${encodeURIComponent(idOf(r))}/release`,
                            "POST",
                            undefined,
                            "Removed from the campus.",
                          )
                        }
                      />
                    ),
                  },
                ]}
              />
            )}
          </Loaded>
          {members.length >= 500 && <Hint>Showing the first 500 members.</Hint>}
        </Block>
        <div className="space-y-4">
          <FormCard
            title="Attach a person"
            submit="Attach"
            busy={act.busy}
            disabled={!person}
            msg={act.msg}
            err={act.err}
            onSubmit={async () => {
              if (
                await act.run(
                  `${B}/campuses/${encodeURIComponent(id)}/members`,
                  "POST",
                  { userId: person, kind },
                  "Person attached.",
                )
              )
                setPerson("");
            }}
          >
            <PersonPicker
              labelText="Person"
              value={person}
              onChange={setPerson}
              people={dir.people}
              ok={dir.ok}
              hint="Search by e-mail or number."
            />
            <Select label="Role at this campus" value={kind} onChange={setKind} options={KINDS} />
          </FormCard>
          <Block title="Programmes taught here">
            <Loaded q={progs}>
              {() =>
                taught.length === 0 ? (
                  <p className="text-sm text-ink/60">
                    No programmes have been added to this campus.
                  </p>
                ) : (
                  <ul className="grid gap-1 sm:grid-cols-2">
                    {sortBy(taught, "title").map((p) => (
                      <li key={idOf(p)} className="border border-line bg-white p-2 text-sm">
                        <span className="font-medium">{pick(p, "title", "name")}</span>
                        {pick(p, "code") && (
                          <span className="ml-1 text-ink/50">{pick(p, "code")}</span>
                        )}
                      </li>
                    ))}
                  </ul>
                )
              }
            </Loaded>
            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-[14rem] flex-1">
                <Pick
                  label="Add a programme"
                  value={programme}
                  onChange={setProgramme}
                  options={options}
                  none="Choose a programme…"
                />
              </div>
              <Go
                disabled={!programme}
                busy={act.busy}
                onClick={async () => {
                  if (
                    await act.run(
                      `${B}/campuses/${encodeURIComponent(id)}/programmes`,
                      "POST",
                      { programmeId: programme },
                      "Programme added.",
                    )
                  )
                    setProgramme("");
                }}
              >
                Add
              </Go>
            </div>
          </Block>
        </div>
      </div>
    </div>
  );
}

/* ---------- campuses ---------- */
function CampusPanel() {
  const q = useGet<unknown>(`${B}/campuses`);
  const act = useAction(q.reload);
  const [open, setOpen] = useState("");
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [zone, setZone] = useState("");
  const [showClosed, setShowClosed] = useState(true);
  const rows = listIn(q.data);
  const shown = sortBy(
    rows.filter((r) => showClosed || r.active !== false),
    "name",
  );
  const opened = rows.filter((r) => r.active !== false).length;
  const codeOk = /^[A-Za-z0-9_-]{2,12}$/.test(code.trim());
  return (
    <div className="space-y-4">
      <FigureRow>
        <Figure label="Campuses" value={rows.length} />
        <Figure label="Open" value={opened} tone="ok" />
        <Figure
          label="Closed"
          value={rows.length - opened}
          tone={rows.length - opened ? "warn" : undefined}
        />
        <Figure
          label="Newest"
          value={rows.length ? pick(sortBy(rows, "createdAt").slice(-1)[0], "name") : "—"}
        />
      </FigureRow>
      <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
        <div className="space-y-3">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={showClosed}
              onChange={(e) => setShowClosed(e.target.checked)}
            />{" "}
            Show closed campuses
          </label>
          <Loaded q={q}>
            {() => (
              <ItemList
                rows={shown}
                empty="No campuses have been added yet."
                title={(r) => pick(r, "name") || pick(r, "code")}
                status={(r) => (r.active === false ? "closed" : "open")}
                meta={(r) => [
                  { k: "Code", v: pick(r, "code") || "—" },
                  { k: "Address", v: pick(r, "address") || "—" },
                  { k: "Time zone", v: pick(r, "timeZone") || "College default" },
                  { k: "Added", v: stampOf(r.createdAt) },
                ]}
                actions={(r) => (
                  <>
                    <Go quiet onClick={() => setOpen(open === idOf(r) ? "" : idOf(r))}>
                      {open === idOf(r) ? "Hide details" : "Members and programmes"}
                    </Go>
                    {r.active === false ? (
                      <Go
                        onClick={() =>
                          act.run(
                            `${B}/campuses/${encodeURIComponent(idOf(r))}/active`,
                            "POST",
                            { active: true },
                            "Campus opened.",
                          )
                        }
                        busy={act.busy}
                      >
                        Open campus
                      </Go>
                    ) : (
                      <TwoStep
                        label="Close campus"
                        danger
                        sure="Yes, close it"
                        onYes={() =>
                          act.run(
                            `${B}/campuses/${encodeURIComponent(idOf(r))}/active`,
                            "POST",
                            { active: false },
                            "Campus closed.",
                          )
                        }
                      />
                    )}
                  </>
                )}
                body={(r) =>
                  open === idOf(r) ? <CampusDetail campus={r} onChanged={q.reload} /> : null
                }
              />
            )}
          </Loaded>
          <Notice msg={act.msg} err={act.err} />
        </div>
        <FormCard
          title="Add a campus"
          submit="Add campus"
          busy={act.busy}
          disabled={!codeOk || name.trim().length < 2}
          onSubmit={async () => {
            const body: Record<string, string> = {
              code: code.trim().toUpperCase(),
              name: name.trim(),
            };
            if (address.trim()) body.address = address.trim();
            if (zone.trim()) body.timeZone = zone.trim();
            if (await act.run(`${B}/campuses`, "POST", body, "Campus added.")) {
              setCode("");
              setName("");
              setAddress("");
              setZone("");
            }
          }}
        >
          <Field
            label="Short code"
            value={code}
            onChange={setCode}
            max={12}
            required
            hint="Letters, numbers, dashes. For example NRB."
          />
          <Field label="Name" value={name} onChange={setName} max={80} required />
          <Field label="Address" value={address} onChange={setAddress} max={200} />
          <Field
            label="Time zone"
            value={zone}
            onChange={setZone}
            placeholder="Africa/Nairobi"
            hint="Leave empty to use the college time zone."
          />
        </FormCard>
      </div>
    </div>
  );
}

/* ---------- terms ---------- */
function addDays(d: Date, n: number) {
  return new Date(d.getTime() + n * 86400000);
}
export function previewTerms(anchor: string, weeks: number, count = 6) {
  const start = new Date(`${anchor}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || weeks < 1) return [];
  const perYear = Math.max(1, Math.floor(52 / weeks));
  return Array.from({ length: count }, (_, i) => {
    const s = addDays(start, i * weeks * 7);
    const e = addDays(s, weeks * 7 - 1);
    const yearIdx = Math.floor(i / perYear);
    const y = start.getUTCFullYear() + yearIdx;
    return {
      n: (i % perYear) + 1,
      year: `${y}/${String((y + 1) % 100).padStart(2, "0")}`,
      start: s,
      end: e,
    };
  });
}

function TermPanel() {
  const cur = useGet<Rec>(`${B}/term-context`);
  const next = useGet<unknown>(`${B}/term-context/upcoming?count=6`);
  const act = useAction(() => {
    cur.reload();
    next.reload();
  });
  const [anchor, setAnchor] = useState("");
  const [weeks, setWeeks] = useState("");
  const d = cur.data ?? {};
  const seenAnchor = str(d.anchor).slice(0, 10);
  const startAnchor = anchor || seenAnchor;
  const startWeeks = weeks || str(d.weeksPerTerm, "8");
  const w = num0(startWeeks, 0);
  const prev = useMemo(() => previewTerms(startAnchor, w), [startAnchor, w]);
  const changed = (anchor && anchor !== seenAnchor) || (weeks && weeks !== str(d.weeksPerTerm));
  const weeksOk = Number.isInteger(w) && w >= 4 && w <= 26;
  const weekNow = num(d.weekOfTerm);
  const total = num(d.weeksPerTerm, w || 8);
  return (
    <div className="space-y-4">
      <Loaded q={cur}>
        {() => (
          <>
            <FigureRow>
              <Figure
                label="Term now"
                value={str(d.label) || `Term ${num(d.termNumber)}`}
                hint={str(d.academicYear) ? `Academic year ${str(d.academicYear)}` : undefined}
              />
              <Figure label="Week" value={d.upcoming ? "Not started" : `${weekNow} of ${total}`} />
              <Figure label="Starts" value={dayOf(d.startsOn)} />
              <Figure label="Ends" value={dayOf(d.endsOn)} />
            </FigureRow>
            {!d.upcoming && (
              <div>
                <Meter
                  value={weekNow}
                  max={total}
                  label={`Week ${weekNow} of ${total}`}
                  tone="neutral"
                />
                <p className="mt-1 text-xs text-ink/60">
                  {Math.max(0, total - weekNow)} weeks left in this term.
                </p>
              </div>
            )}
            {Boolean(d.upcoming) && (
              <Banner tone="warn">
                The first term starts on {dayOf(d.startsOn)}. Until then no term is running.
              </Banner>
            )}
          </>
        )}
      </Loaded>
      <div className="grid gap-4 lg:grid-cols-2">
        <FormCard
          title="When terms start and how long they run"
          note="Terms follow each other without gaps from the start date you give. Change this only between years."
          submit="Save term pattern"
          busy={act.busy}
          disabled={!changed || !weeksOk || !startAnchor}
          msg={act.msg}
          err={act.err}
          onSubmit={() =>
            act.run(
              `${B}/term-context`,
              "POST",
              { anchor: new Date(`${startAnchor}T00:00:00Z`).toISOString(), weeks: w },
              "Term pattern saved.",
            )
          }
        >
          <Field
            label="First term starts on"
            type="date"
            value={startAnchor}
            onChange={setAnchor}
            required
          />
          <NumberField
            label="Weeks in a term"
            value={startWeeks}
            onChange={setWeeks}
            min={4}
            max={26}
            suffix="weeks"
            hint="Between 4 and 26."
          />
          {!weeksOk && <Hint>Use a whole number of weeks from 4 to 26.</Hint>}
        </FormCard>
        <Panel
          title="How the terms would fall"
          note={
            changed
              ? "This is a preview of your change. Nothing is saved yet."
              : "These are the terms the college has now."
          }
        >
          {prev.length === 0 ? (
            <p className="text-sm text-ink/60">
              Enter a start date and a number of weeks to see the terms.
            </p>
          ) : (
            <ol className="space-y-1">
              {prev.map((t, i) => (
                <li
                  key={i}
                  className="flex flex-wrap items-center justify-between gap-2 border border-line bg-white p-2 text-sm"
                >
                  <span>
                    <span className="font-medium">
                      {t.year} · Term {t.n}
                    </span>
                  </span>
                  <span className="text-ink/70">
                    {t.start.toLocaleDateString(undefined, {
                      dateStyle: "medium",
                      timeZone: "UTC",
                    })}{" "}
                    to{" "}
                    {t.end.toLocaleDateString(undefined, { dateStyle: "medium", timeZone: "UTC" })}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </Panel>
      </div>
      <Block
        title="Coming terms as the server counts them"
        hint="This list is what reports and calendars use today."
      >
        <Loaded q={next}>
          {() => {
            const rows = listIn(next.data);
            return (
              <DataTable
                caption="Coming terms"
                rows={rows}
                rowKey={(r, i) => `${str(r.startsOn)}-${i}`}
                pageSize={8}
                empty="No coming terms are listed."
                columns={[
                  {
                    key: "label",
                    head: "Term",
                    cell: (r) => pick(r, "label") || `Term ${num(r.termNumber)}`,
                    sort: (r) => str(r.startsOn),
                  },
                  { key: "year", head: "Academic year", cell: (r) => pick(r, "academicYear") },
                  {
                    key: "start",
                    head: "Starts",
                    cell: (r) => dayOf(r.startsOn),
                    sort: (r) => str(r.startsOn),
                  },
                  {
                    key: "end",
                    head: "Ends",
                    cell: (r) => dayOf(r.endsOn),
                    sort: (r) => str(r.endsOn),
                  },
                ]}
              />
            );
          }}
        </Loaded>
      </Block>
    </div>
  );
}

export default function PlatformCampus() {
  const [part, setPart] = useState<"campus" | "terms">("campus");
  return (
    <div className="space-y-4">
      <div className="flex gap-2" role="group" aria-label="Campuses or terms">
        <Chip on={part === "campus"} onClick={() => setPart("campus")}>
          Campuses
        </Chip>
        <Chip on={part === "terms"} onClick={() => setPart("terms")}>
          Terms
        </Chip>
      </div>
      {part === "campus" ? <CampusPanel /> : <TermPanel />}
      <Aside>
        Closing a campus stops new people being attached to it. Existing members keep their record
        until you remove them.
      </Aside>
    </div>
  );
}
