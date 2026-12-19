// A62 ADM — accountability: accessibility compliance, delegating areas of work, and exporting configuration.
// Real routes (under /registry-adm39): GET /accessibility-compliance, GET /accessibility-compliance/open, POST /accessibility-compliance, POST /accessibility-compliance/:id/resolve,
// POST /accessibility-compliance/remind, GET /delegations, GET /delegations/mine, GET /delegations/areas, POST /delegations, POST /delegations/:id/revoke, POST /config-export.
import { useState } from "react";
import { Loaded, day, useAction, useGet, when } from "../ui51";
import { Check, Field, Meter } from "../ui56";
import {
  Banner,
  DateTimeField,
  Segmented,
  asArr,
  label as words,
  num,
  rec,
  str,
  type Rec,
} from "../ui57";
import { Go, ItemList } from "../ui59";
import { FormCard, Select, TickGroup } from "../ui60";
import { iso, saveText, useCourseList } from "../ui61";
import { PersonPicker, useDirectory } from "../ui58";
import { Section, Stat, Stats, useResult } from "../ui62";
import { TwoStep } from "../ui56";

const B = "/registry-adm39";
const AREAS = [
  "captions",
  "alt_text",
  "keyboard",
  "contrast",
  "screen_reader",
  "documents",
  "forms",
  "other",
];
const SEV = ["low", "medium", "high", "critical"];

