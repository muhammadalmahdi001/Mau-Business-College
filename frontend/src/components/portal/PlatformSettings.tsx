// A60 LMS004, LMS026, LMS032, LMS034, LMS035, LMS036 — "My settings": display options with a live preview, language, time zone with a running clock,
// the campuses I belong to, the features switched on for me, and my saved list views.
// Real routes (under /registry-lms38): GET|POST /accessibility, POST /accessibility/reset, GET /locales, POST /locales/mine, GET /time, POST /time/mine,
// GET /campuses/mine, GET /flags/mine, GET /list-defaults, GET|POST /list-views, DELETE /list-views/:id. The server checks every value again.
import { useEffect, useMemo, useState } from "react";
import { Loaded, Notice, TabPanel, Tabs, useAction, useGet, when } from "./ui51";
import { Card, Chip, Figure, FigureRow, Meter } from "./ui56";
import { Banner, Hint, Toggle, asArr, bool, num, rec, str, usePersisted, type Rec } from "./ui57";
import { Go, ItemList, Panel, Tally, pick } from "./ui59";
import { Aside, Block, FormCard, RowGrid, Select, State, listIn, sortBy } from "./ui60";
import { TwoStep } from "./ui56";
import { Field } from "./ui56";

const B = "/registry-lms38";
const TABS = [
  { id: "display", label: "Display" },
  { id: "language", label: "Language and time" },
  { id: "campus", label: "My campuses" },
  { id: "features", label: "Features for me" },
  { id: "views", label: "Saved list views" },
];

/* ---------- display ---------- */
const SIZES = [
  { v: 0.85, w: "Smaller" },
  { v: 1, w: "Normal" },
  { v: 1.15, w: "Larger" },
  { v: 1.3, w: "Large" },
  { v: 1.5, w: "Very large" },
  { v: 2, w: "Largest" },
];

function DisplayTab() {
  const q = useGet<Rec>(`${B}/accessibility`);
  const act = useAction(q.reload);
  const [scale, setScale] = useState(1);
  const [contrast, setContrast] = useState(false);
  const [motion, setMotion] = useState(false);
  const [links, setLinks] = useState(false);
  const [loaded, setLoaded] = useState("");
  useEffect(() => {
    if (!q.data) return;
    const d = q.data;
    const s = JSON.stringify([d.fontScale, d.highContrast, d.reducedMotion, d.underlineLinks]);
    if (s === loaded) return;
    setLoaded(s);
    setScale(num(d.fontScale, 1) || 1);
    setContrast(bool(d.highContrast));
    setMotion(bool(d.reducedMotion));
    setLinks(bool(d.underlineLinks));
  }, [q.data, loaded]);
  const changed = loaded !== JSON.stringify([scale, contrast, motion, links]);
  const save = () =>
    act.run(
      `${B}/accessibility`,
      "POST",
      { fontScale: scale, highContrast: contrast, reducedMotion: motion, underlineLinks: links },
      "Your display options are saved.",
    );
  const near = SIZES.reduce(
    (a, b) => (Math.abs(b.v - scale) < Math.abs(a.v - scale) ? b : a),
    SIZES[1],
  );
  return (
    <Loaded q={q}>
      {() => (
        <div className="grid gap-4 lg:grid-cols-2">
          <Panel
            title="Make it easier to read"
            note="Changes show in the preview straight away. Press Save to keep them."
          >
            <div>
              <p className="text-sm font-medium">Text size</p>
              <div className="mt-1 flex flex-wrap gap-2" role="group" aria-label="Text size">
                {SIZES.map((s) => (
                  <Chip key={s.v} on={Math.abs(scale - s.v) < 0.001} onClick={() => setScale(s.v)}>
                    {s.w}
                  </Chip>
                ))}
              </div>
              <div className="mt-2 flex items-center gap-3 text-sm">
                <label htmlFor="a60-scale" className="sr-only">
                  Text size, fine tuning
                </label>
                <input
                  id="a60-scale"
                  type="range"
                  min={0.8}
                  max={2}
                  step={0.05}
                  value={scale}
                  onChange={(e) => setScale(Number(e.target.value))}
                  className="w-full"
                />
                <span className="w-14 text-right tabular-nums">{Math.round(scale * 100)}%</span>
              </div>
              <Hint>Between 80% and 200%. Nearest named size: {near.w}.</Hint>
            </div>
            <Toggle
              label="High contrast"
              on={contrast}
              onChange={setContrast}
              hint="Stronger colours and borders."
            />
            <Toggle
              label="Reduce motion"
              on={motion}
              onChange={setMotion}
              hint="Stops sliding and fading effects."
            />
            <Toggle
              label="Underline every link"
              on={links}
              onChange={setLinks}
              hint="Links are easier to find without relying on colour."
            />
            <div className="flex flex-wrap items-center gap-3">
              <Go onClick={save} busy={act.busy} disabled={!changed}>
                Save display options
              </Go>
              <TwoStep
                label="Back to defaults"
                sure="Yes, reset"
                onYes={() =>
                  act.run(`${B}/accessibility/reset`, "POST", undefined, "Back to the defaults.")
                }
              />
              <Notice msg={act.msg} err={act.err} />
            </div>
          </Panel>
          <Panel title="Preview" note="This is how reading text looks with your choices.">
            <div
              className={`border p-4 ${contrast ? "border-black bg-white text-black" : "border-line bg-cream/40 text-ink"}`}
              style={{
                fontSize: `${scale}rem`,
                lineHeight: 1.5,
                transition: motion ? "none" : "font-size 150ms",
              }}
            >
              <p className="font-display" style={{ fontSize: "1.2em" }}>
                Week 4: Measuring and marking out
              </p>
              <p className="mt-1">
                Read the lesson, then try the practice questions. Your trainer will give feedback
                within{" "}
                <a
                  href="#a60-preview"
                  className={links || contrast ? "underline" : "text-navy"}
                  onClick={(e) => e.preventDefault()}
                >
                  two working days
                </a>
                .
              </p>
              <p className="mt-2 text-[0.85em] opacity-80">
                Posted {when(new Date().toISOString())}
              </p>
            </div>
            {changed && <Banner tone="warn">You have changes that are not saved yet.</Banner>}
          </Panel>
        </div>
      )}
    </Loaded>
  );
}

