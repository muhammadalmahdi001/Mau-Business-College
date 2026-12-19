// A59 REG017–REG030 — compliance evidence and coverage: security and accessibility test records, access-control snapshots that a person attests to, which system features answer which requirement,
// which courses are mapped to requirements, and whether the retention rules the college keeps match what the requirements ask for.
// Real routes: GET /compliance, GET /courses, and under /registry-reg37: GET|POST /evidence/security, GET /evidence/security/overdue, GET|POST /evidence/accessibility,
// POST|GET /evidence/access-control, POST /evidence/:id/attest, GET /features/search, GET|POST /requirements/:id/features, DELETE /feature-mappings/:id, GET /feature-coverage,
// GET /course-coverage, POST /courses/bulk-map, GET /courses/:id/card, POST /requirements/:id/retention, DELETE /retention-links/:id, GET /retention-check.
import { useMemo, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection } from "../../components/portal/Primitives";
import { Loaded, Notice, TabPanel, Tabs, useAction, useGet } from "../../components/portal/ui51";
import {
  BarList,
  Check,
  Field,
  Figure,
  FigureRow,
  SearchBox,
  TwoStep,
  plural,
  useCall,
  useFilter,
} from "../../components/portal/ui56";
import { Pick } from "../../components/portal/ui52";
import {
  Banner,
  PageHeader,
  Segmented,
  asArr,
  label,
  num,
  rec,
  str,
  usePersisted,
  type Rec,
} from "../../components/portal/ui57";
import { Explain } from "../../components/portal/ui58";
import {
  Go,
  ItemList,
  Panel,
  Tally,
  dayOf,
  idOf,
  num0,
  pick,
  stampOf,
  whoIs,
} from "../../components/portal/ui59";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

const B = "/registry-reg37";
const TABS = [
  { id: "tests", label: "Security and accessibility tests" },
  { id: "access", label: "Access-control snapshots" },
  { id: "feat", label: "System features" },
  { id: "course", label: "Course coverage" },
  { id: "keep", label: "Record retention" },
];
const SEC_KINDS = [
  { id: "pentest", label: "Penetration test" },
  { id: "vulnerability_scan", label: "Vulnerability scan" },
  { id: "acceptance", label: "Acceptance test" },
  { id: "restore_test", label: "Backup restore test" },
  { id: "code_review", label: "Code review" },
];
const A11Y_KINDS = [
  { id: "automated", label: "Automated checker" },
  { id: "manual", label: "Manual review" },
  { id: "screen_reader", label: "Screen reader test" },
  { id: "keyboard", label: "Keyboard-only test" },
  { id: "colour_contrast", label: "Colour contrast check" },
];
type Req = { id: string; label: string };
const reqLabel = (r: Rec): Req => ({
  id: str(r.id),
  label: `${pick(r, "regulator")}: ${pick(r, "requirement")}`.slice(0, 110),
});

