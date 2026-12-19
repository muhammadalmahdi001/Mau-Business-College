// A60 LMS026, LMS027 — feature switches with a gradual roll-out (percentage, roles, named people) and a "why is this on for her?" check,
// and the college limits and policies (attempts, pass mark, late penalty, attendance and so on) with default, current value and a reset.
// Real routes (under /registry-lms38): GET|POST /flags, DELETE /flags/:key, GET /flags/:key/explain?userId=, GET|POST /policies, POST /policies/reset.
import { useMemo, useState } from "react";
import { Loaded, Notice, useAction, useGet } from "../ui51";
import { Chip, Figure, FigureRow, Meter, TwoStep, useCall } from "../ui56";
import { Field } from "../ui56";
import { Banner, Hint, NumberField, Toggle, asArr, bool, num, rec, type Rec } from "../ui57";
import { PersonPicker, useDirectory } from "../ui58";
import { Go, ItemList, pick, stampOf } from "../ui59";
import { Aside, Block, FormCard, State, TickGroup, listIn, sortBy } from "../ui60";

const B = "/registry-lms38";
const ROLES = [
  { id: "STUDENT", label: "Students" },
  { id: "TRAINER", label: "Trainers" },
  { id: "REGISTRAR", label: "Registrar" },
  { id: "PRINCIPAL", label: "Principal" },
  { id: "ICT_ADMIN", label: "ICT administrators" },
  { id: "QA_OFFICER", label: "Quality officers" },
];

