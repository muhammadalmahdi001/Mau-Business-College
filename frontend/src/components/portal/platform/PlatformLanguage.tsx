// A60 LMS035, LMS036, LMS037, LMS038 — languages, date/time/currency formats with a live preview, college wording (what "course" or "trainer" is called) and the college time zone with a converter.
// Real routes (under /registry-lms38): GET|POST /locales, POST /locales/default, GET|POST /formats, POST /formats/preview, GET|POST /terminology, DELETE /terminology/:id,
// GET /time, POST /time/institution, POST /time/schedule.
import { useEffect, useMemo, useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Chip, Figure, FigureRow, TwoStep, useCall } from "../ui56";
import { Field } from "../ui56";
import {
  Banner,
  Hint,
  Segmented,
  Toggle,
  asArr,
  bool,
  rec,
  str,
  useDebounced,
  type Rec,
} from "../ui57";
import { Go, Panel, Tally, idOf, pick } from "../ui59";
import { Aside, FormCard, Select, State, listIn, plainFacts, sortBy } from "../ui60";

const B = "/registry-lms38";

/* ---------- languages and formats ---------- */
type Fmt = {
  dateFormat: string;
  timeFormat: string;
  currency: string;
  currencyDisplay: string;
  decimalSeparator: string;
  thousandSeparator: string;
};
const FMT0: Fmt = {
  dateFormat: "dd/MM/yyyy",
  timeFormat: "24h",
  currency: "KES",
  currencyDisplay: "symbol",
  decimalSeparator: ".",
  thousandSeparator: ",",
};
const DATE_FORMATS = ["dd/MM/yyyy", "MM/dd/yyyy", "yyyy-MM-dd", "d MMM yyyy", "dd.MM.yyyy"];
const SEPARATORS = [
  { id: ".", label: "Full stop ( . )" },
  { id: ",", label: "Comma ( , )" },
  { id: " ", label: "Space" },
  { id: "'", label: "Apostrophe ( ' )" },
];

function FormatEditor({
  code,
  name,
  onSaved,
}: {
  code: string;
  name: string;
  onSaved: () => void;
}) {
  const q = useGet<Rec>(`${B}/formats?locale=${encodeURIComponent(code)}`);
  const act = useAction(() => {
    q.reload();
    onSaved();
  });
  const pv = useCall<Rec>();
  const [fmt, setFmt] = useState<Fmt>(FMT0);
  const [seen, setSeen] = useState("");
  const saved = rec(q.data?.format);
  const key = JSON.stringify(saved);
  useEffect(() => {
    if (!q.data || key === seen) return;
    setSeen(key);
    setFmt({
      dateFormat: str(saved.dateFormat, FMT0.dateFormat),
      timeFormat: str(saved.timeFormat, FMT0.timeFormat),
      currency: str(saved.currency, FMT0.currency),
      currencyDisplay: str(saved.currencyDisplay, FMT0.currencyDisplay),
      decimalSeparator: str(saved.decimalSeparator, FMT0.decimalSeparator),
      thousandSeparator: str(saved.thousandSeparator, FMT0.thousandSeparator),
    });
  }, [q.data, key, seen, saved]);
  const live = useDebounced(fmt, 350);
  useEffect(() => {
    if (!q.data) return;
    void pv.call(`${B}/formats/preview`, "POST", { ...live, code });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, code, q.data]);
  const set = <K extends keyof Fmt>(k: K, v: Fmt[K]) => setFmt((f) => ({ ...f, [k]: v }));
  const same = fmt.decimalSeparator === fmt.thousandSeparator;
  const codeOk = /^[A-Z]{3}$/.test(fmt.currency);
  const changed =
    JSON.stringify(fmt) !==
    JSON.stringify({ ...FMT0, ...(Object.keys(saved).length ? (saved as unknown as Fmt) : {}) });
  const sample = pv.data ?? rec(q.data?.sample);
  return (
    <Loaded q={q}>
      {() => (
        <div className="grid gap-4 lg:grid-cols-2">
          <FormCard
            title={`Formats for ${name}`}
            submit="Save formats"
            busy={act.busy}
            msg={act.msg}
            err={act.err}
            disabled={!changed || same || !codeOk}
            onSubmit={() => act.run(`${B}/formats`, "POST", { ...fmt, code }, "Formats saved.")}
          >
            <Select
              label="Date"
              value={fmt.dateFormat}
              onChange={(v) => set("dateFormat", v)}
              options={DATE_FORMATS.map((f) => ({ id: f, label: f }))}
            />
            <div>
              <p className="text-sm font-medium">Time</p>
              <Segmented
                name="Time format"
                value={fmt.timeFormat as "12h" | "24h"}
                onChange={(v) => set("timeFormat", v)}
                options={[
                  { id: "24h", label: "24 hour" },
                  { id: "12h", label: "12 hour" },
                ]}
              />
            </div>
            <Field
              label="Currency code"
              value={fmt.currency}
              onChange={(v) => set("currency", v.toUpperCase().slice(0, 3))}
              hint="Three letters, such as KES, UGX or USD."
              max={3}
            />
            <Select
              label="Show currency as"
              value={fmt.currencyDisplay}
              onChange={(v) => set("currencyDisplay", v)}
              options={[
                { id: "symbol", label: "A symbol (KSh)" },
                { id: "code", label: "The code (KES)" },
              ]}
            />
            <div className="grid gap-3 sm:grid-cols-2">
              <Select
                label="Decimal separator"
                value={fmt.decimalSeparator}
                onChange={(v) => set("decimalSeparator", v)}
                options={SEPARATORS}
              />
              <Select
                label="Thousands separator"
                value={fmt.thousandSeparator}
                onChange={(v) => set("thousandSeparator", v)}
                options={SEPARATORS}
              />
            </div>
            {same && (
              <Banner tone="danger">The decimal and thousands separators must be different.</Banner>
            )}
            {!codeOk && <Hint>The currency code must be three capital letters.</Hint>}
          </FormCard>
          <Panel title="Preview" note="Shown as people would see it, using the college time zone.">
            {pv.err ? (
              <Banner tone="danger">{pv.err}</Banner>
            ) : (
              <dl className="divide-y divide-line text-sm">
                {plainFacts(sample).map((f) => (
                  <div key={f.k} className="flex justify-between gap-3 py-1.5">
                    <dt className="text-ink/60">{f.k}</dt>
                    <dd className="font-medium">{f.v}</dd>
                  </div>
                ))}
                {Object.keys(sample).length === 0 && (
                  <p className="py-2 text-ink/60">Change a setting to see a sample.</p>
                )}
              </dl>
            )}
            <Tally
              items={[
                { k: "Direction", v: bool(q.data?.rtl) ? "Right to left" : "Left to right" },
                { k: "Zone", v: str(q.data?.timeZone) || "—" },
              ]}
            />
          </Panel>
        </div>
      )}
    </Loaded>
  );
}