export function A11yCompliancePanel() {
  const courses = useCourseList();
  const dir = useDirectory();
  const [course, setCourse] = useState("");
  const [sev, setSev] = useState("");
  const [n, setN] = useState(0);
  const sum = useGet<unknown>(`${B}/accessibility-compliance?courseId=${course}`, [course, n]);
  const open = useGet<unknown>(
    `${B}/accessibility-compliance/open?${[sev && `severity=${sev}`, course && `courseId=${course}`].filter(Boolean).join("&")}`,
    [course, sev, n],
  );
  const [f, setF] = useState({
    area: "captions",
    issue: "",
    severity: "medium",
    standard: "",
    courseId: "",
    ownerId: "",
    dueAt: "",
  });
  const [res, setRes] = useState("");
  const [note, setNote] = useState("");
  const act = useAction(() => setN((x) => x + 1));
  const remind = useAction();
  const s = rec(sum.data);
  const rows = asArr<Rec>(open.data);
  return (
    <div className="space-y-4">
      <Section
        title="Accessibility compliance"
        note="Every known barrier for learners with disabilities, who owns it and when it is due."
        action={
          <Select
            label="Course"
            value={course}
            onChange={setCourse}
            options={courses.options}
            none="All courses"
          />
        }
      >
        <Loaded q={sum}>
          {() => (
            <>
              <Stats>
                <Stat label="Open" value={num(s.open)} tone={num(s.open) ? "warn" : "ok"} />
                <Stat
                  label="Overdue"
                  value={num(s.overdue)}
                  tone={num(s.overdue) ? "danger" : "ok"}
                />
                <Stat label="Resolved" value={num(s.resolved)} tone="ok" />
                <Stat label="Total" value={num(s.total)} />
              </Stats>
              {num(s.total) > 0 && (
                <Meter
                  label={`${num(s.resolved)} of ${num(s.total)} barriers resolved`}
                  value={num(s.resolved)}
                  max={num(s.total)}
                />
              )}
            </>
          )}
        </Loaded>
        <div className="flex flex-wrap items-center gap-3">
          <TwoStep
            label="Remind owners of overdue items"
            sure="Yes, send reminders"
            onYes={() =>
              void remind.run(
                `${B}/accessibility-compliance/remind`,
                "POST",
                undefined,
                "Reminders sent.",
              )
            }
          />
          {remind.msg && (
            <span role="status" className="text-xs text-forest">
              {remind.msg}
            </span>
          )}
          {remind.err && (
            <span role="alert" className="text-xs text-red-700">
              {remind.err}
            </span>
          )}
        </div>
      </Section>
      <Section
        title="Open barriers"
        action={
          <Segmented
            name="Seriousness"
            value={sev}
            onChange={setSev}
            options={[{ id: "", label: "All" }, ...SEV.map((x) => ({ id: x, label: words(x) }))]}
          />
        }
      >
        <Field
          label="What was done (needed to resolve)"
          value={note}
          onChange={setNote}
          max={500}
        />
        <Loaded q={open}>
          {() => (
            <ItemList
              rows={rows}
              empty="No open barriers."
              title={(r) => str(r.issue)}
              status={(r) => str(r.severity)}
              tone={(r) =>
                str(r.severity) === "critical" || str(r.severity) === "high" ? "danger" : undefined
              }
              meta={(r) => [
                { k: "Area", v: words(str(r.area)) },
                { k: "Due", v: day(str(r.dueAt)) },
                { k: "Standard", v: str(r.standard) },
                { k: "Owner", v: dir.people.find((p) => p.id === str(r.ownerId))?.label ?? "" },
              ]}
              actions={(r) => (
                <span className="flex items-center gap-3">
                  {res === str(r.id) ? (
                    <>
                      <Go
                        busy={act.busy}
                        disabled={note.trim().length < 5}
                        onClick={() =>
                          void act
                            .run(
                              `${B}/accessibility-compliance/${str(r.id)}/resolve`,
                              "POST",
                              { note: note.trim() },
                              "Marked resolved.",
                            )
                            .then(() => {
                              setRes("");
                              setNote("");
                            })
                        }
                      >
                        Confirm resolved
                      </Go>
                      <button type="button" className="underline" onClick={() => setRes("")}>
                        Cancel
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="min-h-[44px] text-sm text-navy underline"
                      onClick={() => setRes(str(r.id))}
                    >
                      Resolve
                    </button>
                  )}
                </span>
              )}
            />
          )}
        </Loaded>
        {act.msg && (
          <p role="status" className="text-sm text-forest">
            {act.msg}
          </p>
        )}
        {act.err && (
          <p role="alert" className="text-sm text-red-700">
            {act.err}
          </p>
        )}
      </Section>
      <FormCard
        title="Log a barrier"
        note="If you leave the due date empty it is set from how serious the barrier is: 7 days for critical, 14 for high, 30 for medium, 90 for low."
        submit="Log it"
        busy={act.busy}
        disabled={f.issue.trim().length < 10}
        onSubmit={async () => {
          if (
            await act.run(
              `${B}/accessibility-compliance`,
              "POST",
              {
                area: f.area,
                issue: f.issue.trim(),
                severity: f.severity,
                ...(f.courseId ? { courseId: f.courseId } : {}),
                ...(f.ownerId ? { ownerId: f.ownerId } : {}),
                ...(f.dueAt ? { dueAt: iso(f.dueAt) } : {}),
                ...(f.standard.trim() ? { standard: f.standard.trim() } : {}),
              },
              "Barrier logged.",
            )
          )
            setF({ ...f, issue: "", standard: "", dueAt: "" });
        }}
      >
        <div className="grid gap-3 sm:grid-cols-3">
          <Select
            label="Area"
            value={f.area}
            onChange={(v) => setF({ ...f, area: v })}
            options={AREAS.map((a) => ({ id: a, label: words(a) }))}
          />
          <Select
            label="How serious"
            value={f.severity}
            onChange={(v) => setF({ ...f, severity: v })}
            options={SEV.map((a) => ({ id: a, label: words(a) }))}
          />
          <Select
            label="Course (optional)"
            value={f.courseId}
            onChange={(v) => setF({ ...f, courseId: v })}
            options={courses.options}
            none="Not about one course"
          />
        </div>
        <Field
          label="What is the barrier?"
          area
          rows={3}
          value={f.issue}
          onChange={(v) => setF({ ...f, issue: v })}
          max={1000}
          hint="At least 10 characters."
        />
        <PersonPicker
          labelText="Who will fix it (default: you)"
          value={f.ownerId}
          onChange={(v) => setF({ ...f, ownerId: v })}
          people={dir.people}
          ok={dir.ok}
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <DateTimeField
            label="Due (optional)"
            value={f.dueAt}
            onChange={(v) => setF({ ...f, dueAt: v })}
          />
          <Field
            label="Standard (optional)"
            value={f.standard}
            onChange={(v) => setF({ ...f, standard: v })}
            max={80}
            hint="For example WCAG 2.1 AA"
          />
        </div>
      </FormCard>
    </div>
  );
}

