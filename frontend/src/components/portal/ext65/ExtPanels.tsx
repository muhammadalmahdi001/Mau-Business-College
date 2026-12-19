// A65 EXT — Extension upgrades, record fields, effective settings and tables. Real routes (under /registry-extn44): GET /extensions, POST /extensions/:id/upgrade, GET /hooks, GET /permissions/catalogue,
// GET /meta-fields/:entity, GET|PUT /meta/:entity/:entityId, GET /policies/effective, GET /policies/:id/effective, GET /policies/definitions, GET /audit/table, GET /reports, GET /reports/:id/table.
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, StatusPill, downloadFrom } from "../ui56";
import { Banner, Empty, Segmented, asArr, bool, rec, str, type Rec } from "../ui57";
import { Go } from "../ui59";
import { FormCard, Select, TickGroup } from "../ui60";
import { Choose1, FactList, nice, useCourseList, useUnitOptions } from "../ui61";
import { Section } from "../ui62";
import { StudentFinder } from "../enr64/enrShared";
import type { StudentRow } from "../enr64/enrShared";
import { useProgrammes } from "../cmp64/MapPanels";
import { X5 } from "./extRoutes";

const rowsOf = (d: unknown, ...k: string[]): Rec[] =>
  Array.isArray(d) ? (d as Rec[]) : asArr<Rec>(d, ...k);
const Status = ({ act }: { act: { msg: string; err: string } }) => (
  <>
    {act.msg && (
      <p role="status" className="text-sm text-green-800">
        {act.msg}
      </p>
    )}
    {act.err && (
      <p role="alert" className="text-sm text-red-700">
        {act.err}
      </p>
    )}
  </>
);
const semver = /^\d+\.\d+\.\d+$/;
const cmp = (a: string, b: string) => {
  const x = a.split(".").map(Number),
    y = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
  return 0;
};

export function UpgradePanel() {
  const [n, setN] = useState(0);
  const list = useGet<unknown>(X5.getExtensions, [n]);
  const hooks = useGet<unknown>(X5.getHooks);
  const perms = useGet<unknown>(X5.getPermissionsCatalogue);
  const act = useAction(() => setN((x) => x + 1));
  const exts = rowsOf(list.data, "items", "extensions");
  const [key, setKey] = useState("");
  const cur = exts.find((e) => str(e.key) === key);
  const man = rec(cur?.manifest);
  const [loadedKey, setLoadedKey] = useState("");
  const [f, setF] = useState({
    version: "",
    description: "",
    hooks: [] as string[],
    permissions: [] as string[],
    network: "",
  });
  if (cur && loadedKey !== key) {
    setLoadedKey(key);
    setF({
      version: str(man.version),
      description: str(man.description),
      hooks: asArr<string>(man.hooks),
      permissions: asArr<string>(man.permissions),
      network: asArr<string>(man.network).join("\n"),
    });
  }
  const hookIds = (
    Array.isArray(hooks.data) ? (hooks.data as unknown[]) : asArr<unknown>(rec(hooks.data).hooks)
  ).map((h) => (typeof h === "string" ? h : str(rec(h).hook ?? rec(h).key ?? rec(h).name)));
  const permIds = rowsOf(perms.data).map((p) => str(p.permission));
  const net = f.network
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);
  const problem = !cur
    ? "Choose the extension."
    : !semver.test(f.version)
      ? "The version looks like 1.2.3."
      : cmp(f.version, str(man.version)) <= 0
        ? `The new version must be higher than ${str(man.version)}.`
        : net.some((u) => !/^https:\/\/[\w.-]+(\/\S*)?$/.test(u))
          ? "Each network address must start with https://."
          : "";
  return (
    <div className="space-y-4">
      <Status act={act} />
      <Banner tone="warn">
        An upgrade replaces the extension’s manifest. If it asks for new permissions, an
        administrator must approve them again before it works.
      </Banner>
      <Loaded q={list}>
        {() => (
          <Choose1
            label="Extension"
            value={key}
            onChange={(v) => {
              setKey(v);
              setLoadedKey("");
            }}
            options={exts.map((e) => ({
              id: str(e.key),
              label: `${str(e.name)} (version ${str(rec(e.manifest).version)})`,
            }))}
            none="Choose an extension…"
            wide
          />
        )}
      </Loaded>
      {cur && (
        <FormCard
          title={`Upgrade ${str(cur.name)}`}
          submit="Upgrade"
          busy={act.busy}
          disabled={!!problem}
          onSubmit={async () => {
            await act.run(
              X5.postExtensionsUpgrade(key),
              "POST",
              {
                key,
                name: str(man.name ?? cur.name),
                version: f.version,
                description: f.description.trim() || undefined,
                author: str(man.author) || undefined,
                hooks: f.hooks,
                permissions: f.permissions,
                config: man.config,
                requires: man.requires,
                network: net.length ? net : undefined,
                entry: str(man.entry) || undefined,
              },
              "Extension upgraded.",
            );
          }}
        >
          {problem && <p className="text-xs text-ink/60">Upgrading is off because: {problem}</p>}
          <Field
            label="New version"
            value={f.version}
            onChange={(v) => setF({ ...f, version: v })}
            hint="For example 1.3.0"
          />
          <Field
            label="What changed"
            value={f.description}
            onChange={(v) => setF({ ...f, description: v })}
            area
            max={500}
          />
          <TickGroup
            legend="Moments it listens to"
            value={f.hooks}
            onChange={(v) => setF({ ...f, hooks: v })}
            options={hookIds.map((h) => ({ id: h, label: nice(h) }))}
          />
          <TickGroup
            legend="What it may do"
            value={f.permissions}
            onChange={(v) => setF({ ...f, permissions: v })}
            options={permIds.map((p) => ({ id: p, label: nice(p) }))}
          />
          <Field
            label="Websites it may contact (one per line)"
            value={f.network}
            onChange={(v) => setF({ ...f, network: v })}
            area
          />
        </FormCard>
      )}
    </div>
  );
}