function LanguagesPanel() {
  const q = useGet<unknown>(`${B}/locales`);
  const act = useAction(q.reload);
  const rows = sortBy(listIn(q.data), "name");
  const [editing, setEditing] = useState("");
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [rtl, setRtl] = useState(false);
  const codeOk = /^[a-z]{2,3}(-[A-Z]{2})?$/.test(code.trim());
  const def = rows.find((r) => bool(r.isDefault));
  return (
    <div className="space-y-4">
      <FigureRow>
        <Figure label="Languages" value={rows.length} />
        <Figure
          label="College default"
          value={def ? pick(def, "name", "code") : "Not set"}
          tone={def ? undefined : "warn"}
        />
        <Figure label="Right to left" value={rows.filter((r) => bool(r.rtl)).length} />
      </FigureRow>
      <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
        <Loaded q={q}>
          {() => (
            <ul className="space-y-2">
              {rows.length === 0 && (
                <li className="text-sm text-ink/60">No languages are set up.</li>
              )}
              {rows.map((l) => {
                const c = pick(l, "code");
                return (
                  <li key={idOf(l) || c} className="border border-line bg-white p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-medium">
                          {pick(l, "name")} <span className="font-normal text-ink/50">({c})</span>
                        </p>
                        <p className="text-xs text-ink/60">
                          {pick(l, "dateFormat")} · {pick(l, "timeFormat")} · {pick(l, "currency")}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {bool(l.isDefault) ? (
                          <State tone="ok">College default</State>
                        ) : (
                          <Go
                            quiet
                            onClick={() =>
                              act.run(
                                `${B}/locales/default`,
                                "POST",
                                { code: c },
                                `${pick(l, "name")} is now the college default.`,
                              )
                            }
                            busy={act.busy}
                          >
                            Make default
                          </Go>
                        )}
                        <Go quiet onClick={() => setEditing(editing === c ? "" : c)}>
                          {editing === c ? "Hide formats" : "Formats"}
                        </Go>
                        {!bool(l.isDefault) && (
                          <TwoStep
                            label="Switch off"
                            danger
                            sure="Yes, switch off"
                            onYes={() =>
                              act.run(
                                `${B}/locales`,
                                "POST",
                                { code: c, name: pick(l, "name"), rtl: bool(l.rtl), active: false },
                                "Language switched off.",
                              )
                            }
                          />
                        )}
                      </div>
                    </div>
                    {editing === c && (
                      <div className="mt-3 border-t border-line pt-3">
                        <FormatEditor code={c} name={pick(l, "name", "code")} onSaved={q.reload} />
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </Loaded>
        <FormCard
          title="Add a language"
          submit="Add language"
          busy={act.busy}
          disabled={!codeOk || name.trim().length < 2}
          msg={act.msg}
          err={act.err}
          onSubmit={async () => {
            if (
              await act.run(
                `${B}/locales`,
                "POST",
                { code: code.trim(), name: name.trim(), rtl, active: true },
                "Language added.",
              )
            ) {
              setCode("");
              setName("");
              setRtl(false);
            }
          }}
        >
          <Field
            label="Code"
            value={code}
            onChange={setCode}
            required
            hint="Like en, sw or en-KE."
            max={6}
          />
          <Field
            label="Name"
            value={name}
            onChange={setName}
            required
            max={60}
            hint="How people will see it, in its own words, such as Kiswahili."
          />
          <Toggle label="Reads right to left" on={rtl} onChange={setRtl} />
        </FormCard>
      </div>
    </div>
  );
}

/* ---------- wording ---------- */
function WordingPanel() {
  const locales = useGet<unknown>(`${B}/locales`);
  const [locale, setLocale] = useState("en");
  const q = useGet<Rec>(`${B}/terminology?locale=${encodeURIComponent(locale)}`);
  const act = useAction(q.reload);
  const [editKey, setEditKey] = useState("");
  const [label, setLabel] = useState("");
  const [plural, setPlural] = useState("");
  const vocab = asArr<string>(q.data, "vocabulary").map(String);
  const labels = rec(q.data?.labels);
  const opts = listIn(locales.data).map((l) => ({
    id: pick(l, "code"),
    label: pick(l, "name", "code"),
  }));
  const start = (k: string) => {
    setEditKey(k);
    setLabel(str(rec(labels[k]).label));
    setPlural(str(rec(labels[k]).plural));
  };
  const preview = useMemo(() => {
    const one = label.trim() || editKey;
    return one
      ? `Your ${one.toLowerCase()} has a new message. Open all ${(plural.trim() || `${one}s`).toLowerCase()}.`
      : "";
  }, [label, plural, editKey]);
  return (
    <div className="space-y-4">
      <Aside title="What this changes">
        The college can call things by its own names. If you rename “course” to “class”, screens and
        messages that use the shared wording show “class”. Each language can have its own wording.
      </Aside>
      <div className="max-w-xs">
        <Select
          label="Language"
          value={locale}
          onChange={(v) => {
            setLocale(v);
            setEditKey("");
          }}
          options={opts.length ? opts : [{ id: "en", label: "English" }]}
        />
      </div>
      <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
        <Loaded q={q}>
          {() => (
            <ul className="divide-y divide-line border border-line bg-white">
              {vocab.map((k) => {
                const mine = rec(labels[k]);
                const custom = Boolean(str(mine.label)) && str(mine.label).toLowerCase() !== k;
                return (
                  <li
                    key={k}
                    className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm"
                  >
                    <div>
                      <p className="font-medium capitalize">{k}</p>
                      <p className="text-xs text-ink/60">
                        {str(mine.label) ? (
                          <>
                            Shown as <strong>{str(mine.label)}</strong>
                            {str(mine.plural) ? `, plural ${str(mine.plural)}` : ""}
                          </>
                        ) : (
                          "Uses the standard word"
                        )}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {custom && <State tone="neutral">Renamed</State>}
                      <Go quiet onClick={() => start(k)}>
                        {str(mine.label) ? "Change" : "Rename"}
                      </Go>
                      {str(mine.label) && (
                        <TwoStep
                          label="Back to standard"
                          sure="Yes, restore"
                          onYes={() =>
                            act.run(
                              `${B}/terminology/${encodeURIComponent(k)}?locale=${encodeURIComponent(locale)}`,
                              "DELETE",
                              undefined,
                              "Back to the standard word.",
                            )
                          }
                        />
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Loaded>
        <FormCard
          title={editKey ? `Rename “${editKey}”` : "Rename a word"}
          submit="Save wording"
          busy={act.busy}
          disabled={!editKey || label.trim().length < 2}
          msg={act.msg}
          err={act.err}
          onSubmit={() =>
            act.run(
              `${B}/terminology`,
              "POST",
              {
                key: editKey,
                locale,
                label: label.trim(),
                ...(plural.trim() ? { plural: plural.trim() } : {}),
              },
              "Wording saved.",
            )
          }
        >
          {!editKey ? (
            <p className="text-sm text-ink/60">Choose “Rename” beside a word first.</p>
          ) : (
            <>
              <Field label="Singular" value={label} onChange={setLabel} required max={40} />
              <Field
                label="Plural"
                value={plural}
                onChange={setPlural}
                max={40}
                hint="Leave empty to add an s."
              />
              {preview && (
                <p className="border border-dashed border-line p-2 text-sm text-ink/70">
                  {preview}
                </p>
              )}
            </>
          )}
        </FormCard>
      </div>
    </div>
  );
}

/* ---------- time ---------- */
function zoneChoices(): string[] {
  const intl = Intl as unknown as { supportedValuesOf?: (k: string) => string[] };
  try {
    const z = intl.supportedValuesOf?.("timeZone");
    if (z && z.length) return z;
  } catch {
    /* ignore */
  }
  return ["Africa/Nairobi", "Africa/Kampala", "Africa/Dar_es_Salaam", "UTC"];
}

function TimePanel() {
  const q = useGet<Rec>(`${B}/time`);
  const act = useAction(q.reload);
  const conv = useCall<Rec>();
  const zones = useMemo(() => zoneChoices(), []);
  const [zone, setZone] = useState("");
  const [find, setFind] = useState("");
  const current = str(q.data?.timeZone);
  const [date, setDate] = useState("");
  const [clock, setClock] = useState("08:00");
  const [from, setFrom] = useState("");
  useEffect(() => {
    if (current && !zone) setZone(current);
    if (current && !from) setFrom(current);
  }, [current, zone, from]);
  const shown = zones.filter((z) => z.toLowerCase().includes(find.toLowerCase())).slice(0, 60);
  const parts = date.split("-").map(Number);
  const [h, m] = clock.split(":").map(Number);
  const canConvert =
    parts.length === 3 &&
    parts.every((n) => Number.isInteger(n)) &&
    Number.isInteger(h) &&
    Number.isInteger(m) &&
    from;
  const utc = str(conv.data?.utc);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <FormCard
        title="College time zone"
        note="Deadlines, class times and reports are shown in this zone unless a person chose their own."
        submit="Save college time zone"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!zone || zone === current}
        onSubmit={() =>
          act.run(`${B}/time/institution`, "POST", { timeZone: zone }, "College time zone saved.")
        }
      >
        <Loaded q={q}>
          {() => (
            <p className="text-sm text-ink/70">
              Right now it is{" "}
              {str(rec(q.data?.local).hour)
                ? `${str(rec(q.data?.local).hour).padStart(2, "0")}:${str(rec(q.data?.local).minute).padStart(2, "0")}`
                : "—"}{" "}
              in {current || "the college zone"}.
            </p>
          )}
        </Loaded>
        <Field label="Find a zone" value={find} onChange={setFind} placeholder="Nairobi" />
        <Select
          label="Time zone"
          value={zone}
          onChange={setZone}
          options={shown
            .map((z) => ({ id: z, label: z.replace(/_/g, " ") }))
            .concat(
              zone && !shown.includes(zone) ? [{ id: zone, label: zone.replace(/_/g, " ") }] : [],
            )}
        />
      </FormCard>
      <FormCard
        title="Convert a local time"
        note="Handy when you plan an exam or a live class for people in another place."
        submit="Convert"
        busy={conv.busy}
        err={conv.err}
        disabled={!canConvert}
        onSubmit={() =>
          conv.call(`${B}/time/schedule`, "POST", {
            year: parts[0],
            month: parts[1],
            day: parts[2],
            hour: h,
            minute: m,
            timeZone: from,
          })
        }
      >
        <Field label="Date" type="date" value={date} onChange={setDate} required />
        <Field label="Time" type="time" value={clock} onChange={setClock} required />
        <Select
          label="In this zone"
          value={from}
          onChange={setFrom}
          options={zones.slice(0, 600).map((z) => ({ id: z, label: z.replace(/_/g, " ") }))}
        />
        {utc && (
          <div className="border border-line bg-cream/40 p-3 text-sm">
            <p className="text-xs uppercase tracking-wide text-ink/55">Universal time</p>
            <p className="font-medium">
              {new Date(utc).toISOString().replace("T", " ").slice(0, 16)} UTC
            </p>
            <p className="mt-1 text-ink/70">
              That is{" "}
              {new Date(utc).toLocaleString(undefined, { dateStyle: "full", timeStyle: "short" })}{" "}
              on your own device.
            </p>
          </div>
        )}
      </FormCard>
    </div>
  );
}

export default function PlatformLanguage() {
  const [part, setPart] = useState("lang");
  const items = [
    { id: "lang", label: "Languages and formats" },
    { id: "words", label: "College wording" },
    { id: "time", label: "Time" },
  ];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Language, wording or time">
        {items.map((i) => (
          <Chip key={i.id} on={part === i.id} onClick={() => setPart(i.id)}>
            {i.label}
          </Chip>
        ))}
      </div>
      {part === "lang" && <LanguagesPanel />}
      {part === "words" && <WordingPanel />}
      {part === "time" && <TimePanel />}
    </div>
  );
}