/* ---------- language and time ---------- */
function zonesList(): string[] {
  const intl = Intl as unknown as { supportedValuesOf?: (k: string) => string[] };
  try {
    const all = intl.supportedValuesOf?.("timeZone");
    if (all && all.length) return all;
  } catch {
    /* fall through */
  }
  return [
    "Africa/Nairobi",
    "Africa/Kampala",
    "Africa/Dar_es_Salaam",
    "Africa/Lagos",
    "Africa/Johannesburg",
    "Europe/London",
    "UTC",
    "Asia/Dubai",
    "America/New_York",
  ];
}

function clockIn(zone: string, now: number): { time: string; date: string; ok: boolean } {
  try {
    const d = new Date(now);
    return {
      time: new Intl.DateTimeFormat(undefined, {
        timeZone: zone,
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      }).format(d),
      date: new Intl.DateTimeFormat(undefined, {
        timeZone: zone,
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
      }).format(d),
      ok: true,
    };
  } catch {
    return { time: "—", date: "That is not a known time zone.", ok: false };
  }
}

function LanguageTab() {
  const locales = useGet<unknown>(`${B}/locales`);
  const time = useGet<Rec>(`${B}/time`);
  const act = useAction(() => {
    locales.reload();
    time.reload();
  });
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const [zone, setZone] = useState("");
  const [zoneSeen, setZoneSeen] = useState("");
  const current = str(rec(time.data).timeZone);
  useEffect(() => {
    if (current && current !== zoneSeen) {
      setZone(current);
      setZoneSeen(current);
    }
  }, [current, zoneSeen]);
  const zones = useMemo(() => zonesList(), []);
  const [find, setFind] = useState("");
  const shown = useMemo(() => {
    const f = find.trim().toLowerCase();
    const base = f
      ? zones.filter((z) => z.toLowerCase().includes(f))
      : zones.filter((z) => z.startsWith("Africa/") || z === "UTC");
    return base.slice(0, 80);
  }, [zones, find]);
  const rows = listIn(locales.data);
  const mine = str(rec(locales.data).mine ?? rec(locales.data).current);
  const clock = clockIn(zone || current || "UTC", now);
  const source = str(rec(time.data).source);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Panel
        title="Language"
        note="Pages and messages use this language where it has been translated."
      >
        <Loaded q={locales}>
          {() =>
            rows.length === 0 ? (
              <p className="text-sm text-ink/60">Only the college language is available.</p>
            ) : (
              <>
                <ul className="space-y-1">
                  {sortBy(rows, "name").map((l) => {
                    const code = pick(l, "code");
                    const isDefault = bool(l.isDefault);
                    const on = mine === code;
                    return (
                      <li
                        key={code}
                        className="flex flex-wrap items-center justify-between gap-2 border border-line bg-white p-2 text-sm"
                      >
                        <span>
                          <span className="font-medium">{pick(l, "name", "code")}</span>{" "}
                          <span className="text-ink/50">({code})</span>
                          {isDefault && (
                            <span className="ml-2 text-xs text-ink/60">College default</span>
                          )}
                          {bool(l.rtl) && (
                            <span className="ml-2 text-xs text-ink/60">Reads right to left</span>
                          )}
                        </span>
                        <Go
                          quiet={!on}
                          onClick={() =>
                            act.run(
                              `${B}/locales/mine`,
                              "POST",
                              { locale: code },
                              `Language set to ${pick(l, "name", "code")}.`,
                            )
                          }
                          busy={act.busy}
                          disabled={on}
                        >
                          {on ? "In use" : "Use this"}
                        </Go>
                      </li>
                    );
                  })}
                </ul>
                <Go
                  quiet
                  onClick={() =>
                    act.run(
                      `${B}/locales/mine`,
                      "POST",
                      { locale: null },
                      "Using the college default language.",
                    )
                  }
                  busy={act.busy}
                >
                  Use the college default
                </Go>
              </>
            )
          }
        </Loaded>
      </Panel>
      <Panel
        title="Time zone"
        note="Dates and times in lists, deadlines and reminders are shown in this zone."
      >
        <Loaded q={time}>
          {(t) => (
            <>
              <div className="border border-line bg-cream/40 p-3" aria-live="off">
                <p className="font-display text-3xl tabular-nums">{clock.time}</p>
                <p className="text-sm text-ink/70">{clock.date}</p>
                <p className="mt-1 text-xs text-ink/60">
                  {zone || current} ·{" "}
                  {source === "person"
                    ? "chosen by you"
                    : source === "institution"
                      ? "the college time zone"
                      : source
                        ? words(source)
                        : "default"}
                </p>
              </div>
              <Field
                label="Find a zone"
                value={find}
                onChange={setFind}
                placeholder="Type a city or region, for example Nairobi"
              />
              <Select
                label="Time zone"
                value={zone}
                onChange={setZone}
                options={shown
                  .map((z) => ({ id: z, label: z.replace(/_/g, " ") }))
                  .concat(
                    zone && !shown.includes(zone)
                      ? [{ id: zone, label: zone.replace(/_/g, " ") }]
                      : [],
                  )}
              />
              <div className="flex flex-wrap items-center gap-3">
                <Go
                  onClick={() =>
                    act.run(`${B}/time/mine`, "POST", { timeZone: zone }, "Time zone saved.")
                  }
                  busy={act.busy}
                  disabled={!zone || !clock.ok || zone === current}
                >
                  Save my time zone
                </Go>
                <Go
                  quiet
                  onClick={() =>
                    act.run(
                      `${B}/time/mine`,
                      "POST",
                      { timeZone: null },
                      "Using the college time zone.",
                    )
                  }
                  busy={act.busy}
                >
                  Use the college zone
                </Go>
              </div>
              <Hint>
                College time is{" "}
                {str(rec(t).institutionZone ?? rec(t).institution, "set by the administrators")}.
                Your zone only changes what you see.
              </Hint>
              <Notice msg={act.msg} err={act.err} />
            </>
          )}
        </Loaded>
      </Panel>
    </div>
  );
}
const words = (s: string) => s.replace(/[_-]+/g, " ");

