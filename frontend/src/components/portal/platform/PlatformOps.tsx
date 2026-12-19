// A60 LMS013, LMS029, LMS030, LMS039, LMS040 — keeping the platform healthy: planned maintenance with a learner-facing message, releases and what changed,
// API versions and their sunset dates, software dependencies that are behind, and the history of setting changes with a way to undo one.
// Real routes (under /registry-lms38): GET|POST /maintenance, POST /maintenance/start, POST /maintenance/end, GET /deployments, GET /deployments/current,
// GET /deployments/compare?from=&to=, POST /deployments/:id/note, GET|POST /api-versions, GET /dependencies, POST /dependencies/scan|latest|policy,
// GET /setting-changes, GET /setting-changes/keys, POST /setting-changes/:id/revert.
import { useMemo, useState } from "react";
import { Loaded, Notice, useAction, useGet } from "../ui51";
import { Chip, Figure, FigureRow, TwoStep, useCall } from "../ui56";
import { Field } from "../ui56";
import {
  Banner,
  DataTable,
  Hint,
  NumberField,
  StackedBar,
  asArr,
  bool,
  num,
  rec,
  str,
  type Rec,
} from "../ui57";
import { Pick } from "../ui52";
import { Go, ItemList, NoteBox, Panel, Tally, daysUntil, idOf, pick, stampOf } from "../ui59";
import { Aside, Block, FormCard, Select, State, TickGroup, listIn, sortBy } from "../ui60";

const B = "/registry-lms38";

