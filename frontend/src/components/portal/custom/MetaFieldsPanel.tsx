// A60 EXTN016 — custom fields: add your own labelled fields to courses, lessons, learners and resources, retire them, and fill them in for one course.
// Real routes (under /registry-extn44): POST /meta-fields, GET /meta-fields/:entity, DELETE /meta-fields/:entity/:key, GET|PUT /meta/:entity/:entityId.
import { useEffect, useState } from "react";
import { Loaded, Notice, useAction, useGet } from "../ui51";
import { Chip, Figure, FigureRow, TwoStep } from "../ui56";
import { Field } from "../ui56";
import { Pick } from "../ui52";
import { Hint, Toggle, asArr, bool, str, type Rec } from "../ui57";
import { Go, ItemList, idOf, pick } from "../ui59";
import { Aside, Block, FormCard, LineList, Select, listIn } from "../ui60";

const B = "/registry-extn44";
const ENTITIES = [
  { id: "course", label: "Courses" },
  { id: "lesson", label: "Lessons" },
  { id: "learner", label: "Learners" },
  { id: "resource", label: "Resources" },
];
const TYPES = [
  { id: "text", label: "Text" },
  { id: "number", label: "Number" },
  { id: "date", label: "Date" },
  { id: "choice", label: "A choice" },
  { id: "boolean", label: "Yes or no" },
  { id: "url", label: "A web address" },
];

function Values({ entityId }: { entityId: string }) {
  const q = useGet<unknown>(`${B}/meta/course/${encodeURIComponent(entityId)}`);
  const defs = useGet<unknown>(`${B}/meta-fields/course`);
  const act = useAction(q.reload);
  const [vals, setVals] = useState<Record<string, string>>({});
  const rows = listIn(q.data);
  useEffect(() => {
    const o: Record<string, string> = {};
    for (const r of rows)
      o[pick(r, "key")] = r.value === null || r.value === undefined ? "" : String(r.value);
    setVals(o);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q.data]);
  const optionsOf = (k: string) =>
    asArr<string>(listIn(defs.data).find((d) => pick(d, "key") === k) ?? {}, "options").map(String);
  const body: Record<string, unknown> = {};
  for (const r of rows) {
    const k = pick(r, "key");
    const v = vals[k] ?? "";
    if (v === "" && !bool(r.required)) continue;
    body[k] = str(r.type) === "number" ? Number(v) : str(r.type) === "boolean" ? v === "true" : v;
  }
  return (
    <Loaded q={q}>
      {() =>
        rows.length === 0 ? (
          <p className="text-sm text-ink/60">No custom fields are defined for courses.</p>
        ) : (
          <div className="space-y-3">
            {rows.map((r) => {
              const k = pick(r, "key");
              const label = `${pick(r, "label")}${bool(r.required) ? " *" : ""}`;
              const t = str(r.type);
              const set = (v: string) => setVals({ ...vals, [k]: v });
              return t === "boolean" ? (
                <Toggle
                  key={k}
                  label={label}
                  on={vals[k] === "true"}
                  onChange={(v) => set(String(v))}
                />
              ) : t === "choice" ? (
                <Select
                  key={k}
                  label={label}
                  value={vals[k] ?? ""}
                  onChange={set}
                  none="Choose…"
                  options={optionsOf(k).map((o) => ({ id: o, label: o }))}
                />
              ) : (
                <Field
                  key={k}
                  label={label}
                  type={
                    t === "number" ? "number" : t === "date" ? "date" : t === "url" ? "url" : "text"
                  }
                  value={vals[k] ?? ""}
                  onChange={set}
                />
              );
            })}
            <div className="flex items-center gap-3">
              <Go
                onClick={() =>
                  act.run(
                    `${B}/meta/course/${encodeURIComponent(entityId)}`,
                    "PUT",
                    { values: body },
                    "Saved.",
                  )
                }
                busy={act.busy}
              >
                Save values
              </Go>
              <Notice msg={act.msg} err={act.err} />
            </div>
          </div>
        )
      }
    </Loaded>
  );
}