/* ---------- campuses ---------- */
function CampusTab() {
  const q = useGet<unknown>(`${B}/campuses/mine`);
  return (
    <Loaded q={q}>
      {(d) => {
        const rows = listIn(d).map(
          (m) => ({ ...rec(m.campus), kind: m.kind, since: m.since }) as Rec,
        );
        return (
          <div className="space-y-3">
            <FigureRow>
              <Figure label="Campuses" value={rows.length} />
              <Figure label="Main campus" value={pick(rows[0] ?? {}, "name") || "—"} />
            </FigureRow>
            <ItemList
              rows={rows}
              empty="You are not attached to a campus yet. Ask the registry office if this looks wrong."
              title={(r) => pick(r, "name", "code") || "Campus"}
              status={(r) => (r.active === false ? "closed" : "")}
              meta={(r) => [
                { k: "Code", v: pick(r, "code") || "—" },
                { k: "Role here", v: words(pick(r, "kind")) || "—" },
                { k: "Since", v: when(str(r.since)) },
                { k: "Time zone", v: pick(r, "timeZone") || "College default" },
              ]}
              body={(r) =>
                pick(r, "address") ? (
                  <span className="text-sm text-ink/70">{pick(r, "address")}</span>
                ) : null
              }
            />
          </div>
        );
      }}
    </Loaded>
  );
}