export function DelegationPanel() {
  const dir = useDirectory();
  const [n, setN] = useState(0);
  const all = useGet<unknown>(`${B}/delegations`, [n]);
  const mine = useGet<unknown>(`${B}/delegations/mine`, [n]);
  const areas = useGet<unknown>(`${B}/delegations/areas`);
  const [who, setWho] = useState("");
  const [area, setArea] = useState("");
  const [until, setUntil] = useState("");
  const [why, setWhy] = useState("");
  const act = useAction(() => setN((x) => x + 1));
  const name = (id: string) => dir.people.find((p) => p.id === id)?.label ?? id;
  const list = asArr<string>(areas.data).map((a) => ({ id: str(a), label: words(str(a)) }));
  const past = until && new Date(until).getTime() <= Date.now();
  const show = (rows: Rec[], revoke: boolean) => (
    <ItemList
      rows={rows}
      empty="No delegations."
      title={(r) => `${words(str(r.area))} → ${name(str(r.delegateId))}`}
      status={(r) => (r.active === true ? "active" : r.revokedAt ? "revoked" : "ended")}
      meta={(r) => [
        { k: "Until", v: when(str(r.expiresAt)) },
        { k: "Why", v: str(r.reason) },
        { k: "Given by", v: name(str(r.delegatorId)) },
      ]}
      actions={(r) =>
        revoke && r.active === true ? (
          <TwoStep
            label="Revoke"
            danger
            sure="Yes, revoke"
            onYes={() =>
              void act.run(
                `${B}/delegations/${str(r.id)}/revoke`,
                "POST",
                undefined,
                "Delegation revoked.",
              )
            }
          />
        ) : null
      }
    />
  );
  return (
    <div className="space-y-4">
      <Section title="Delegated to me" note="Areas someone has handed to you for a limited time.">
        <Loaded q={mine}>{() => show(asArr<Rec>(mine.data), false)}</Loaded>
      </Section>
      <FormCard
        title="Hand an area of work to someone"
        note="They can act in that area until the end date, even if their role would not normally allow it. You can revoke at any time."
        submit="Delegate"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!who || !area || !until || !!past}
        onSubmit={async () => {
          if (
            await act.run(
              `${B}/delegations`,
              "POST",
              {
                delegateId: who,
                area,
                expiresAt: iso(until),
                ...(why.trim() ? { reason: why.trim() } : {}),
              },
              "Delegation created.",
            )
          ) {
            setWho("");
            setArea("");
            setUntil("");
            setWhy("");
          }
        }}
      >
        <PersonPicker
          labelText="Who"
          value={who}
          onChange={setWho}
          people={dir.people}
          ok={dir.ok}
        />
        <Select label="Area" value={area} onChange={setArea} options={list} none="Choose an area" />
        <DateTimeField label="Until" value={until} onChange={setUntil} />
        {past && <p className="text-xs text-red-700">The end must be in the future.</p>}
        <Field label="Why (optional)" value={why} onChange={setWhy} max={300} />
      </FormCard>
      <Section title="All delegations">
        <Loaded q={all}>{() => show(asArr<Rec>(all.data), true)}</Loaded>
      </Section>
    </div>
  );
}

const SECTIONS = [
  { id: "settings", label: "Settings", note: "System settings (secret-looking values are hidden)" },
  {
    id: "flags",
    label: "Feature flags",
    note: "Which flags exist and how far they are rolled out",
  },
  { id: "policies", label: "Learning policies", note: "Grading and learning rules" },
  { id: "locales", label: "Languages", note: "Languages offered" },
  { id: "categories", label: "Course categories", note: "The category tree" },
];

export function ConfigExportPanel() {
  const [pick, setPick] = useState<string[]>(["settings", "flags"]);
  const r = useResult<unknown>();
  const d = rec(r.data);
  return (
    <FormCard
      title="Export the configuration"
      note="Produces one file you can use to set up a second installation or keep as a record. Secrets are hidden and the file carries a checksum."
      submit="Build the export"
      busy={r.busy}
      err={r.err}
      disabled={!pick.length}
      onSubmit={() => void r.run(`${B}/config-export`, "POST", { sections: pick })}
    >
      <TickGroup
        legend="What to include"
        options={SECTIONS.map((s) => ({ id: s.id, label: s.label, note: s.note }))}
        value={pick}
        onChange={setPick}
        columns={1}
      />
      {r.data !== null && (
        <div className="space-y-2">
          <Banner tone="ok" title="The export is ready">
            {str(d.sha256 ?? d.checksum)
              ? `Checksum ${str(d.sha256 ?? d.checksum).slice(0, 16)}…`
              : "Save it to your device below."}
          </Banner>
          <Check
            label="I understand this file describes how the college is set up and must be kept private"
            checked={true}
            onChange={() => undefined}
            disabled
          />
          <Go
            quiet
            onClick={() =>
              saveText(
                `mau-config-${new Date().toISOString().slice(0, 10)}.json`,
                JSON.stringify(r.data, null, 2),
                "application/json",
              )
            }
          >
            Save to this device
          </Go>
        </div>
      )}
    </FormCard>
  );
}