/* ---------- tests ---------- */
function TestsTab({ reqs }: { reqs: Req[] }) {
  const [family, setFamily] = useState<"security" | "accessibility">("security");
  const list = useGet<unknown>(`${B}/evidence/${family}`, [family]);
  const over = useGet<unknown>(family === "security" ? `${B}/evidence/security/overdue` : null, [
    family,
  ]);
  const [kind, setKind] = useState("");
  const [area, setArea] = useState("");
  const [standard, setStandard] = useState("WCAG 2.1 AA");
  const [by, setBy] = useState("");
  const [on, setOn] = useState("");
  const [critical, setCritical] = useState("0");
  const [high, setHigh] = useState("0");
  const [medium, setMedium] = useState("0");
  const [low, setLow] = useState("0");
  const [passed, setPassed] = useState(true);
  const [ref, setRef] = useState("");
  const [linked, setLinked] = useState<string[]>([]);
  const add = useAction(() => {
    list.reload();
    over.reload();
    setArea("");
    setRef("");
    setLinked([]);
  });
  const rows = asArr<Rec>(list.data, "rows", "tests", "evidence");
  const od = asArr<Rec>(over.data, "rows", "overdue", "kinds");
  const crit = num0(critical);
  const hi = num0(high);
  const today = new Date().toISOString().slice(0, 10);
  const bad = !kind
    ? "Choose the kind of test."
    : area.trim().length < 3
      ? "Say what was tested."
      : !by.trim()
        ? "Say who did the test."
        : !on
          ? "Give the test date."
          : on > today
            ? "The test date cannot be in the future."
            : ref.trim().length < 3
              ? "Reference the report."
              : passed && (crit > 0 || hi > 0)
                ? "A test with open critical or high findings cannot be recorded as passed."
                : [critical, high, medium, low].some((n) => !/^\d+$/.test(n))
                  ? "Finding counts are whole numbers, 0 or more."
                  : "";
  const toggle = (id: string) =>
    setLinked(linked.includes(id) ? linked.filter((x) => x !== id) : [...linked, id]);
  return (
    <div className="space-y-4">
      <Segmented
        name="Kind of testing"
        value={family}
        onChange={(v) => {
          setFamily(v);
          setKind("");
        }}
        options={[
          { id: "security", label: "Security" },
          { id: "accessibility", label: "Accessibility" },
        ]}
      />
      {family === "security" && od.length > 0 && (
        <Banner tone="warn" title="Security testing is overdue">
          {od.map((o) => label(pick(o, "kind", "label") || str(o))).join(", ")}{" "}
          {od.length === 1 ? "has" : "have"} not been done within the agreed period.
        </Banner>
      )}
      <Panel
        title={family === "security" ? "Security tests on record" : "Accessibility tests on record"}
      >
        <Loaded q={list}>
          {() => (
            <ItemList
              rows={rows}
              empty="No tests have been recorded."
              tone={(r) => (r.passed === false ? "danger" : undefined)}
              title={(r) =>
                `${[...SEC_KINDS, ...A11Y_KINDS].find((k) => k.id === str(r.kind))?.label ?? label(str(r.kind))} — ${pick(r, "area")}`
              }
              status={(r) => (r.passed === false ? "failed" : "passed")}
              meta={(r) => {
                const f = rec(r.findings);
                return [
                  { k: "Done", v: dayOf(r.performedAt) },
                  { k: "By", v: pick(r, "performedBy") },
                  {
                    k: "Findings",
                    v: `${num(f.critical)} critical, ${num(f.high)} high, ${num(f.medium)} medium, ${num(f.low)} low`,
                  },
                  { k: "Report", v: pick(r, "reportRef") },
                  { k: "Standard", v: pick(r, "standard") },
                ];
              }}
            />
          )}
        </Loaded>
      </Panel>
      <Panel
        title="Record a test"
        note="Record each test as it is done, with the reference to its report. Failed tests are recorded too."
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Pick
            label="Kind"
            value={kind}
            onChange={setKind}
            options={family === "security" ? SEC_KINDS : A11Y_KINDS}
            none="Choose…"
          />
          <Field
            label="What was tested"
            value={area}
            onChange={setArea}
            max={160}
            placeholder="For example: student portal login"
            required
          />
        </div>
        {family === "accessibility" && (
          <Field label="Standard" value={standard} onChange={setStandard} max={80} />
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            label="Done by"
            value={by}
            onChange={setBy}
            max={120}
            hint="A person or a company."
            required
          />
          <Field label="Date of the test" type="date" value={on} onChange={setOn} required />
        </div>
        <fieldset>
          <legend className="text-sm font-medium">Findings still open</legend>
          <div className="mt-1 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Field label="Critical" type="number" value={critical} onChange={setCritical} />
            <Field label="High" type="number" value={high} onChange={setHigh} />
            <Field label="Medium" type="number" value={medium} onChange={setMedium} />
            <Field label="Low" type="number" value={low} onChange={setLow} />
          </div>
        </fieldset>
        <Check label="The test passed" checked={passed} onChange={setPassed} />
        <Field
          label="Report reference"
          value={ref}
          onChange={setRef}
          max={200}
          hint="A file name, link or document number."
          required
        />
        <details className="border border-line bg-white p-2 text-sm">
          <summary className="cursor-pointer">
            Link this test to requirements ({linked.length})
          </summary>
          <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto">
            {reqs.slice(0, 150).map((r) => (
              <li key={r.id}>
                <Check
                  label={r.label}
                  checked={linked.includes(r.id)}
                  onChange={() => toggle(r.id)}
                />
              </li>
            ))}
          </ul>
        </details>
        {bad && (area || ref) && <p className="text-xs text-ink/60">{bad}</p>}
        <Go
          busy={add.busy}
          disabled={!!bad}
          onClick={() =>
            void add.run(
              `${B}/evidence/${family}`,
              "POST",
              {
                kind,
                area: area.trim(),
                ...(family === "accessibility" ? { standard: standard.trim() } : {}),
                performedBy: by.trim(),
                performedAt: new Date(`${on}T12:00:00`).toISOString(),
                findings: { critical: crit, high: hi, medium: num0(medium), low: num0(low) },
                passed,
                reportRef: ref.trim(),
                requirementIds: linked.length ? linked : undefined,
              },
              "Test recorded.",
            )
          }
        >
          Record test
        </Go>
        <Notice msg={add.msg} err={add.err} />
      </Panel>
    </div>
  );
}

/* ---------- access-control snapshots ---------- */
function AccessTab({ reqs }: { reqs: Req[] }) {
  const [rid, setRid] = useState("");
  const list = useGet<unknown>(
    `${B}/evidence/access-control${rid ? `?requirementId=${rid}` : ""}`,
    [rid],
  );
  const make = useAction(list.reload);
  const attest = useAction(list.reload);
  const rows = asArr<Rec>(list.data, "rows", "snapshots", "evidence");
  return (
    <div className="space-y-4">
      <Explain title="What a snapshot is">
        A snapshot records who holds which access at one moment: counts of staff by role, and who
        may see sensitive records. It is fixed with a fingerprint so it cannot be changed later. A
        person then attests that it is right, which is the evidence an inspector looks for.
      </Explain>
      <Panel title="Make a snapshot">
        <Pick
          label="For a requirement (optional)"
          value={rid}
          onChange={setRid}
          options={reqs.map((r) => ({ id: r.id, label: r.label }))}
          none="For the whole college"
        />
        <Go
          busy={make.busy}
          onClick={() =>
            void make.run(
              `${B}/evidence/access-control`,
              "POST",
              { requirementId: rid || undefined },
              "Snapshot taken. Someone should now attest it.",
            )
          }
        >
          Take a snapshot now
        </Go>
        <Notice msg={make.msg} err={make.err} />
      </Panel>
      <Panel title="Snapshots">
        <Loaded q={list}>
          {() => (
            <ItemList
              rows={rows}
              empty="No snapshots have been taken."
              title={(r) => `Snapshot of ${stampOf(r.createdAt ?? r.takenAt)}`}
              status={(r) => (r.attestedAt ? "attested" : "not attested")}
              meta={(r) => [
                { k: "Fingerprint", v: str(r.hash ?? r.snapshotHash).slice(0, 12) },
                { k: "Attested by", v: whoIs(r, "attestedByName") },
                { k: "On", v: r.attestedAt ? stampOf(r.attestedAt) : "" },
              ]}
              body={(r) => {
                const s = rec(r.summary);
                const n = Object.entries(s).filter(([, v]) => typeof v === "number") as [
                  string,
                  number,
                ][];
                return n.length ? (
                  <Tally items={n.slice(0, 6).map(([k, v]) => ({ k: label(k), v }))} />
                ) : null;
              }}
              actions={(r) =>
                !r.attestedAt && (
                  <TwoStep
                    label="I attest this is correct"
                    sure="Yes, I have checked it"
                    onYes={() =>
                      void attest.run(
                        `${B}/evidence/${idOf(r)}/attest`,
                        "POST",
                        undefined,
                        "Attested.",
                      )
                    }
                  />
                )
              }
            />
          )}
        </Loaded>
        <Notice msg={attest.msg} err={attest.err} />
      </Panel>
    </div>
  );
}

/* ---------- system features ---------- */
function FeatTab({ reqs }: { reqs: Req[] }) {
  const cov = useGet<unknown>(`${B}/feature-coverage`);
  const [rid, setRid] = useState("");
  const mapped = useGet<unknown>(rid ? `${B}/requirements/${rid}/features` : null, [rid]);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Rec[]>([]);
  const find = useCall<unknown>();
  const act = useAction(() => {
    mapped.reload();
    cov.reload();
  });
  const [note, setNote] = useState("");
  const c = rec(cov.data);
  const cNums = Object.entries(c).filter(([, v]) => typeof v === "number") as [string, number][];
  const mrows = asArr<Rec>(mapped.data, "rows", "features", "mappings");
  return (
    <div className="space-y-4">
      <Panel title="How well requirements are answered by the system">
        <Loaded q={cov}>
          {() => (
            <>
              <FigureRow>
                {cNums.slice(0, 4).map(([k, v]) => (
                  <Figure
                    key={k}
                    label={label(k)}
                    value={v}
                    tone={/without|unmapped|uncovered/i.test(k) && v > 0 ? "warn" : undefined}
                  />
                ))}
              </FigureRow>
              {asArr<Rec>(c, "uncovered", "withoutFeatures").length > 0 && (
                <ItemList
                  rows={asArr<Rec>(c, "uncovered", "withoutFeatures").slice(0, 10)}
                  title={(r) => `${pick(r, "regulator")}: ${pick(r, "requirement")}`.slice(0, 110)}
                  status={() => "no feature"}
                  actions={(r) => (
                    <Go quiet onClick={() => setRid(idOf(r))}>
                      Map a feature
                    </Go>
                  )}
                />
              )}
            </>
          )}
        </Loaded>
      </Panel>
      <Panel
        title="Map features to a requirement"
        note="Pick the requirement, search the feature catalogue, and map each feature that helps the college comply."
      >
        <Pick
          label="Requirement"
          value={rid}
          onChange={setRid}
          options={reqs.map((r) => ({ id: r.id, label: r.label }))}
          none="Choose…"
        />
        {rid && (
          <>
            <Loaded q={mapped}>
              {() => (
                <ItemList
                  rows={mrows}
                  empty="No features are mapped yet."
                  title={(r) => `${pick(r, "featureCode", "code")} — ${pick(r, "title", "name")}`}
                  meta={(r) => [{ k: "Note", v: pick(r, "note") }]}
                  actions={(r) => (
                    <TwoStep
                      label="Remove"
                      sure="Yes, remove"
                      onYes={() =>
                        void act.run(
                          `${B}/feature-mappings/${idOf(r)}`,
                          "DELETE",
                          undefined,
                          "Removed.",
                        )
                      }
                    />
                  )}
                />
              )}
            </Loaded>
            <form
              className="space-y-2"
              onSubmit={async (e) => {
                e.preventDefault();
                const out = await find.call(
                  `${B}/features/search?q=${encodeURIComponent(q.trim())}`,
                );
                if (out !== null) setHits(asArr<Rec>(out, "rows", "features", "results"));
              }}
            >
              <SearchBox
                value={q}
                onChange={setQ}
                label="Search the feature catalogue"
                placeholder="For example: audit trail, retention, accessibility"
              />
              <Go type="submit" busy={find.busy} disabled={q.trim().length < 2}>
                Search
              </Go>
            </form>
            {find.err && (
              <p role="alert" className="text-sm text-red-700">
                {find.err}
              </p>
            )}
            {hits.length > 0 && (
              <>
                <Field
                  label="Note for the mapping (optional)"
                  value={note}
                  onChange={setNote}
                  max={300}
                />
                <ItemList
                  rows={hits.slice(0, 20)}
                  title={(r) => `${pick(r, "code", "featureCode")} — ${pick(r, "title", "name")}`}
                  meta={(r) => [{ k: "Area", v: pick(r, "module", "area") }]}
                  actions={(r) => (
                    <Go
                      quiet
                      onClick={() =>
                        void act.run(
                          `${B}/requirements/${rid}/features`,
                          "POST",
                          {
                            featureCode: pick(r, "code", "featureCode"),
                            note: note.trim() || undefined,
                          },
                          "Mapped.",
                        )
                      }
                    >
                      Map this feature
                    </Go>
                  )}
                />
              </>
            )}
            <Notice msg={act.msg} err={act.err} />
          </>
        )}
      </Panel>
    </div>
  );
}

/* ---------- course coverage ---------- */
function CourseTab({ reqs }: { reqs: Req[] }) {
  const cov = useGet<unknown>(`${B}/course-coverage`);
  const courses = useGet<unknown>("/courses");
  const [courseIds, setCourseIds] = useState<string[]>([]);
  const [reqIds, setReqIds] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const map = useAction(() => {
    cov.reload();
    setCourseIds([]);
    setReqIds([]);
  });
  const [card, setCard] = useState("");
  const cardQ = useGet<unknown>(card ? `${B}/courses/${card}/card` : null, [card]);
  const cs = useMemo(
    () =>
      asArr<Rec>(courses.data, "items", "courses", "rows")
        .map((c) => ({ id: str(c.id), label: pick(c, "title", "name") }))
        .filter((c) => c.id),
    [courses.data],
  );
  const f = useFilter(cs, (c) => c.label);
  const rf = useFilter(reqs, (r) => r.label);
  const c = rec(cov.data);
  const cNums = Object.entries(c).filter(([, v]) => typeof v === "number") as [string, number][];
  const card0 = rec(cardQ.data);
  const toggle = (xs: string[], set: (v: string[]) => void, id: string) =>
    set(xs.includes(id) ? xs.filter((x) => x !== id) : [...xs, id]);
  return (
    <div className="space-y-4">
      <Panel title="Which courses are tied to requirements">
        <Loaded q={cov}>
          {() => (
            <>
              <FigureRow>
                {cNums.slice(0, 4).map(([k, v]) => (
                  <Figure
                    key={k}
                    label={label(k)}
                    value={v}
                    tone={/unmapped|without|uncovered/i.test(k) && v > 0 ? "warn" : undefined}
                  />
                ))}
              </FigureRow>
              {asArr<Rec>(c, "byRequirement", "requirements").length > 0 && (
                <BarList
                  items={asArr<Rec>(c, "byRequirement", "requirements")
                    .slice(0, 10)
                    .map((r) => ({
                      label: `${pick(r, "regulator")}: ${pick(r, "requirement")}`.slice(0, 50),
                      value: num(r.courses, num(r.count)),
                    }))}
                  total={Math.max(
                    1,
                    ...asArr<Rec>(c, "byRequirement", "requirements").map((r) =>
                      num(r.courses, num(r.count)),
                    ),
                  )}
                />
              )}
            </>
          )}
        </Loaded>
      </Panel>
      <Panel
        title="Map courses to requirements"
        note="Choose the courses and the requirements they address. Every chosen course is mapped to every chosen requirement."
      >
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="space-y-2">
            <SearchBox
              value={f.query}
              onChange={f.setQuery}
              label={`Courses (${courseIds.length} chosen)`}
            />
            <ul className="max-h-60 space-y-1 overflow-y-auto border border-line bg-white p-2">
              {f.shown.slice(0, 120).map((x) => (
                <li key={x.id}>
                  <Check
                    label={x.label}
                    checked={courseIds.includes(x.id)}
                    onChange={() => toggle(courseIds, setCourseIds, x.id)}
                  />
                </li>
              ))}
            </ul>
          </div>
          <div className="space-y-2">
            <SearchBox
              value={rf.query}
              onChange={rf.setQuery}
              label={`Requirements (${reqIds.length} chosen)`}
            />
            <ul className="max-h-60 space-y-1 overflow-y-auto border border-line bg-white p-2">
              {rf.shown.slice(0, 120).map((x) => (
                <li key={x.id}>
                  <Check
                    label={x.label}
                    checked={reqIds.includes(x.id)}
                    onChange={() => toggle(reqIds, setReqIds, x.id)}
                  />
                </li>
              ))}
            </ul>
          </div>
        </div>
        <Field label="Note (optional)" value={note} onChange={setNote} max={300} />
        <Go
          busy={map.busy}
          disabled={!courseIds.length || !reqIds.length}
          onClick={() =>
            void map.run(
              `${B}/courses/bulk-map`,
              "POST",
              { courseIds, requirementIds: reqIds, note: note.trim() || undefined },
              `Mapped ${plural(courseIds.length, "course")} to ${plural(reqIds.length, "requirement")}.`,
            )
          }
        >
          Map {plural(courseIds.length, "course")} to {plural(reqIds.length, "requirement")}
        </Go>
        <Notice msg={map.msg} err={map.err} />
      </Panel>
      <Panel title="A course’s compliance card">
        <Pick
          label="Course"
          value={card}
          onChange={setCard}
          options={cs.map((x) => ({ id: x.id, label: x.label }))}
          none="Choose…"
        />
        {card && (
          <Loaded q={cardQ}>
            {() => (
              <>
                <Tally
                  items={(
                    Object.entries(card0).filter(([, v]) => typeof v === "number") as [
                      string,
                      number,
                    ][]
                  )
                    .slice(0, 6)
                    .map(([k, v]) => ({ k: label(k), v }))}
                />
                <ItemList
                  rows={asArr<Rec>(card0, "requirements", "mapped")}
                  empty="This course is not mapped to any requirement."
                  title={(r) => `${pick(r, "regulator")}: ${pick(r, "requirement")}`.slice(0, 110)}
                  status={(r) => str(r.status)}
                />
              </>
            )}
          </Loaded>
        )}
      </Panel>
    </div>
  );
}

/* ---------- retention ---------- */
function KeepTab({ reqs }: { reqs: Req[] }) {
  const chk = useGet<unknown>(`${B}/retention-check`);
  const [rid, setRid] = useState("");
  const [cls, setCls] = useState("");
  const [minD, setMinD] = useState("");
  const [maxD, setMaxD] = useState("");
  const [note, setNote] = useState("");
  const link = useAction(() => {
    chk.reload();
    setCls("");
    setMinD("");
    setMaxD("");
    setNote("");
  });
  const unlink = useAction(chk.reload);
  const c = rec(chk.data);
  const findings = asArr<Rec>(c, "findings");
  const lo = minD ? num0(minD, -1) : undefined;
  const hi = maxD ? num0(maxD, -1) : undefined;
  const bad = !rid
    ? "Choose the requirement."
    : cls.trim().length < 3
      ? "Name the kind of record."
      : (lo !== undefined && lo < 1) || (hi !== undefined && hi < 1)
        ? "Days must be 1 or more."
        : lo !== undefined && hi !== undefined && hi < lo
          ? "The longest time cannot be shorter than the shortest."
          : "";
  return (
    <div className="space-y-4">
      <Explain title="What this checks">
        Some requirements say how long a kind of record must be kept, or how soon it must be
        deleted. Link the requirement to the record class and this check compares it with the
        retention rules the college has set.
      </Explain>
      <Panel title="Does our retention match?">
        <Loaded q={chk}>
          {() => (
            <>
              <FigureRow>
                <Figure label="Links" value={num(c.links)} />
                <Figure label="Matching" value={num(c.ok)} tone="ok" />
                <Figure
                  label="Not matching"
                  value={findings.length}
                  tone={findings.length ? "danger" : "ok"}
                />
              </FigureRow>
              <ItemList
                rows={findings}
                empty="Every linked requirement matches the college’s retention rules."
                tone={() => "danger"}
                title={(r) =>
                  `${label(pick(r, "recordClass"))} — ${pick(r, "requirement").slice(0, 90)}`
                }
                status={() => "mismatch"}
                meta={(r) => [
                  {
                    k: "Requirement asks",
                    v: [
                      num(r.minDays) ? `keep at least ${num(r.minDays)} days` : "",
                      num(r.maxDays) ? `no longer than ${num(r.maxDays)} days` : "",
                    ]
                      .filter(Boolean)
                      .join(", "),
                  },
                  {
                    k: "College keeps for",
                    v: r.ruleDays === undefined ? "no rule set" : `${num(r.ruleDays)} days`,
                  },
                  { k: "Problem", v: pick(r, "problem", "reason") },
                ]}
                actions={(r) => (
                  <TwoStep
                    label="Remove this link"
                    sure="Yes, remove"
                    onYes={() =>
                      void unlink.run(
                        `${B}/retention-links/${idOf(r)}`,
                        "DELETE",
                        undefined,
                        "Link removed.",
                      )
                    }
                  />
                )}
              />
            </>
          )}
        </Loaded>
        <Notice msg={unlink.msg} err={unlink.err} />
      </Panel>
      <Panel title="Link a requirement to a record class">
        <Pick
          label="Requirement"
          value={rid}
          onChange={setRid}
          options={reqs.map((r) => ({ id: r.id, label: r.label }))}
          none="Choose…"
        />
        <Field
          label="Kind of record"
          value={cls}
          onChange={setCls}
          max={80}
          placeholder="For example: student_results"
          hint="Use the name the college’s retention rules use."
          required
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Keep for at least (days)" type="number" value={minD} onChange={setMinD} />
          <Field label="Delete within (days)" type="number" value={maxD} onChange={setMaxD} />
        </div>
        <Field label="Note (optional)" value={note} onChange={setNote} max={300} />
        {bad && (cls || minD || maxD) && <p className="text-xs text-ink/60">{bad}</p>}
        <Go
          busy={link.busy}
          disabled={!!bad}
          onClick={() =>
            void link.run(
              `${B}/requirements/${rid}/retention`,
              "POST",
              { recordClass: cls.trim(), minDays: lo, maxDays: hi, note: note.trim() || undefined },
              "Linked.",
            )
          }
        >
          Link
        </Go>
        <Notice msg={link.msg} err={link.err} />
      </Panel>
    </div>
  );
}

/* ---------- page ---------- */
export default function AdminComplianceEvidence() {
  const userName = useCurrentUserName();
  const [tab, setTab] = usePersisted("a59.evidence.tab", "tests");
  const all = useGet<unknown>("/compliance");
  const reqs = useMemo(
    () =>
      asArr<Rec>(all.data)
        .map(reqLabel)
        .filter((r) => r.id),
    [all.data],
  );
  const od = useGet<unknown>(`${B}/evidence/security/overdue`);
  const overdue = asArr<Rec>(od.data, "rows", "overdue", "kinds").length;
  return (
    <PortalShell role="Administration" links={links} userName={userName}>
      <PageHeader
        title="Compliance evidence"
        intro="Test records, access snapshots, system features, course coverage and retention checks, each tied to the requirement it supports."
      />
      {overdue > 0 && (
        <div className="mt-3">
          <Banner tone="warn">{plural(overdue, "kind of security test")} overdue.</Banner>
        </div>
      )}
      <div className="mt-4">
        <PortalSection title="Evidence">
          <Tabs tabs={TABS} value={tab} onChange={setTab} label="Evidence sections" />
          <TabPanel id={tab}>
            {tab === "tests" && <TestsTab reqs={reqs} />}
            {tab === "access" && <AccessTab reqs={reqs} />}
            {tab === "feat" && <FeatTab reqs={reqs} />}
            {tab === "course" && <CourseTab reqs={reqs} />}
            {tab === "keep" && <KeepTab reqs={reqs} />}
          </TabPanel>
        </PortalSection>
      </div>
    </PortalShell>
  );
}