/* ---------- features ---------- */
function FeaturesTab() {
  const q = useGet<unknown>(`${B}/flags/mine`);
  const [find, setFind] = useState("");
  return (
    <Loaded q={q}>
      {(d) => {
        const keys = (Array.isArray(d) ? d : asArr<unknown>(d, "flags", "keys", "rows"))
          .map((x) => (typeof x === "string" ? x : pick(rec(x), "key", "name")))
          .filter(Boolean)
          .sort();
        const shown = keys.filter((k) => k.toLowerCase().includes(find.trim().toLowerCase()));
        return (
          <div className="space-y-3">
            <Aside title="What is this?">
              Some features are switched on for a few people first. This is the list of those that
              are on for your account right now.
            </Aside>
            <Field
              label="Search"
              value={find}
              onChange={setFind}
              placeholder="Part of a feature name"
            />
            {shown.length === 0 ? (
              <p className="text-sm text-ink/60">
                {keys.length === 0
                  ? "No extra features are switched on for you at the moment."
                  : "Nothing matches that search."}
              </p>
            ) : (
              <ul className="grid gap-1 sm:grid-cols-2 lg:grid-cols-3">
                {shown.map((k) => (
                  <li key={k} className="border border-line bg-white p-2 text-sm">
                    <State tone="ok">{words(k).replace(/\./g, " · ")}</State>
                  </li>
                ))}
              </ul>
            )}
            <Hint>{keys.length} on for you.</Hint>
          </div>
        );
      }}
    </Loaded>
  );
}

/* ---------- saved list views ---------- */
const KNOWN_LISTS = [
  { id: "students.list", label: "Students" },
  { id: "courses.list", label: "Courses" },
  { id: "assignments.list", label: "Assignments" },
  { id: "submissions.list", label: "Submissions" },
  { id: "tickets.list", label: "Support tickets" },
  { id: "invoices.list", label: "Invoices" },
];

