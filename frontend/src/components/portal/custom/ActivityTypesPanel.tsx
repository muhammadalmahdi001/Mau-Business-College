// A60 EXTN009 — custom learning activity types: define what a new kind of activity collects (text, numbers, choices, files), how it is scored, test an entry against it, and retire it.
// Real routes (under /registry-extn44): GET|POST /activity-types, POST /activity-types/:key/validate, DELETE /activity-types/:key.
import { useState } from "react";
import { Loaded, Notice, useAction, useGet } from "../ui51";
import { Figure, FigureRow, TwoStep, useCall } from "../ui56";
import { Field } from "../ui56";
import { Banner, Hint, Toggle, asArr, bool, str, type Rec } from "../ui57";
import { Go, ItemList, Panel, pick } from "../ui59";
import { Aside, FormCard, RowGrid, Select, listIn } from "../ui60";

const B = "/registry-extn44";
const FIELD_TYPES = [
  { id: "text", label: "Text" },
  { id: "number", label: "Number" },
  { id: "choice", label: "A choice" },
  { id: "boolean", label: "Yes or no" },
  { id: "file", label: "A file" },
];
const SCORING = [
  { id: "none", label: "Not scored" },
  { id: "manual", label: "Scored by the trainer" },
  { id: "auto", label: "Scored automatically" },
];
const typeWord = (t: string) => FIELD_TYPES.find((x) => x.id === t)?.label ?? t;

function Tester({ type }: { type: Rec }) {
  const call = useCall<Rec>();
  const fields = asArr<Rec>(type, "fields");
  const [vals, setVals] = useState<Record<string, string>>({});
  const data: Record<string, unknown> = {};
  for (const f of fields) {
    const k = str(f.key);
    const raw = vals[k];
    if (raw === undefined || raw === "") continue;
    data[k] =
      str(f.type) === "number" ? Number(raw) : str(f.type) === "boolean" ? raw === "true" : raw;
  }
  return (
    <div className="space-y-2 border-t border-line pt-3">
      <p className="text-sm font-medium">Try an entry</p>
      {fields.map((f) => {
        const k = str(f.key);
        const t = str(f.type);
        return t === "boolean" ? (
          <Toggle
            key={k}
            label={str(f.label, k)}
            on={vals[k] === "true"}
            onChange={(v) => setVals({ ...vals, [k]: String(v) })}
          />
        ) : t === "choice" ? (
          <Select
            key={k}
            label={str(f.label, k)}
            value={vals[k] ?? ""}
            onChange={(v) => setVals({ ...vals, [k]: v })}
            none="Choose…"
            options={asArr<string>(f, "options").map((o) => ({ id: String(o), label: String(o) }))}
          />
        ) : (
          <Field
            key={k}
            label={`${str(f.label, k)}${bool(f.required) ? " *" : ""}`}
            type={t === "number" ? "number" : "text"}
            value={vals[k] ?? ""}
            onChange={(v) => setVals({ ...vals, [k]: v })}
          />
        );
      })}
      <Go
        quiet
        busy={call.busy}
        onClick={() =>
          call.call(
            `${B}/activity-types/${encodeURIComponent(pick(type, "key"))}/validate`,
            "POST",
            { data },
          )
        }
      >
        Check the entry
      </Go>
      {call.err && <Banner tone="danger">{call.err}</Banner>}
      {call.data &&
        (bool(call.data.valid) ? (
          <Banner tone="ok">That entry is valid.</Banner>
        ) : (
          <Banner tone="warn" title="Problems with the entry">
            <ul className="list-disc pl-5">
              {asArr<string>(call.data, "problems").map((p, i) => (
                <li key={i}>{p}</li>
              ))}
            </ul>
          </Banner>
        ))}
    </div>
  );
}