/* ---------- maintenance ---------- */
const ROLE_CHOICES = [
  { id: "SUPER_ADMIN", label: "Super administrators" },
  { id: "ICT_ADMIN", label: "ICT administrators" },
  { id: "PRINCIPAL", label: "Principal" },
  { id: "REGISTRAR", label: "Registrar" },
  { id: "EXAMINATION_OFFICER", label: "Examination officers" },
];
const toLocalInput = (d: Date) => {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

function MaintenancePanel() {
  const q = useGet<unknown>(`${B}/maintenance`);
  const act = useAction(q.reload);
  const rows = sortBy(listIn(q.data), "startsAt");
  const now = Date.now();
  const running = rows.find(
    (r) => new Date(str(r.startsAt)).getTime() <= now && new Date(str(r.endsAt)).getTime() > now,
  );
  const later = rows.filter((r) => new Date(str(r.startsAt)).getTime() > now);
  const [starts, setStarts] = useState(toLocalInput(new Date(now + 24 * 3600000)));
  const [ends, setEnds] = useState(toLocalInput(new Date(now + 26 * 3600000)));
  const [msg, setMsg] = useState(
    "The system is being updated. Please save your work and come back shortly.",
  );
  const [allow, setAllow] = useState<string[]>(["SUPER_ADMIN", "ICT_ADMIN"]);
  const [mins, setMins] = useState("30");
  const [nowMsg, setNowMsg] = useState(
    "We are making an urgent fix. This will take a few minutes.",
  );
  const span = (new Date(ends).getTime() - new Date(starts).getTime()) / 3600000;
  const planOk =
    !Number.isNaN(span) &&
    span > 0 &&
    span <= 72 &&
    msg.trim().length >= 5 &&
    new Date(starts).getTime() > now - 60000;
  return (
    <div className="space-y-4">
      <Loaded q={q}>
        {() =>
          running ? (
            <Banner
              tone="danger"
              title="Maintenance is on right now"
              action={
                <TwoStep
                  label="End it now"
                  danger
                  sure="Yes, end maintenance"
                  onYes={() =>
                    act.run(`${B}/maintenance/end`, "POST", undefined, "Maintenance ended.")
                  }
                />
              }
            >
              Learners see: “{pick(running, "message")}”. It is planned to end at{" "}
              {stampOf(running.endsAt)}.
            </Banner>
          ) : later.length ? (
            <Banner
              tone="warn"
              title={
                later.length === 1 ? "One window is planned" : `${later.length} windows are planned`
              }
            >
              Next starts {stampOf(later[0].startsAt)}.
            </Banner>
          ) : (
            <Banner tone="ok">No maintenance is planned.</Banner>
          )
        }
      </Loaded>
      <div className="grid gap-4 lg:grid-cols-2">
        <FormCard
          title="Plan a window"
          note="People see your message in a banner before and during the window. Staff you allow can still sign in."
          submit="Plan maintenance"
          busy={act.busy}
          disabled={!planOk}
          msg={act.msg}
          err={act.err}
          onSubmit={() =>
            act.run(
              `${B}/maintenance`,
              "POST",
              {
                startsAt: new Date(starts).toISOString(),
                endsAt: new Date(ends).toISOString(),
                message: msg.trim(),
                allowRoles: allow,
              },
              "Maintenance planned.",
            )
          }
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label="Starts"
              type="datetime-local"
              value={starts}
              onChange={setStarts}
              required
            />
            <Field label="Ends" type="datetime-local" value={ends} onChange={setEnds} required />
          </div>
          {span > 72 && (
            <Banner tone="danger">
              A window longer than 72 hours needs the principal&apos;s decision, not a schedule.
            </Banner>
          )}
          {span <= 0 && <Hint>The window must end after it starts.</Hint>}
          <Field
            label="Message learners will see"
            value={msg}
            onChange={setMsg}
            area
            rows={3}
            max={300}
            required
          />
          <TickGroup
            legend="Who can still use the system"
            options={ROLE_CHOICES}
            value={allow}
            onChange={setAllow}
            columns={1}
          />
        </FormCard>
        <div className="space-y-4">
          <FormCard
            title="Start now"
            note="Use this for an urgent fix. The window starts at once and ends by itself."
            submit="Start maintenance now"
            busy={act.busy}
            danger
            disabled={!mins || Number(mins) < 1 || Number(mins) > 720 || nowMsg.trim().length < 5}
            onSubmit={() =>
              act.run(
                `${B}/maintenance/start`,
                "POST",
                { minutes: Number(mins), message: nowMsg.trim() },
                "Maintenance started.",
              )
            }
          >
            <NumberField
              label="For how long"
              value={mins}
              onChange={setMins}
              min={1}
              max={720}
              suffix="minutes"
              hint="Between 1 minute and 12 hours."
            />
            <Field
              label="Message learners will see"
              value={nowMsg}
              onChange={setNowMsg}
              area
              rows={2}
              max={300}
              required
            />
          </FormCard>
          <Block title="Planned and running">
            <ItemList
              rows={rows}
              empty="Nothing is planned."
              title={(r) => `${stampOf(r.startsAt)} to ${stampOf(r.endsAt)}`}
              status={(r) => (new Date(str(r.startsAt)).getTime() <= now ? "running" : "planned")}
              body={(r) => <span className="text-sm">{pick(r, "message")}</span>}
              meta={(r) => [
                { k: "Still allowed in", v: asArr<string>(r, "allowRoles").join(", ") || "Nobody" },
              ]}
            />
          </Block>
        </div>
      </div>
    </div>
  );
}

/* ---------- releases ---------- */
function ReleasesPanel() {
  const cur = useGet<Rec>(`${B}/deployments/current`);
  const list = useGet<unknown>(`${B}/deployments`);
  const act = useAction(list.reload);
  const cmp = useCall<Rec>();
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const [open, setOpen] = useState("");
  const rows = listIn(list.data);
  const opts = rows.map((r) => ({
    id: idOf(r),
    label: `${pick(r, "version")} · ${stampOf(r.startedAt)}`,
  }));
  const c = cur.data ?? {};
  const diff = cmp.data;
  return (
    <div className="space-y-4">
      <Loaded q={cur}>
        {() => (
          <FigureRow>
            <Figure label="Running now" value={pick(c, "version") || "—"} />
            <Figure label="Environment" value={pick(c, "environment") || "—"} />
            <Figure label="Build" value={pick(c, "commitSha").slice(0, 8) || "—"} />
            <Figure label="Up since" value={stampOf(c.startedAt)} />
          </FigureRow>
        )}
      </Loaded>
      <div className="grid gap-4 lg:grid-cols-2">
        <FormCard
          title="What changed between two releases"
          submit="Compare"
          busy={cmp.busy}
          err={cmp.err}
          disabled={!a || !b || a === b}
          onSubmit={() =>
            cmp.call(
              `${B}/deployments/compare?from=${encodeURIComponent(a)}&to=${encodeURIComponent(b)}`,
            )
          }
        >
          <Pick label="From" value={a} onChange={setA} options={opts} none="Choose a release…" />
          <Pick label="To" value={b} onChange={setB} options={opts} none="Choose a release…" />
          {diff && (
            <div className="space-y-1 border border-line bg-cream/40 p-3 text-sm">
              <p>
                {pick(rec(diff.from), "version")} → {pick(rec(diff.to), "version")} ·{" "}
                {num(diff.hoursBetween)} hours apart
              </p>
              <ul className="list-disc pl-5">
                <li>
                  {bool(diff.versionChanged)
                    ? "The version number changed."
                    : "Same version number."}
                </li>
                <li>{bool(diff.commitChanged) ? "The code build changed." : "Same code build."}</li>
                <li>
                  {bool(diff.nodeChanged) ? "The server runtime changed." : "Same server runtime."}
                </li>
              </ul>
            </div>
          )}
        </FormCard>
        <Aside title="Release notes">
          Add a short note to a release saying what changed for people. Learners and staff are not
          shown these; they are for the ICT team and the audit trail.
        </Aside>
      </div>
      <Loaded q={list}>
        {() => (
          <ItemList
            rows={rows}
            empty="No releases have been recorded yet."
            title={(r) => `${pick(r, "version")} · ${pick(r, "environment")}`}
            meta={(r) => [
              { k: "Started", v: stampOf(r.startedAt) },
              { k: "Build", v: pick(r, "commitSha").slice(0, 8) || "—" },
              { k: "Runtime", v: pick(r, "nodeVersion") || "—" },
            ]}
            body={(r) =>
              open === idOf(r) ? (
                <NoteBox
                  labelText="Release note"
                  submit="Save note"
                  min={3}
                  rows={3}
                  initial={pick(r, "note")}
                  busy={act.busy}
                  onSubmit={async (text) => {
                    if (
                      await act.run(
                        `${B}/deployments/${encodeURIComponent(idOf(r))}/note`,
                        "POST",
                        { note: text },
                        "Note saved.",
                      )
                    )
                      setOpen("");
                  }}
                />
              ) : pick(r, "note") ? (
                <span className="text-sm">{pick(r, "note")}</span>
              ) : (
                <span className="text-xs text-ink/50">No note yet.</span>
              )
            }
            actions={(r) => (
              <Go quiet onClick={() => setOpen(open === idOf(r) ? "" : idOf(r))}>
                {pick(r, "note") ? "Edit note" : "Add a note"}
              </Go>
            )}
          />
        )}
      </Loaded>
      <Notice msg={act.msg} err={act.err} />
    </div>
  );
}

/* ---------- API versions ---------- */
const API_STATUS = [
  { id: "current", label: "Current: recommended for new work" },
  { id: "deprecated", label: "Deprecated: still works, will end" },
  { id: "sunset", label: "Sunset: no longer available" },
];

function ApiVersionsPanel() {
  const q = useGet<unknown>(`${B}/api-versions`);
  const act = useAction(q.reload);
  const [version, setVersion] = useState("v2");
  const [status, setStatus] = useState("current");
  const [sunset, setSunset] = useState("");
  const [note, setNote] = useState("");
  const rows = sortBy(listIn(q.data), "version");
  const days = sunset
    ? Math.ceil((new Date(`${sunset}T00:00:00`).getTime() - Date.now()) / 86400000)
    : null;
  const versionOk = /^v\d{1,2}$/.test(version.trim());
  const sunsetOk = status !== "deprecated" || (days !== null && days >= 30);
  return (
    <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
      <div className="space-y-3">
        <Loaded q={q}>
          {() => (
            <ItemList
              rows={rows}
              empty="No API versions have a policy yet."
              title={(r) => pick(r, "version")}
              status={(r) => pick(r, "status")}
              meta={(r) => [
                {
                  k: "Ends",
                  v: r.sunsetAt
                    ? `${stampOf(r.sunsetAt)} (${daysUntil(r.sunsetAt) ?? 0} days)`
                    : "No end date",
                },
                { k: "Updated", v: stampOf(r.updatedAt) },
              ]}
              body={(r) =>
                pick(r, "note") ? <span className="text-sm">{pick(r, "note")}</span> : null
              }
              actions={(r) => (
                <Go
                  quiet
                  onClick={() => {
                    setVersion(pick(r, "version"));
                    setStatus(pick(r, "status") || "current");
                    setSunset(str(r.sunsetAt).slice(0, 10));
                    setNote(pick(r, "note"));
                  }}
                >
                  Edit
                </Go>
              )}
            />
          )}
        </Loaded>
      </div>
      <FormCard
        title="Set a version's policy"
        note="Integrators read this to plan. Give at least 30 days' notice before a version is deprecated."
        submit="Save policy"
        busy={act.busy}
        disabled={!versionOk || !sunsetOk}
        msg={act.msg}
        err={act.err}
        onSubmit={() =>
          act.run(
            `${B}/api-versions`,
            "POST",
            {
              version: version.trim(),
              status,
              ...(sunset ? { sunsetAt: new Date(`${sunset}T00:00:00`).toISOString() } : {}),
              ...(note.trim() ? { note: note.trim() } : {}),
            },
            "Policy saved.",
          )
        }
      >
        <Field
          label="Version"
          value={version}
          onChange={setVersion}
          placeholder="v2"
          max={3}
          required
          hint="Like v1 or v2."
        />
        <Select label="Status" value={status} onChange={setStatus} options={API_STATUS} />
        <Field
          label="Ends on"
          type="date"
          value={sunset}
          onChange={setSunset}
          hint={status === "deprecated" ? "Required, at least 30 days away." : "Optional."}
        />
        {status === "deprecated" && !sunsetOk && (
          <Hint>Choose an end date at least 30 days from today.</Hint>
        )}
        <Field
          label="Note for integrators"
          value={note}
          onChange={setNote}
          area
          rows={2}
          max={300}
        />
      </FormCard>
    </div>
  );
}

/* ---------- dependencies ---------- */
const DEP_POLICY = [
  { id: "allow", label: "Allow: update when ready" },
  { id: "pin", label: "Pin: keep this version for now" },
  { id: "block", label: "Block: do not use" },
];
const GAP_TONE: Record<string, "ok" | "warn" | "danger" | "neutral"> = {
  major: "danger",
  minor: "warn",
  patch: "neutral",
  unknown: "neutral",
};

function DependenciesPanel() {
  const q = useGet<Rec>(`${B}/dependencies`);
  const act = useAction(q.reload);
  const [name, setName] = useState("");
  const [latest, setLatest] = useState("");
  const [policy, setPolicy] = useState("allow");
  const [note, setNote] = useState("");
  const d = q.data ?? {};
  const behind = rec(d.behind);
  const majors = asArr<Rec>(d, "majorBehind");
  const blocked = asArr<Rec>(d, "blockedInUse");
  const pinned = asArr<string>(d, "pinned").map(String);
  const rt = rec(d.runtime);
  const tracked = num(d.tracked);
  const names = useMemo(
    () =>
      Array.from(
        new Set([
          ...majors.map((m) => pick(m, "name")),
          ...blocked.map((m) => pick(m, "name")),
          ...pinned,
        ]),
      ).sort(),
    [majors, blocked, pinned],
  );
  return (
    <div className="space-y-4">
      <Loaded q={q}>
        {() => (
          <>
            <FigureRow>
              <Figure label="Tracked packages" value={tracked} />
              <Figure
                label="Major versions behind"
                value={num(behind.major)}
                tone={num(behind.major) ? "danger" : "ok"}
              />
              <Figure
                label="Minor behind"
                value={num(behind.minor)}
                tone={num(behind.minor) ? "warn" : "ok"}
              />
              <Figure
                label="Blocked but in use"
                value={blocked.length}
                tone={blocked.length ? "danger" : "ok"}
              />
            </FigureRow>
            <Tally
              items={[
                { k: "Node", v: str(rt.node) || "—" },
                { k: "App version", v: str(rt.app) || "—" },
                { k: "Platform", v: str(rt.platform) || "—" },
                { k: "Pinned", v: pinned.length },
              ]}
            />
            {tracked > 0 && (
              <StackedBar
                label="How far behind the packages are"
                parts={[
                  { label: "Major", value: num(behind.major), tone: "danger" },
                  { label: "Minor", value: num(behind.minor), tone: "warn" },
                  { label: "Patch", value: num(behind.patch), tone: "neutral" },
                  { label: "Unknown", value: num(behind.unknown), tone: "neutral" },
                  {
                    label: "Up to date",
                    value: Math.max(
                      0,
                      tracked -
                        num(behind.major) -
                        num(behind.minor) -
                        num(behind.patch) -
                        num(behind.unknown),
                    ),
                    tone: "ok",
                  },
                ]}
              />
            )}
            {blocked.length > 0 && (
              <Banner tone="danger" title="These blocked packages are still in use">
                {blocked.map((r) => pick(r, "name")).join(", ")}
              </Banner>
            )}
            <Block
              title="Furthest behind"
              hint="Packages a whole major version out of date. The first 50 are shown."
            >
              <DataTable
                caption="Packages a major version behind"
                rows={majors}
                rowKey={(r, i) => pick(r, "name") || String(i)}
                empty="Nothing is a major version behind."
                pageSize={10}
                columns={[
                  {
                    key: "n",
                    head: "Package",
                    cell: (r) => pick(r, "name"),
                    sort: (r) => pick(r, "name"),
                  },
                  { key: "k", head: "Used for", cell: (r) => pick(r, "kind") },
                  { key: "c", head: "In use", cell: (r) => pick(r, "current") },
                  { key: "l", head: "Latest", cell: (r) => pick(r, "latest") || "unknown" },
                  {
                    key: "g",
                    head: "Gap",
                    cell: (r) => (
                      <State tone={GAP_TONE[pick(r, "gap")] ?? "neutral"}>
                        {pick(r, "gap") || "unknown"}
                      </State>
                    ),
                  },
                  { key: "p", head: "Policy", cell: (r) => pick(r, "policy") || "allow" },
                  {
                    key: "a",
                    head: "",
                    cell: (r) => (
                      <button
                        type="button"
                        className="underline"
                        onClick={() => {
                          setName(pick(r, "name"));
                          setLatest(pick(r, "latest"));
                          setPolicy(pick(r, "policy") || "allow");
                        }}
                      >
                        Edit
                      </button>
                    ),
                  },
                ]}
              />
            </Block>
          </>
        )}
      </Loaded>
      <div className="grid gap-4 lg:grid-cols-3">
        <Panel
          title="Scan the packages"
          note="Reads the packages the server runs on and records what is in use."
        >
          <Go
            onClick={() => act.run(`${B}/dependencies/scan`, "POST", undefined, "Scan finished.")}
            busy={act.busy}
          >
            Scan now
          </Go>
          <Notice msg={act.msg} err={act.err} />
        </Panel>
        <FormCard
          title="Record the latest version"
          submit="Save"
          busy={act.busy}
          disabled={!name.trim() || !/^\d+\.\d+\.\d+/.test(latest.trim())}
          onSubmit={() =>
            act.run(
              `${B}/dependencies/latest`,
              "POST",
              {
                name: name.trim(),
                latest: latest.trim(),
                ...(note.trim() ? { note: note.trim() } : {}),
              },
              "Latest version recorded.",
            )
          }
        >
          <Field label="Package" value={name} onChange={setName} required placeholder="express" />
          <Field
            label="Latest version"
            value={latest}
            onChange={setLatest}
            required
            placeholder="4.18.2"
            hint="Three numbers separated by dots."
          />
        </FormCard>
        <FormCard
          title="Set an update policy"
          submit="Save policy"
          busy={act.busy}
          disabled={!name.trim() || (policy === "block" && note.trim().length < 5)}
          onSubmit={() =>
            act.run(
              `${B}/dependencies/policy`,
              "POST",
              { name: name.trim(), policy, ...(note.trim() ? { note: note.trim() } : {}) },
              "Policy saved.",
            )
          }
        >
          <Field label="Package" value={name} onChange={setName} required />
          <Select label="Policy" value={policy} onChange={setPolicy} options={DEP_POLICY} />
          <Field
            label="Why"
            value={note}
            onChange={setNote}
            hint={policy === "block" ? "Required: say why it is blocked." : "Optional."}
            max={200}
          />
          {names.length > 0 && (
            <div className="flex flex-wrap gap-1" role="group" aria-label="Packages to pick">
              {names.slice(0, 12).map((n) => (
                <Chip key={n} on={name === n} onClick={() => setName(n)}>
                  {n}
                </Chip>
              ))}
            </div>
          )}
        </FormCard>
      </div>
    </div>
  );
}

/* ---------- setting changes ---------- */
function ChangesPanel() {
  const [key, setKey] = useState("");
  const [days, setDays] = useState("30");
  const keys = useGet<unknown>(`${B}/setting-changes/keys`);
  const q = useGet<unknown>(
    `${B}/setting-changes?days=${encodeURIComponent(days || "30")}${key ? `&key=${encodeURIComponent(key)}` : ""}`,
  );
  const act = useAction(q.reload);
  const [open, setOpen] = useState("");
  const rows = listIn(q.data);
  const keyRows = listIn(keys.data);
  const show = (v: unknown) =>
    v === null || v === undefined
      ? "nothing"
      : typeof v === "object"
        ? JSON.stringify(v)
        : String(v);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <Select
          label="Setting"
          value={key}
          onChange={setKey}
          none="All settings"
          options={keyRows.map((k) => ({
            id: pick(k, "key"),
            label: `${pick(k, "key")} (${num(k.changes)})`,
          }))}
        />
        <Select
          label="How far back"
          value={days}
          onChange={setDays}
          options={[
            { id: "7", label: "7 days" },
            { id: "30", label: "30 days" },
            { id: "90", label: "90 days" },
            { id: "365", label: "A year" },
          ]}
        />
      </div>
      <Loaded q={q}>
        {() => (
          <ItemList
            rows={rows}
            empty="No settings changed in that time."
            title={(r) => pick(r, "summary") || pick(r, "key")}
            meta={(r) => [
              { k: "Setting", v: pick(r, "key") },
              { k: "When", v: stampOf(r.createdAt) },
              { k: "Reason", v: pick(r, "reason") || "—" },
            ]}
            body={(r) => (
              <>
                <p className="text-sm text-ink/70">
                  Was <strong>{show(r.before)}</strong>, became <strong>{show(r.after)}</strong>.
                </p>
                {open === idOf(r) && (
                  <div className="mt-2">
                    <NoteBox
                      labelText="Why are you undoing this?"
                      submit="Undo this change"
                      danger
                      min={5}
                      busy={act.busy}
                      onSubmit={async (text) => {
                        if (
                          await act.run(
                            `${B}/setting-changes/${encodeURIComponent(idOf(r))}/revert`,
                            "POST",
                            { reason: text },
                            "The setting was put back.",
                          )
                        )
                          setOpen("");
                      }}
                    />
                  </div>
                )}
              </>
            )}
            actions={(r) => (
              <Go quiet onClick={() => setOpen(open === idOf(r) ? "" : idOf(r))}>
                {open === idOf(r) ? "Cancel" : "Put it back"}
              </Go>
            )}
          />
        )}
      </Loaded>
      <Notice msg={act.msg} err={act.err} />
      <Hint>
        Passwords and secrets are hidden in this list. Undoing a change is itself recorded here.
      </Hint>
    </div>
  );
}

/* ---------- shell ---------- */
const PARTS = [
  { id: "maint", label: "Maintenance" },
  { id: "rel", label: "Releases" },
  { id: "api", label: "API versions" },
  { id: "deps", label: "Software packages" },
  { id: "chg", label: "Setting changes" },
];
export default function PlatformOps() {
  const [part, setPart] = useState("maint");
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Maintenance and releases">
        {PARTS.map((p) => (
          <Chip key={p.id} on={part === p.id} onClick={() => setPart(p.id)}>
            {p.label}
          </Chip>
        ))}
      </div>
      {part === "maint" && <MaintenancePanel />}
      {part === "rel" && <ReleasesPanel />}
      {part === "api" && <ApiVersionsPanel />}
      {part === "deps" && <DependenciesPanel />}
      {part === "chg" && <ChangesPanel />}
    </div>
  );
}