function ViewsTab() {
  const defaults = useGet<Rec>(`${B}/list-defaults`);
  const [scopeFilter, setScopeFilter] = useState("");
  const q = useGet<unknown>(
    `${B}/list-views${scopeFilter ? `?scope=${encodeURIComponent(scopeFilter)}` : ""}`,
  );
  const act = useAction(q.reload);
  const [scope, setScope] = useState("students.list");
  const [custom, setCustom] = useState("");
  const [name, setName] = useState("");
  const [rows, setRows] = useState<Record<string, string>[]>([
    { key: "sort", value: "-createdAt" },
  ]);
  const rowsOfViews = listIn(q.data);
  const scopes = Array.from(new Set(rowsOfViews.map((r) => pick(r, "scope")).filter(Boolean)));
  const finalScope = scope === "__other" ? custom.trim() : scope;
  const query = useMemo(() => {
    const o: Record<string, unknown> = {};
    for (const r of rows) {
      const k = (r.key ?? "").trim();
      if (!k) continue;
      const v = (r.value ?? "").trim();
      o[k] =
        v !== "" && !Number.isNaN(Number(v)) && /^-?\d+(\.\d+)?$/.test(v)
          ? Number(v)
          : v === "true"
            ? true
            : v === "false"
              ? false
              : v;
    }
    return o;
  }, [rows]);
  const scopeOk = /^[a-z0-9._-]{2,50}$/.test(finalScope);
  const nameOk = name.trim().length >= 2 && name.trim().length <= 60;
  return (
    <div className="space-y-4">
      <Loaded q={defaults}>
        {(d) => (
          <Tally
            items={[
              { k: "Default rows per page", v: num(d.defaultPageSize, 25) },
              { k: "Most rows per page", v: num(d.maxPageSize, 100) },
              { k: "Choices", v: asArr<number>(d, "sizes").join(", ") || "—" },
              { k: "Saved views", v: `${rowsOfViews.length} of 50` },
            ]}
          />
        )}
      </Loaded>
      <div className="grid gap-4 lg:grid-cols-2">
        <Block
          title="My views"
          hint="A view remembers the filters and the sort of a list so you can open it in one step."
        >
          {scopes.length > 1 && (
            <div className="flex flex-wrap gap-2" role="group" aria-label="Show views for a list">
              <Chip on={scopeFilter === ""} onClick={() => setScopeFilter("")}>
                All lists
              </Chip>
              {scopes.map((s) => (
                <Chip key={s} on={scopeFilter === s} onClick={() => setScopeFilter(s)}>
                  {s}
                </Chip>
              ))}
            </div>
          )}
          <Loaded q={q}>
            {() => (
              <ItemList
                rows={sortBy(rowsOfViews, "name")}
                empty="You have not saved a view yet."
                title={(r) => pick(r, "name")}
                meta={(r) => [
                  { k: "List", v: pick(r, "scope") },
                  { k: "Saved", v: when(str(r.createdAt)) },
                ]}
                body={(r) => {
                  const query = rec(r.query);
                  const keys = Object.keys(query);
                  return keys.length ? (
                    <span className="text-xs text-ink/70">
                      {keys.map((k) => `${k}: ${String(query[k])}`).join(" · ")}
                    </span>
                  ) : (
                    <span className="text-xs text-ink/50">No filters</span>
                  );
                }}
                actions={(r) => (
                  <TwoStep
                    label="Delete"
                    danger
                    sure="Yes, delete"
                    onYes={() =>
                      act.run(
                        `${B}/list-views/${encodeURIComponent(str(r.id))}`,
                        "DELETE",
                        undefined,
                        "View deleted.",
                      )
                    }
                  />
                )}
              />
            )}
          </Loaded>
        </Block>
        <FormCard
          title="Save a new view"
          note="Choose the list, give the view a name and add the filters it should remember."
          submit="Save view"
          busy={act.busy}
          disabled={!scopeOk || !nameOk}
          msg={act.msg}
          err={act.err}
          onSubmit={async () => {
            const ok = await act.run(
              `${B}/list-views`,
              "POST",
              { scope: finalScope, name: name.trim(), query },
              "View saved.",
            );
            if (ok) setName("");
          }}
        >
          <Select
            label="Which list"
            value={scope}
            onChange={setScope}
            options={[...KNOWN_LISTS, { id: "__other", label: "Another list…" }]}
          />
          {scope === "__other" && (
            <Field
              label="List code"
              value={custom}
              onChange={setCustom}
              hint="Lower-case letters, numbers, dots and dashes, such as exams.list"
            />
          )}
          <Field label="Name of the view" value={name} onChange={setName} max={60} required />
          <RowGrid
            label="What the view remembers"
            columns={[
              { key: "key", head: "Setting", placeholder: "status" },
              { key: "value", head: "Value", placeholder: "open" },
            ]}
            rows={rows}
            onChange={setRows}
            blank={{ key: "", value: "" }}
            max={12}
            addLabel="Add a setting"
          />
          {!scopeOk && (
            <Hint>The list code needs 2 to 50 lower-case letters, numbers, dots or dashes.</Hint>
          )}
        </FormCard>
      </div>
    </div>
  );
}

/* ---------- shell ---------- */
export default function PlatformSettings() {
  const [tab, setTab] = usePersisted("a60.my-settings.tab", "display");
  const flags = useGet<unknown>(`${B}/flags/mine`);
  const campuses = useGet<unknown>(`${B}/campuses/mine`);
  const flagCount = Array.isArray(flags.data)
    ? flags.data.length
    : asArr(flags.data, "flags", "keys").length;
  const campusCount = listIn(campuses.data).length;
  return (
    <div className="space-y-3">
      <div className="grid gap-2 sm:grid-cols-3">
        <Card>
          <p className="text-xs uppercase tracking-wide text-ink/55">Campuses</p>
          <p className="font-display text-xl">{campusCount}</p>
        </Card>
        <Card>
          <p className="text-xs uppercase tracking-wide text-ink/55">Features switched on for me</p>
          <p className="font-display text-xl">{flagCount}</p>
        </Card>
        <Card>
          <p className="text-xs uppercase tracking-wide text-ink/55">Sections</p>
          <div className="mt-1">
            <Meter
              value={TABS.findIndex((t) => t.id === tab) + 1}
              max={TABS.length}
              label="Section"
              tone="neutral"
            />
          </div>
        </Card>
      </div>
      <Tabs tabs={TABS} value={tab} onChange={setTab} label="My settings sections" />
      <TabPanel id={tab}>
        {tab === "display" && <DisplayTab />}
        {tab === "language" && <LanguageTab />}
        {tab === "campus" && <CampusTab />}
        {tab === "features" && <FeaturesTab />}
        {tab === "views" && <ViewsTab />}
      </TabPanel>
    </div>
  );
}