export default function ActivityTypesPanel() {
  const q = useGet<unknown>(`${B}/activity-types`);
  const act = useAction(q.reload);
  const [open, setOpen] = useState("");
  const [key, setKey] = useState("");
  const [label, setLabel] = useState("");
  const [scoring, setScoring] = useState("none");
  const [fields, setFields] = useState<Record<string, string>[]>([
    { key: "answer", label: "Answer", type: "text", required: "true", options: "" },
  ]);
  const rows = listIn(q.data);
  const problems: string[] = [];
  if (!/^[a-z][a-z0-9_]{2,30}$/.test(key.trim()))
    problems.push("The key needs 3 to 31 lower-case letters, digits or underscores.");
  if (label.trim().length < 3) problems.push("Give the type a label.");
  if (!fields.length) problems.push("Add at least one field.");
  const seen = new Set<string>();
  for (const f of fields) {
    const k = (f.key ?? "").trim();
    if (!/^[a-z][a-z0-9_]{0,30}$/.test(k))
      problems.push(`Field name “${k}” should be lower-case letters, digits or underscores.`);
    if (seen.has(k)) problems.push(`The field “${k}” appears twice.`);
    seen.add(k);
    if (f.type === "choice" && !(f.options ?? "").split(",").some((x) => x.trim()))
      problems.push(`“${k}” is a choice and needs options.`);
  }
  return (
    <div className="space-y-4">
      <FigureRow>
        <Figure label="Activity types" value={rows.length} />
        <Figure label="Scored" value={rows.filter((r) => pick(r, "scoring") !== "none").length} />
      </FigureRow>
      <div className="grid gap-4 lg:grid-cols-[1.3fr_1fr]">
        <Loaded q={q}>
          {() => (
            <ItemList
              rows={rows}
              empty="No custom activity types yet."
              title={(r) => pick(r, "label")}
              meta={(r) => [
                { k: "Key", v: pick(r, "key") },
                {
                  k: "Scoring",
                  v: SCORING.find((s) => s.id === pick(r, "scoring"))?.label ?? pick(r, "scoring"),
                },
                { k: "Fields", v: asArr(r, "fields").length },
              ]}
              body={(r) => (
                <div className="space-y-2">
                  <ul className="flex flex-wrap gap-1">
                    {asArr<Rec>(r, "fields").map((f) => (
                      <li
                        key={str(f.key)}
                        className="border border-line bg-white px-2 py-0.5 text-xs"
                      >
                        {str(f.label, str(f.key))} · {typeWord(str(f.type))}
                        {bool(f.required) ? " · needed" : ""}
                      </li>
                    ))}
                  </ul>
                  {open === pick(r, "key") && <Tester type={r} />}
                </div>
              )}
              actions={(r) => (
                <>
                  <Go quiet onClick={() => setOpen(open === pick(r, "key") ? "" : pick(r, "key"))}>
                    {open === pick(r, "key") ? "Close test" : "Test an entry"}
                  </Go>
                  <TwoStep
                    label="Retire"
                    danger
                    sure="Yes, retire"
                    onYes={() =>
                      act.run(
                        `${B}/activity-types/${encodeURIComponent(pick(r, "key"))}`,
                        "DELETE",
                        undefined,
                        "Activity type retired.",
                      )
                    }
                  />
                </>
              )}
            />
          )}
        </Loaded>
        <div className="space-y-3">
          <FormCard
            title="Define an activity type"
            submit="Save type"
            busy={act.busy}
            disabled={problems.length > 0}
            msg={act.msg}
            err={act.err}
            onSubmit={async () => {
              const ok = await act.run(
                `${B}/activity-types`,
                "POST",
                {
                  key: key.trim(),
                  label: label.trim(),
                  scoring,
                  fields: fields.map((f) => ({
                    key: f.key.trim(),
                    label: (f.label ?? "").trim() || f.key.trim(),
                    type: f.type || "text",
                    required: f.required === "true",
                    ...(f.type === "choice"
                      ? {
                          options: f.options
                            .split(",")
                            .map((x) => x.trim())
                            .filter(Boolean),
                        }
                      : {}),
                  })),
                },
                "Activity type saved.",
              );
              if (ok) {
                setKey("");
                setLabel("");
              }
            }}
          >
            <Field
              label="Key"
              value={key}
              onChange={setKey}
              required
              max={31}
              hint="For example field_visit."
            />
            <Field
              label="Label"
              value={label}
              onChange={setLabel}
              required
              max={80}
              hint="What trainers will see, such as Field visit report."
            />
            <Select label="Scoring" value={scoring} onChange={setScoring} options={SCORING} />
            <RowGrid
              label="What it collects"
              columns={[
                { key: "key", head: "Field name", placeholder: "site" },
                { key: "label", head: "Label", placeholder: "Site visited" },
                { key: "type", head: "Kind", type: "select", options: FIELD_TYPES },
                { key: "options", head: "Choices", placeholder: "a, b, c" },
                { key: "required", head: "Needed", type: "tick" },
              ]}
              rows={fields}
              onChange={setFields}
              blank={{ key: "", label: "", type: "text", required: "false", options: "" }}
              max={20}
              addLabel="Add a field"
            />
            {problems.length > 0 && <Hint>{problems[0]}</Hint>}
          </FormCard>
          <Panel title="Good to know">
            <Aside>
              Retiring a type hides it from new activities. Work already done with it stays.
            </Aside>
            <Notice msg={act.msg} err={act.err} />
          </Panel>
        </div>
      </div>
    </div>
  );
}