export function RecordFieldsPanel() {
  const [entity, setEntity] = useState("course");
  const courses = useCourseList();
  const units = useUnitOptions();
  const [course, setCourse] = useState("");
  const [stu, setStu] = useState<StudentRow | null>(null);
  const [resource, setResource] = useState("");
  const targetId =
    entity === "course"
      ? course
      : entity === "learner"
        ? (stu?.id ?? "")
        : entity === "lesson"
          ? resource
          : resource;
  const [n, setN] = useState(0);
  const defs = useGet<unknown>(X5.getMetaFields(entity), [entity]);
  const vals = useGet<unknown>(targetId ? X5.getMeta(entity, targetId) : null, [
    entity,
    targetId,
    n,
  ]);
  const act = useAction(() => setN((x) => x + 1));
  const fields = rowsOf(defs.data, "items", "fields");
  const [draft, setDraft] = useState<Record<string, unknown>>({});
  const [loaded, setLoaded] = useState("");
  const sig = `${entity}:${targetId}:${n}`;
  if (vals.data && loaded !== sig) {
    setLoaded(sig);
    setDraft({ ...rec(rec(vals.data).values ?? vals.data) });
  }
  const missing = fields
    .filter(
      (fd) => bool(fd.required) && (draft[str(fd.key)] === undefined || draft[str(fd.key)] === ""),
    )
    .map((fd) => str(fd.label));
  return (
    <div className="space-y-4">
      <Status act={act} />
      <Segmented
        name="ext-entity"
        value={entity}
        onChange={(v) => {
          setEntity(v);
          setDraft({});
          setLoaded("");
        }}
        options={[
          { id: "course", label: "Course" },
          { id: "learner", label: "Learner" },
          { id: "lesson", label: "Lesson" },
          { id: "resource", label: "Resource" },
        ]}
      />
      {entity === "course" && (
        <Choose1
          label="Course"
          value={course}
          onChange={setCourse}
          options={courses.options}
          none="Choose a course…"
          wide
        />
      )}
      {entity === "learner" && <StudentFinder value={stu} onChange={setStu} />}
      {(entity === "lesson" || entity === "resource") && (
        <Choose1
          label={
            entity === "lesson" ? "Unit the lesson belongs to" : "Unit the resource belongs to"
          }
          value={resource}
          onChange={setResource}
          options={units.options}
          none="Choose a unit…"
          wide
        />
      )}
      <Loaded q={defs}>
        {() =>
          fields.length === 0 ? (
            <Empty>No extra fields are set up for this kind of record.</Empty>
          ) : !targetId ? (
            <Empty>Choose the record to fill in.</Empty>
          ) : (
            <FormCard
              title="Extra details"
              submit="Save details"
              busy={act.busy}
              disabled={missing.length > 0}
              onSubmit={async () => {
                await act.run(
                  X5.putMeta(entity, targetId),
                  "PUT",
                  { values: draft },
                  "Details saved.",
                );
              }}
            >
              {missing.length > 0 && (
                <p className="text-xs text-ink/60">
                  Saving is off because these are required: {missing.join(", ")}.
                </p>
              )}
              {fields.map((fd) => {
                const k = str(fd.key),
                  t = str(fd.type),
                  v = draft[k];
                const set = (x: unknown) => setDraft({ ...draft, [k]: x });
                const label = `${str(fd.label)}${bool(fd.required) ? " (required)" : ""}`;
                return t === "boolean" ? (
                  <label key={k} className="flex min-h-[44px] items-center gap-2 text-sm">
                    <input type="checkbox" checked={!!v} onChange={(e) => set(e.target.checked)} />{" "}
                    {label}
                  </label>
                ) : t === "choice" ? (
                  <Select
                    key={k}
                    label={label}
                    value={str(v)}
                    onChange={set}
                    options={asArr<string>(fd.options).map((o) => ({ id: o, label: o }))}
                    none="Choose…"
                  />
                ) : t === "number" ? (
                  <Field
                    key={k}
                    label={label}
                    type="number"
                    value={str(v)}
                    onChange={(x) => set(x === "" ? "" : Number(x))}
                  />
                ) : (
                  <Field
                    key={k}
                    label={label}
                    type={t === "date" ? "date" : "text"}
                    value={str(v)}
                    onChange={set}
                  />
                );
              })}
            </FormCard>
          )
        }
      </Loaded>
    </div>
  );
}