export default function MetaFieldsPanel() {
  const [entity, setEntity] = useState("course");
  const q = useGet<unknown>(`${B}/meta-fields/${entity}`);
  const courses = useGet<unknown>("/courses?state=active");
  const act = useAction(q.reload);
  const [course, setCourse] = useState("");
  const [key, setKey] = useState("");
  const [label, setLabel] = useState("");
  const [type, setType] = useState("text");
  const [options, setOptions] = useState<string[]>([]);
  const [required, setRequired] = useState(false);
  const rows = listIn(q.data);
  const keyOk = /^[a-z][a-z0-9_]{1,30}$/.test(key.trim());
  const choiceOk = type !== "choice" || options.some((o) => o.trim());
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Fields for">
        {ENTITIES.map((e) => (
          <Chip key={e.id} on={entity === e.id} onClick={() => setEntity(e.id)}>
            {e.label}
          </Chip>
        ))}
      </div>
      <FigureRow>
        <Figure label="Custom fields here" value={rows.length} />
        <Figure label="Required" value={rows.filter((r) => bool(r.required)).length} />
      </FigureRow>
      <div className="grid gap-4 lg:grid-cols-[1.3fr_1fr]">
        <Block title="Fields">
          <Loaded q={q}>
            {() => (
              <ItemList
                rows={rows}
                empty="No custom fields yet."
                title={(r) => pick(r, "label")}
                status={(r) => (bool(r.required) ? "required" : "")}
                meta={(r) => [
                  { k: "Name", v: pick(r, "key") },
                  {
                    k: "Kind",
                    v: TYPES.find((t) => t.id === pick(r, "type"))?.label ?? pick(r, "type"),
                  },
                  ...(asArr(r, "options").length
                    ? [{ k: "Choices", v: asArr<string>(r, "options").join(", ") }]
                    : []),
                ]}
                actions={(r) => (
                  <TwoStep
                    label="Retire"
                    danger
                    sure="Yes, retire"
                    onYes={() =>
                      act.run(
                        `${B}/meta-fields/${entity}/${encodeURIComponent(pick(r, "key"))}`,
                        "DELETE",
                        undefined,
                        "Field retired.",
                      )
                    }
                  />
                )}
              />
            )}
          </Loaded>
          <Notice msg={act.msg} err={act.err} />
          {entity === "course" && (
            <div className="space-y-2 border-t border-line pt-3">
              <p className="text-sm font-medium">Fill in for a course</p>
              <Pick
                label="Course"
                value={course}
                onChange={setCourse}
                options={asArr<Rec>(courses.data, "items", "courses").map((c) => ({
                  id: idOf(c),
                  label: pick(c, "title"),
                }))}
                none="Choose a course…"
              />
              {course && <Values entityId={course} />}
            </div>
          )}
          {entity !== "course" && (
            <Hint>
              Values for{" "}
              {entity === "learner" ? "learners" : entity === "lesson" ? "lessons" : "resources"}{" "}
              are filled in on their own pages.
            </Hint>
          )}
        </Block>
        <FormCard
          title="Add a field"
          submit="Add field"
          busy={act.busy}
          disabled={!keyOk || label.trim().length < 2 || !choiceOk}
          onSubmit={async () => {
            const ok = await act.run(
              `${B}/meta-fields`,
              "POST",
              {
                entity,
                key: key.trim(),
                label: label.trim(),
                type,
                required,
                ...(type === "choice"
                  ? { options: options.map((o) => o.trim()).filter(Boolean) }
                  : {}),
              },
              "Field added.",
            );
            if (ok) {
              setKey("");
              setLabel("");
              setOptions([]);
            }
          }}
        >
          <Field
            label="Name"
            value={key}
            onChange={setKey}
            required
            max={31}
            hint="Lower-case letters, digits and underscores, such as funding_source."
          />
          <Field
            label="Label"
            value={label}
            onChange={setLabel}
            required
            max={80}
            hint="What people see."
          />
          <Select label="Kind" value={type} onChange={setType} options={TYPES} />
          {type === "choice" && (
            <LineList
              label="Choices"
              items={options}
              onChange={setOptions}
              max={30}
              addLabel="Add a choice"
            />
          )}
          <Toggle label="Must be filled in" on={required} onChange={setRequired} />
          <Aside>Retiring a field hides it. Values already saved are kept.</Aside>
        </FormCard>
      </div>
    </div>
  );
}