/* ---------- feature switches ---------- */
function FlagsPanel() {
  const q = useGet<unknown>(`${B}/flags`);
  const act = useAction(q.reload);
  const dir = useDirectory();
  const ex = useCall<Rec>();
  const [key, setKey] = useState("");
  const [description, setDescription] = useState("");
  const [enabled, setEnabled] = useState(true);
  const [percent, setPercent] = useState("0");
  const [roles, setRoles] = useState<string[]>([]);
  const [people, setPeople] = useState<string[]>([]);
  const [pick1, setPick1] = useState("");
  const [find, setFind] = useState("");
  const [checkFlag, setCheckFlag] = useState("");
  const [checkWho, setCheckWho] = useState("");
  const rows = sortBy(listIn(q.data), "key");
  const shown = rows.filter((r) =>
    pick(r, "key", "description").toLowerCase().includes(find.trim().toLowerCase()),
  );
  const on = rows.filter((r) => bool(r.enabled)).length;
  const keyOk = /^[a-z][a-z0-9._-]{2,59}$/.test(key.trim());
  const pctN = Number(percent);
  const pctOk = Number.isInteger(pctN) && pctN >= 0 && pctN <= 100;
  const edit = (r: Rec) => {
    setKey(pick(r, "key"));
    setDescription(pick(r, "description"));
    setEnabled(bool(r.enabled));
    setPercent(String(num(r.percent)));
    setRoles(asArr<string>(r, "roles").map(String));
    setPeople(asArr<string>(r, "userIds").map(String));
    window.scrollTo?.({ top: 0, behavior: "smooth" });
  };
  const addPerson = () => {
    if (pick1 && !people.includes(pick1)) setPeople([...people, pick1]);
    setPick1("");
  };
  const label = (id: string) =>
    dir.people.find((p) => p.id === id)?.label.split(" · ")[0] ?? id.slice(0, 8);
  const reach = (r: Rec) => {
    if (!bool(r.enabled)) return "Off for everyone";
    const p = num(r.percent);
    const bits: string[] = [];
    if (p >= 100) return "On for everyone";
    if (p > 0) bits.push(`${p}% of people`);
    const rl = asArr<string>(r, "roles");
    if (rl.length) bits.push(rl.map((x) => x.toLowerCase().replace(/_/g, " ")).join(", "));
    const ul = asArr<string>(r, "userIds");
    if (ul.length) bits.push(`${ul.length} named ${ul.length === 1 ? "person" : "people"}`);
    return bits.length ? `On for ${bits.join(" + ")}` : "On, but for nobody yet";
  };
  return (
    <div className="space-y-4">
      <FigureRow>
        <Figure label="Switches" value={rows.length} />
        <Figure label="Switched on" value={on} tone="ok" />
        <Figure label="Switched off" value={rows.length - on} />
        <Figure
          label="Gradual roll-outs"
          value={
            rows.filter((r) => bool(r.enabled) && num(r.percent) > 0 && num(r.percent) < 100).length
          }
        />
      </FigureRow>
      <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
        <div className="space-y-3">
          <Field
            label="Search switches"
            value={find}
            onChange={setFind}
            placeholder="Part of a name or description"
          />
          <Loaded q={q}>
            {() => (
              <ItemList
                rows={shown}
                empty="No feature switches yet."
                title={(r) => pick(r, "key")}
                status={(r) => (bool(r.enabled) ? "on" : "off")}
                body={(r) => (
                  <div className="space-y-1">
                    {pick(r, "description") && <p className="text-sm">{pick(r, "description")}</p>}
                    <p className="text-xs text-ink/70">{reach(r)}</p>
                    {bool(r.enabled) && (
                      <Meter
                        value={num(r.percent)}
                        max={100}
                        label={`Rolled out to ${num(r.percent)} percent`}
                        tone="neutral"
                      />
                    )}
                  </div>
                )}
                meta={(r) => [{ k: "Changed", v: stampOf(r.updatedAt ?? r.createdAt) }]}
                actions={(r) => (
                  <>
                    <Go quiet onClick={() => edit(r)}>
                      Edit
                    </Go>
                    <Go quiet onClick={() => setCheckFlag(pick(r, "key"))}>
                      Check for a person
                    </Go>
                    <TwoStep
                      label="Delete"
                      danger
                      sure="Yes, delete"
                      onYes={() =>
                        act.run(
                          `${B}/flags/${encodeURIComponent(pick(r, "key"))}`,
                          "DELETE",
                          undefined,
                          "Switch deleted.",
                        )
                      }
                    />
                  </>
                )}
              />
            )}
          </Loaded>
          <Notice msg={act.msg} err={act.err} />
        </div>
        <div className="space-y-4">
          <FormCard
            title={
              rows.some((r) => pick(r, "key") === key.trim())
                ? `Change “${key.trim()}”`
                : "New switch"
            }
            submit="Save switch"
            busy={act.busy}
            disabled={!keyOk || !pctOk || description.trim().length < 3}
            onSubmit={async () => {
              const ok = await act.run(
                `${B}/flags`,
                "POST",
                {
                  key: key.trim(),
                  description: description.trim(),
                  enabled,
                  percent: pctN,
                  roles,
                  userIds: people,
                },
                "Switch saved.",
              );
              if (ok) {
                setKey("");
                setDescription("");
                setPercent("0");
                setRoles([]);
                setPeople([]);
              }
            }}
          >
            <Field
              label="Name"
              value={key}
              onChange={setKey}
              required
              max={60}
              hint="Lower-case letters, numbers, dots and dashes, such as new.gradebook"
            />
            <Field
              label="What it does"
              value={description}
              onChange={setDescription}
              required
              max={200}
              area
              rows={2}
            />
            <Toggle label="Switched on" on={enabled} onChange={setEnabled} />
            <NumberField
              label="Roll out to"
              value={percent}
              onChange={setPercent}
              min={0}
              max={100}
              suffix="% of people"
              hint="0 for nobody, 100 for everybody. People are picked the same way each time."
            />
            <div className="flex flex-wrap gap-1" role="group" aria-label="Quick roll-out amounts">
              {[0, 10, 25, 50, 100].map((n) => (
                <Chip key={n} on={pctN === n} onClick={() => setPercent(String(n))}>
                  {n}%
                </Chip>
              ))}
            </div>
            <TickGroup
              legend="Always on for these roles"
              options={ROLES}
              value={roles}
              onChange={setRoles}
              columns={1}
            />
            <div>
              <PersonPicker
                labelText="Always on for these people"
                value={pick1}
                onChange={setPick1}
                people={dir.people}
                ok={dir.ok}
              />
              <Go quiet onClick={addPerson} disabled={!pick1}>
                Add person
              </Go>
              {people.length > 0 && (
                <ul className="mt-2 flex flex-wrap gap-1">
                  {people.map((p) => (
                    <li
                      key={p}
                      className="flex items-center gap-1 border border-line bg-white px-2 py-1 text-xs"
                    >
                      {label(p)}
                      <button
                        type="button"
                        aria-label={`Remove ${label(p)}`}
                        className="text-red-700"
                        onClick={() => setPeople(people.filter((x) => x !== p))}
                      >
                        ×
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </FormCard>
          <FormCard
            title="Is it on for this person?"
            submit="Check"
            busy={ex.busy}
            err={ex.err}
            disabled={!checkFlag || !checkWho}
            onSubmit={() =>
              ex.call(
                `${B}/flags/${encodeURIComponent(checkFlag)}/explain?userId=${encodeURIComponent(checkWho)}`,
              )
            }
          >
            <Field label="Switch" value={checkFlag} onChange={setCheckFlag} />
            <PersonPicker
              labelText="Person"
              value={checkWho}
              onChange={setCheckWho}
              people={dir.people}
              ok={dir.ok}
            />
            {ex.data && (
              <Banner tone={bool(ex.data.on) ? "ok" : "neutral"}>
                {bool(ex.data.on)
                  ? "Yes, it is on for this person."
                  : "No, it is off for this person."}{" "}
                {ex.data.flag ? reach(rec(ex.data.flag)) : "That switch does not exist yet."}
              </Banner>
            )}
          </FormCard>
        </div>
      </div>
    </div>
  );
}

/* ---------- limits and policies ---------- */
type Pol = {
  key: string;
  label: string;
  type: string;
  def: number | boolean;
  value: number | boolean;
  custom: boolean;
};
const GROUPS: { id: string; title: string; match: (k: string) => boolean }[] = [
  {
    id: "assess",
    title: "Assessments and marks",
    match: (k) => /^(quiz|pass|assessment|late)\./.test(k),
  },
  {
    id: "attend",
    title: "Attendance and reading",
    match: (k) => /^(attendance|reading)\./.test(k),
  },
  { id: "appeals", title: "Appeals and records", match: (k) => /^(grade|appeal)\./.test(k) },
  { id: "lists", title: "Lists and pages", match: (k) => /^list\./.test(k) },
];

function PolicyRow({
  p,
  onSave,
  onReset,
  busy,
}: {
  p: Pol;
  onSave: (key: string, v: number | boolean, note: string) => void;
  onReset: (key: string) => void;
  busy: boolean;
}) {
  const [v, setV] = useState(String(p.value));
  const [note, setNote] = useState("");
  const [seen, setSeen] = useState(String(p.value));
  if (seen !== String(p.value)) {
    setSeen(String(p.value));
    setV(String(p.value));
  }
  const isBool = p.type === "bool";
  const unit = p.type === "pct" ? "%" : "";
  const n = Number(v);
  const bad =
    !isBool &&
    (!Number.isInteger(n) || v.trim() === "" || (p.type === "pct" && (n < 0 || n > 100)));
  const changed = String(p.value) !== v;
  return (
    <li className="border border-line bg-white p-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-medium">{p.label}</p>
          <p className="text-xs text-ink/60">
            Standard: {isBool ? (p.def ? "on" : "off") : `${String(p.def)}${unit}`} ·{" "}
            <code>{p.key}</code>
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          {isBool ? (
            <Toggle
              label={v === "true" ? "On" : "Off"}
              on={v === "true"}
              onChange={(x) => setV(String(x))}
            />
          ) : (
            <div className="w-28">
              <NumberField label="Value" value={v} onChange={setV} suffix={unit} />
            </div>
          )}
          {changed && (
            <input
              className="input w-48"
              aria-label={`Note for ${p.label}`}
              placeholder="Why (optional)"
              value={note}
              maxLength={300}
              onChange={(e) => setNote(e.target.value)}
            />
          )}
          <Go
            onClick={() => onSave(p.key, isBool ? v === "true" : n, note)}
            busy={busy}
            disabled={!changed || bad}
          >
            Save
          </Go>
          {p.custom && (
            <TwoStep label="Back to standard" sure="Yes, reset" onYes={() => onReset(p.key)} />
          )}
        </div>
      </div>
      {bad && (
        <p className="mt-1 text-xs text-red-700">
          Use a whole number{p.type === "pct" ? " from 0 to 100" : ""}.
        </p>
      )}
    </li>
  );
}

function PoliciesPanel() {
  const q = useGet<unknown>(`${B}/policies`);
  const act = useAction(q.reload);
  const [only, setOnly] = useState(false);
  const pols = useMemo<Pol[]>(
    () =>
      listIn(q.data).map((r) => ({
        key: pick(r, "key"),
        label: pick(r, "label", "key"),
        type: pick(r, "type"),
        def: r.default as number | boolean,
        value: r.value as number | boolean,
        custom: bool(r.customised),
      })),
    [q.data],
  );
  const shown = pols.filter((p) => !only || p.custom);
  const grouped = GROUPS.map((g) => ({ ...g, items: shown.filter((p) => g.match(p.key)) }));
  const other = shown.filter((p) => !GROUPS.some((g) => g.match(p.key)));
  const save = (key: string, value: number | boolean, note: string) =>
    act.run(
      `${B}/policies`,
      "POST",
      { key, value, ...(note.trim() ? { note: note.trim() } : {}) },
      "Policy saved.",
    );
  const reset = (key: string) =>
    act.run(`${B}/policies/reset`, "POST", { key }, "Back to the standard value.");
  return (
    <div className="space-y-4">
      <FigureRow>
        <Figure label="Policies" value={pols.length} />
        <Figure
          label="Changed from standard"
          value={pols.filter((p) => p.custom).length}
          tone={pols.some((p) => p.custom) ? "warn" : "ok"}
        />
      </FigureRow>
      <Aside title="Before you change one">
        A change applies to everyone from now on. Work already marked is not re-marked. Each change
        is recorded under Setting changes, where it can be undone.
      </Aside>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} /> Show
        only the ones I changed
      </label>
      <Notice msg={act.msg} err={act.err} />
      <Loaded q={q}>
        {() => (
          <div className="space-y-5">
            {[...grouped, { id: "other", title: "Other", match: () => true, items: other }]
              .filter((g) => g.items.length)
              .map((g) => (
                <Block key={g.id} title={g.title}>
                  <ul className="space-y-2">
                    {g.items.map((p) => (
                      <PolicyRow key={p.key} p={p} onSave={save} onReset={reset} busy={act.busy} />
                    ))}
                  </ul>
                </Block>
              ))}
            {shown.length === 0 && (
              <p className="text-sm text-ink/60">
                {only
                  ? "Nothing has been changed from the standard values."
                  : "No policies were returned."}
              </p>
            )}
          </div>
        )}
      </Loaded>
      <Hint>
        <State tone="neutral">Standard values keep the college on the national defaults.</State>
      </Hint>
    </div>
  );
}

export default function PlatformSwitches() {
  const [part, setPart] = useState("flags");
  return (
    <div className="space-y-4">
      <div className="flex gap-2" role="group" aria-label="Switches or policies">
        <Chip on={part === "flags"} onClick={() => setPart("flags")}>
          Feature switches
        </Chip>
        <Chip on={part === "pol"} onClick={() => setPart("pol")}>
          Limits and policies
        </Chip>
      </div>
      {part === "flags" ? <FlagsPanel /> : <PoliciesPanel />}
    </div>
  );
}