export function EffectivePoliciesPanel() {
  const progs = useProgrammes();
  const courses = useCourseList();
  const [prog, setProg] = useState("");
  const [course, setCourse] = useState("");
  const qs = [course && `courseId=${course}`, prog && `programmeId=${prog}`]
    .filter(Boolean)
    .join("&");
  const q = useGet<unknown>(`${X5.getPoliciesEffective}${qs ? `?${qs}` : ""}`, [qs]);
  const rows = rowsOf(q.data, "items", "policies");
  const [pick, setPick] = useState("");
  const one = useGet<unknown>(
    pick ? `${X5.getPoliciesEffectiveById(pick)}${qs ? `?${qs}` : ""}` : null,
    [pick, qs],
  );
  return (
    <div className="space-y-3">
      <Banner>
        Shows the setting that really applies. A course setting beats a programme setting, which
        beats the college default.
      </Banner>
      <div className="grid gap-2 sm:grid-cols-2">
        <Choose1
          label="Programme"
          value={prog}
          onChange={setProg}
          options={progs.options}
          none="College default"
        />
        <Choose1
          label="Course"
          value={course}
          onChange={setCourse}
          options={courses.options}
          none="No course"
        />
      </div>
      <Loaded q={q}>
        {() =>
          rows.length === 0 ? (
            <Empty>No policy setting is defined.</Empty>
          ) : (
            <ul className="space-y-1 text-sm">
              {rows.map((r) => (
                <li key={str(r.key ?? r.id)}>
                  <button
                    type="button"
                    aria-pressed={pick === str(r.key ?? r.id)}
                    className={`flex min-h-[44px] w-full flex-wrap items-center justify-between gap-2 rounded border px-3 text-left ${pick === str(r.key ?? r.id) ? "border-forest bg-cream" : "border-line bg-white"}`}
                    onClick={() => setPick(str(r.key ?? r.id))}
                  >
                    <span className="font-medium">{str(r.label ?? r.key)}</span>
                    <span className="text-xs">
                      <StatusPill status={nice(str(r.source ?? r.level ?? "default"))} />{" "}
                      {typeof r.value === "object"
                        ? JSON.stringify(r.value)
                        : str(r.value ?? r.effective)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
      {pick && (
        <Loaded q={one}>
          {() => <FactList data={one.data} title="Where this value comes from" />}
        </Loaded>
      )}
    </div>
  );
}

export function TablesPanel() {
  const reports = useGet<unknown>(X5.getReports);
  const [rid, setRid] = useState("");
  const [key, setKey] = useState("");
  const act = useAction();
  const rows = rowsOf(reports.data, "items", "reports");
  return (
    <div className="space-y-4">
      <Status act={act} />
      <Section title="Saved reports as a table">
        <Loaded q={reports}>
          {() =>
            rows.length === 0 ? (
              <Empty>No saved report.</Empty>
            ) : (
              <Choose1
                label="Report"
                value={rid}
                onChange={setRid}
                options={rows.map((r) => ({ id: str(r.id), label: str(r.name) }))}
                none="Choose a report…"
                wide
              />
            )
          }
        </Loaded>
        <div className="flex flex-wrap gap-2">
          <Go
            disabled={!rid}
            onClick={() => void downloadFrom(`${X5.getReportsTable(rid)}?format=csv`, "report")}
          >
            Download as a spreadsheet
          </Go>
          <Go
            quiet
            disabled={!rid}
            onClick={() =>
              void downloadFrom(`${X5.getReportsTable(rid)}?format=json`, "report-json")
            }
          >
            Download as JSON
          </Go>
        </div>
        {!rid && (
          <p className="text-xs text-ink/60">Downloads are off until you choose a report.</p>
        )}
      </Section>
      <Section title="Extension activity log as a table">
        <Field
          label="Only this extension (optional)"
          value={key}
          onChange={setKey}
          hint="Its key, for example attendance-sms"
        />
        <div className="flex flex-wrap gap-2">
          <Go
            onClick={() =>
              void downloadFrom(
                `${X5.getAuditTable}?format=csv${key.trim() ? `&key=${encodeURIComponent(key.trim())}` : ""}`,
                "extension-activity",
              )
            }
          >
            Download as a spreadsheet
          </Go>
        </div>
      </Section>
    </div>
  );
}
