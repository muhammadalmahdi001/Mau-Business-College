// A61 SEC — assurance: the register of secret keys and when they were last changed, security scans, penetration tests, backup records, privacy impact assessments, breach notices, outside processors of personal data, cross-border transfers, and recovery targets.
// Real routes (under /registry-sec36): GET|POST /keys, POST /keys/:id/rotated|retire, POST /scans/dependency|sast|dast, GET /scans/dependency|sast|dast, GET|POST /pentests, POST /pentests/:id/advance|findings|retested,
// GET|POST /backups, POST /backups/:id/verify, GET|POST /pia, POST /pia/:id/submit|decide, GET /breach, POST /breach/notices(/:id/approve|send), GET|POST /processors, POST /processors/:id/agreement|reviewed|retire,
// GET|POST /transfers, POST /transfers/:id/decide, GET|POST /objectives, POST /objectives/:id/approve.
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Check, Field, Figure, FigureRow, TwoStep } from "../ui56";
import { DateTimeField, NumberField, clip, label as words, num, rec, str } from "../ui57";
import { Go, ItemList, Panel, idOf, stampOf } from "../ui59";
import { Aside, FormCard, RowGrid, Select } from "../ui60";
import {
  AutoTable,
  TextFile,
  dayIso,
  daysTo,
  inDays,
  intOr,
  iso,
  lines,
  rowsIn,
  tx,
} from "../ui61";

const B = "/registry-sec36";
const Err = ({ a }: { a: { err: string; msg: string } }) => (
  <>
    {a.err && (
      <p role="alert" className="text-sm text-red-700">
        {a.err}
      </p>
    )}
    {a.msg && (
      <p role="status" className="text-sm text-green-800">
        {a.msg}
      </p>
    )}
  </>
);
const SEV = [
  { id: "low", label: "Low" },
  { id: "medium", label: "Medium" },
  { id: "high", label: "High" },
  { id: "critical", label: "Critical" },
];

/* ---------- keys ---------- */
function Keys() {
  const q = useGet<unknown>(`${B}/keys`);
  const [f, setF] = useState({ name: "", purpose: "", days: "90", last: "" });
  const act = useAction(q.reload);
  const rows = rowsIn(q.data, "keys", "items");
  const overdue = rows.filter((r) => {
    const d = daysTo(r.nextRotationAt ?? r.dueAt);
    return d !== null && d < 0 && !r.retiredAt;
  });
  return (
    <div className="space-y-4">
      <Aside>
        This register holds the names and change dates of keys and passwords, never the secrets
        themselves. A key that is not changed on schedule is flagged.
      </Aside>
      <FigureRow>
        <Figure label="Keys" value={rows.length} />
        <Figure
          label="Past their change date"
          value={overdue.length}
          tone={overdue.length ? "danger" : "ok"}
        />
      </FigureRow>
      <Panel
        title="Key register"
        action={
          <Go
            quiet
            busy={act.busy}
            onClick={() =>
              act.run(`${B}/keys/sweep`, "POST", undefined, "Checked for overdue keys.")
            }
          >
            Check now
          </Go>
        }
      >
        <Loaded q={q}>
          {() => (
            <ItemList
              rows={rows}
              empty="No keys registered."
              tone={(r) => ((daysTo(r.nextRotationAt ?? r.dueAt) ?? 1) < 0 ? "danger" : undefined)}
              title={(r) => str(r.name)}
              status={(r) => (r.retiredAt ? "retired" : "")}
              meta={(r) => [
                { k: "Used for", v: tx(r, "purpose") },
                { k: "Changed every", v: `${num(r.rotateEveryDays)} days` },
                { k: "Last changed", v: stampOf(r.lastRotatedAt) },
                { k: "Next change", v: stampOf(r.nextRotationAt ?? r.dueAt) },
              ]}
              actions={(r) =>
                !r.retiredAt && (
                  <>
                    <Go
                      quiet
                      busy={act.busy}
                      onClick={() =>
                        act.run(
                          `${B}/keys/${idOf(r)}/rotated`,
                          "POST",
                          {},
                          "Recorded as changed today.",
                        )
                      }
                    >
                      Changed today
                    </Go>
                    <TwoStep
                      danger
                      label="Retire"
                      sure="Yes, retire it"
                      onYes={() =>
                        act.run(`${B}/keys/${idOf(r)}/retire`, "POST", undefined, "Key retired.")
                      }
                    />
                  </>
                )
              }
            />
          )}
        </Loaded>
        <Err a={act} />
      </Panel>
      <FormCard
        title="Register a key"
        submit="Register it"
        busy={act.busy}
        disabled={
          f.name.trim().length < 3 || f.purpose.trim().length < 3 || (intOr(f.days) ?? 0) < 1
        }
        onSubmit={async () => {
          if (
            await act.run(
              `${B}/keys`,
              "POST",
              {
                name: f.name.trim(),
                purpose: f.purpose.trim(),
                rotateEveryDays: intOr(f.days),
                lastRotatedAt: iso(f.last) ?? undefined,
              },
              "Key registered.",
            )
          )
            setF({ name: "", purpose: "", days: "90", last: "" });
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            label="Name"
            value={f.name}
            onChange={(v) => setF({ ...f, name: v })}
            max={80}
            placeholder="e.g. JWT signing key"
          />
          <Field
            label="What it protects"
            value={f.purpose}
            onChange={(v) => setF({ ...f, purpose: v })}
            max={160}
          />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <NumberField
            label="Change it every"
            suffix="days"
            value={f.days}
            onChange={(v) => setF({ ...f, days: v })}
            min={1}
          />
          <DateTimeField
            label="Last changed (optional)"
            value={f.last}
            onChange={(v) => setF({ ...f, last: v })}
          />
        </div>
      </FormCard>
    </div>
  );
}

/* ---------- scans ---------- */
const SCANS = [
  { id: "dependency", label: "Dependency scan (npm audit, JSON)" },
  { id: "sast", label: "Code scan (SARIF)" },
  { id: "dast", label: "Running-site scan (OWASP ZAP, JSON)" },
];
function Scans() {
  const [kind, setKind] = useState("dependency");
  const [tool, setTool] = useState("");
  const [text, setText] = useState("");
  const [name, setName] = useState("");
  const q = useGet<unknown>(`${B}/scans/${kind}`, [kind]);
  const act = useAction(q.reload);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <FormCard
        title="Load a scan report"
        note="Open the report file from your scanner. It is read here and sent for checking; every finding becomes an entry in the weakness register."
        submit="Load the report"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!text.trim()}
        onSubmit={async () => {
          if (
            await act.run(
              `${B}/scans/${kind}`,
              "POST",
              kind === "sast" ? { tool: tool.trim(), report: text } : { report: text },
              "Report loaded.",
            )
          ) {
            setText("");
            setName("");
          }
        }}
      >
        <Select
          label="Kind of scan"
          value={kind}
          onChange={(v) => {
            setKind(v);
            setText("");
            setName("");
          }}
          options={SCANS}
        />
        {kind === "sast" && (
          <Field
            label="Tool name"
            value={tool}
            onChange={setTool}
            placeholder="e.g. Semgrep"
            max={60}
          />
        )}
        <TextFile
          label="Report file"
          accept=".json,.sarif,.txt"
          onText={(t, n) => {
            setText(t);
            setName(n);
          }}
        />
        {name && (
          <p className="text-xs text-ink/60">
            {name} · {Math.round(text.length / 1024)} KB
          </p>
        )}
      </FormCard>
      <Panel title="Earlier scans">
        <Loaded q={q}>
          {() => (
            <AutoTable
              rows={rowsIn(q.data, "scans", "history", "items")}
              caption="Earlier scans"
              max={6}
              empty="No scans loaded yet."
            />
          )}
        </Loaded>
      </Panel>
    </div>
  );
}

/* ---------- penetration tests ---------- */
const PEN_NEXT: Record<string, string> = {
  planned: "in_progress",
  in_progress: "reported",
  reported: "closed",
};
function Pentests() {
  const q = useGet<unknown>(`${B}/pentests`);
  const [f, setF] = useState({
    title: "",
    vendor: "",
    scope: "",
    from: inDays(14),
    to: inDays(21),
  });
  const [open, setOpen] = useState("");
  const [sum, setSum] = useState("");
  const [fd, setFd] = useState({
    title: "",
    component: "",
    severity: "medium",
    cvss: "",
    description: "",
  });
  const act = useAction(() => {
    q.reload();
    setOpen("");
  });
  const rows = rowsIn(q.data, "pentests", "tests", "items");
  const bad = f.to < f.from;
  return (
    <div className="space-y-4">
      <Panel
        title="Penetration tests"
        note="An outside team tries to break in. A test moves from planned to in progress to reported to closed; it cannot close while findings are open."
      >
        <Loaded q={q}>
          {() => (
            <ItemList
              rows={rows}
              empty="No tests planned."
              title={(r) => str(r.title)}
              status={(r) => tx(r, "status")}
              meta={(r) => [
                { k: "Tester", v: tx(r, "vendor") },
                { k: "Dates", v: `${stampOf(r.startsOn)} to ${stampOf(r.endsOn)}` },
                { k: "Open findings", v: String(num(r.openFindings) || "") },
                { k: "Scope", v: clip(tx(r, "scope"), 120) },
              ]}
              actions={(r) =>
                str(r.status) !== "closed" && (
                  <button
                    type="button"
                    className="text-sm text-navy underline"
                    onClick={() => setOpen(open === idOf(r) ? "" : idOf(r))}
                  >
                    Update
                  </button>
                )
              }
              body={(r) =>
                open === idOf(r) ? (
                  <div className="space-y-3 border-t border-line pt-3">
                    {PEN_NEXT[str(r.status)] && (
                      <>
                        <Field
                          label={`Summary for moving to “${words(PEN_NEXT[str(r.status)])}”`}
                          value={sum}
                          onChange={setSum}
                          max={1000}
                        />
                        <Go
                          busy={act.busy}
                          onClick={() =>
                            act.run(
                              `${B}/pentests/${idOf(r)}/advance`,
                              "POST",
                              { to: PEN_NEXT[str(r.status)], summary: sum.trim() || undefined },
                              "Test moved on.",
                            )
                          }
                        >
                          Move to “{words(PEN_NEXT[str(r.status)])}”
                        </Go>
                      </>
                    )}
                    <p className="text-sm font-medium">Add a finding</p>
                    <div className="grid gap-3 sm:grid-cols-3">
                      <Field
                        label="Title"
                        value={fd.title}
                        onChange={(v) => setFd({ ...fd, title: v })}
                      />
                      <Field
                        label="Where"
                        value={fd.component}
                        onChange={(v) => setFd({ ...fd, component: v })}
                      />
                      <Select
                        label="Seriousness"
                        value={fd.severity}
                        onChange={(v) => setFd({ ...fd, severity: v })}
                        options={SEV}
                      />
                    </div>
                    <Go
                      quiet
                      busy={act.busy}
                      disabled={fd.title.trim().length < 3 || !fd.component.trim()}
                      onClick={() =>
                        act.run(
                          `${B}/pentests/${idOf(r)}/findings`,
                          "POST",
                          {
                            title: fd.title.trim(),
                            component: fd.component.trim(),
                            severity: fd.severity,
                            description: fd.description.trim() || undefined,
                          },
                          "Finding added to the register.",
                        )
                      }
                    >
                      Add the finding
                    </Go>
                    <TwoStep
                      label="Mark the fixes as re-tested"
                      sure="Yes, re-tested"
                      onYes={() =>
                        act.run(`${B}/pentests/${idOf(r)}/retested`, "POST", undefined, "Recorded.")
                      }
                    />
                  </div>
                ) : null
              }
            />
          )}
        </Loaded>
        <Err a={act} />
      </Panel>
      <FormCard
        title="Plan a test"
        submit="Plan it"
        busy={act.busy}
        disabled={f.title.trim().length < 3 || !f.vendor.trim() || !f.scope.trim() || bad}
        onSubmit={async () => {
          if (
            await act.run(
              `${B}/pentests`,
              "POST",
              {
                title: f.title.trim(),
                vendor: f.vendor.trim(),
                scope: f.scope.trim(),
                startsOn: dayIso(f.from),
                endsOn: dayIso(f.to),
              },
              "Test planned.",
            )
          )
            setF({ ...f, title: "", scope: "" });
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            label="Title"
            value={f.title}
            onChange={(v) => setF({ ...f, title: v })}
            max={160}
          />
          <Field
            label="Who will test"
            value={f.vendor}
            onChange={(v) => setF({ ...f, vendor: v })}
            max={120}
          />
        </div>
        <Field
          label="What is in scope"
          area
          rows={2}
          value={f.scope}
          onChange={(v) => setF({ ...f, scope: v })}
          max={1000}
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="block text-sm font-medium">
              Starts
              <input
                type="date"
                className="input mt-1 w-full"
                value={f.from}
                onChange={(e) => setF({ ...f, from: e.target.value })}
              />
            </label>
          </div>
          <div>
            <label className="block text-sm font-medium">
              Ends
              <input
                type="date"
                className="input mt-1 w-full"
                value={f.to}
                onChange={(e) => setF({ ...f, to: e.target.value })}
              />
            </label>
          </div>
        </div>
        {bad && <p className="text-xs text-red-700">The end cannot be before the start.</p>}
      </FormCard>
    </div>
  );
}

/* ---------- backups ---------- */
function Backups() {
  const q = useGet<unknown>(`${B}/backups`);
  const [f, setF] = useState({
    name: "",
    at: "",
    where: "",
    size: "",
    sha: "",
    enc: true,
    off: true,
  });
  const [open, setOpen] = useState("");
  const [sha, setSha] = useState("");
  const act = useAction(() => {
    q.reload();
    setOpen("");
  });
  const rows = rowsIn(q.data, "backups", "items");
  const shaOk = /^[a-f0-9]{64}$/i.test(f.sha.trim());
  return (
    <div className="space-y-4">
      <Panel
        title="Backup record"
        action={
          <Go
            quiet
            busy={act.busy}
            onClick={() =>
              act.run(`${B}/backups/stale-check`, "POST", undefined, "Checked for stale backups.")
            }
          >
            Check for stale backups
          </Go>
        }
      >
        <Loaded q={q}>
          {() => (
            <ItemList
              rows={rows}
              empty="No backups recorded."
              tone={(r) => (r.encrypted === false || r.offsite === false ? "warn" : undefined)}
              title={(r) => str(r.name)}
              status={(r) => (r.verifiedAt ? "verified" : "unverified")}
              meta={(r) => [
                { k: "Taken", v: stampOf(r.takenAt) },
                { k: "Kept at", v: tx(r, "location") },
                { k: "Encrypted", v: r.encrypted === true ? "Yes" : "No" },
                { k: "Off site", v: r.offsite === true ? "Yes" : "No" },
              ]}
              actions={(r) =>
                !r.verifiedAt && (
                  <button
                    type="button"
                    className="text-sm text-navy underline"
                    onClick={() => setOpen(open === idOf(r) ? "" : idOf(r))}
                  >
                    Verify
                  </button>
                )
              }
              body={(r) =>
                open === idOf(r) ? (
                  <div className="space-y-2 border-t border-line pt-2">
                    <Field
                      label="Checksum of the file you hold now (SHA-256)"
                      value={sha}
                      onChange={setSha}
                      hint="It must match the one recorded when the backup was made."
                    />
                    <Go
                      busy={act.busy}
                      disabled={!/^[a-f0-9]{64}$/i.test(sha.trim())}
                      onClick={() =>
                        act.run(
                          `${B}/backups/${idOf(r)}/verify`,
                          "POST",
                          { sha256: sha.trim() },
                          "Checked against the record.",
                        )
                      }
                    >
                      Check it
                    </Go>
                  </div>
                ) : null
              }
            />
          )}
        </Loaded>
        <Err a={act} />
      </Panel>
      <FormCard
        title="Record a backup"
        submit="Record it"
        busy={act.busy}
        disabled={f.name.trim().length < 3 || !f.at || !f.where.trim() || !shaOk}
        onSubmit={async () => {
          if (
            await act.run(
              `${B}/backups`,
              "POST",
              {
                name: f.name.trim(),
                takenAt: iso(f.at),
                location: f.where.trim(),
                sizeBytes: intOr(f.size) ?? undefined,
                sha256: f.sha.trim().toLowerCase(),
                encrypted: f.enc,
                offsite: f.off,
              },
              "Backup recorded.",
            )
          )
            setF({ name: "", at: "", where: "", size: "", sha: "", enc: true, off: true });
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            label="Name of the file"
            value={f.name}
            onChange={(v) => setF({ ...f, name: v })}
            max={160}
          />
          <DateTimeField label="Taken" value={f.at} onChange={(v) => setF({ ...f, at: v })} />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            label="Where it is kept"
            value={f.where}
            onChange={(v) => setF({ ...f, where: v })}
            max={200}
          />
          <NumberField
            label="Size in bytes (optional)"
            value={f.size}
            onChange={(v) => setF({ ...f, size: v })}
            min={0}
          />
        </div>
        <Field
          label="Checksum (SHA-256, 64 characters)"
          value={f.sha}
          onChange={(v) => setF({ ...f, sha: v })}
          max={64}
          hint={f.sha && !shaOk ? "It must be 64 letters and digits (0–9, a–f)." : undefined}
        />
        <div className="grid gap-2 sm:grid-cols-2">
          <Check
            label="The backup is encrypted"
            checked={f.enc}
            onChange={(v) => setF({ ...f, enc: v })}
          />
          <Check
            label="A copy is kept off site"
            checked={f.off}
            onChange={(v) => setF({ ...f, off: v })}
          />
        </div>
      </FormCard>
    </div>
  );
}

/* ---------- privacy impact assessments ---------- */
const CATS = [
  "identity",
  "contact",
  "academic",
  "financial",
  "health",
  "biometric",
  "location",
  "behaviour",
].map((c) => ({ id: c, label: words(c) }));
function Pia() {
  const q = useGet<unknown>(`${B}/pia`);
  const [f, setF] = useState({ title: "", system: "", purpose: "", special: false });
  const [cats, setCats] = useState<string[]>([]);
  const [risks, setRisks] = useState<Record<string, string>[]>([
    { risk: "", likelihood: "3", impact: "3", mitigation: "" },
  ]);
  const [open, setOpen] = useState("");
  const [note, setNote] = useState("");
  const act = useAction(() => {
    q.reload();
    setOpen("");
  });
  const goodRisks = risks.filter((r) => r.risk.trim());
  const scoreBad = goodRisks.some(
    (r) =>
      ![r.likelihood, r.impact].every((x) => {
        const n = intOr(x);
        return n !== null && n >= 1 && n <= 5;
      }),
  );
  const rows = rowsIn(q.data, "assessments", "pias", "items");
  return (
    <div className="space-y-4">
      <Aside>
        Before a new system handles personal data, write down what it holds, why, and what could go
        wrong. A second person decides whether it may go ahead.
      </Aside>
      <Panel title="Privacy impact assessments">
        <Loaded q={q}>
          {() => (
            <ItemList
              rows={rows}
              empty="None written yet."
              title={(r) => str(r.title)}
              status={(r) => tx(r, "status")}
              meta={(r) => [
                { k: "System", v: tx(r, "systemName") },
                { k: "Highest risk", v: String(num(r.maxScore ?? r.riskScore) || "") },
                { k: "Special data", v: r.specialCategory === true ? "Yes" : "" },
                { k: "Purpose", v: clip(tx(r, "purpose"), 120) },
              ]}
              actions={(r) => (
                <>
                  {str(r.status) === "draft" && (
                    <Go
                      quiet
                      busy={act.busy}
                      onClick={() =>
                        act.run(
                          `${B}/pia/${idOf(r)}/submit`,
                          "POST",
                          undefined,
                          "Sent for a decision.",
                        )
                      }
                    >
                      Send for a decision
                    </Go>
                  )}
                  {str(r.status) === "submitted" && (
                    <button
                      type="button"
                      className="text-sm text-navy underline"
                      onClick={() => setOpen(open === idOf(r) ? "" : idOf(r))}
                    >
                      Decide
                    </button>
                  )}
                </>
              )}
              body={(r) =>
                open === idOf(r) ? (
                  <div className="space-y-2 border-t border-line pt-2">
                    <Field
                      label="Your reasons"
                      area
                      rows={2}
                      value={note}
                      onChange={setNote}
                      max={1000}
                    />
                    <div className="flex gap-2">
                      <Go
                        busy={act.busy}
                        disabled={note.trim().length < 5}
                        onClick={() =>
                          act.run(
                            `${B}/pia/${idOf(r)}/decide`,
                            "POST",
                            { approve: true, note: note.trim() },
                            "Approved.",
                          )
                        }
                      >
                        Approve
                      </Go>
                      <Go
                        danger
                        busy={act.busy}
                        disabled={note.trim().length < 5}
                        onClick={() =>
                          act.run(
                            `${B}/pia/${idOf(r)}/decide`,
                            "POST",
                            { approve: false, note: note.trim() },
                            "Not approved.",
                          )
                        }
                      >
                        Do not approve
                      </Go>
                    </div>
                  </div>
                ) : null
              }
            />
          )}
        </Loaded>
        <Err a={act} />
      </Panel>
      <FormCard
        title="Write a new assessment"
        submit="Save the draft"
        busy={act.busy}
        disabled={
          f.title.trim().length < 3 ||
          !f.system.trim() ||
          f.purpose.trim().length < 10 ||
          !cats.length ||
          !goodRisks.length ||
          scoreBad
        }
        onSubmit={async () => {
          if (
            await act.run(
              `${B}/pia`,
              "POST",
              {
                title: f.title.trim(),
                systemName: f.system.trim(),
                purpose: f.purpose.trim(),
                dataCategories: cats,
                specialCategory: f.special,
                risks: goodRisks.map((r) => ({
                  risk: r.risk.trim(),
                  likelihood: intOr(r.likelihood),
                  impact: intOr(r.impact),
                  ...(r.mitigation.trim() ? { mitigation: r.mitigation.trim() } : {}),
                })),
              },
              "Draft saved.",
            )
          ) {
            setF({ title: "", system: "", purpose: "", special: false });
            setCats([]);
            setRisks([{ risk: "", likelihood: "3", impact: "3", mitigation: "" }]);
          }
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            label="Title"
            value={f.title}
            onChange={(v) => setF({ ...f, title: v })}
            max={160}
          />
          <Field
            label="System or tool"
            value={f.system}
            onChange={(v) => setF({ ...f, system: v })}
            max={120}
          />
        </div>
        <Field
          label="Why the data is needed"
          area
          rows={2}
          value={f.purpose}
          onChange={(v) => setF({ ...f, purpose: v })}
          max={1000}
        />
        <fieldset>
          <legend className="text-sm font-medium">What kinds of data</legend>
          <div className="mt-1 flex flex-wrap gap-2">
            {CATS.map((c) => (
              <label
                key={c.id}
                className="flex items-center gap-1 border border-line px-2 py-1 text-sm"
              >
                <input
                  type="checkbox"
                  checked={cats.includes(c.id)}
                  onChange={() =>
                    setCats(cats.includes(c.id) ? cats.filter((x) => x !== c.id) : [...cats, c.id])
                  }
                />
                {c.label}
              </label>
            ))}
          </div>
        </fieldset>
        <Check
          label="Includes special-category data (health, biometric, beliefs, children)"
          checked={f.special}
          onChange={(v) => setF({ ...f, special: v })}
        />
        <RowGrid
          label="What could go wrong"
          hint="Score likelihood and impact from 1 (very low) to 5 (very high)."
          rows={risks}
          onChange={setRisks}
          blank={{ risk: "", likelihood: "3", impact: "3", mitigation: "" }}
          max={20}
          addLabel="Add a risk"
          columns={[
            { key: "risk", head: "Risk" },
            { key: "likelihood", head: "Likely (1-5)", type: "number", width: "6rem" },
            { key: "impact", head: "Impact (1-5)", type: "number", width: "6rem" },
            { key: "mitigation", head: "What reduces it" },
          ]}
        />
        {scoreBad && (
          <p className="text-xs text-red-700">Scores must be whole numbers from 1 to 5.</p>
        )}
      </FormCard>
    </div>
  );
}

/* ---------- breach notices ---------- */
function Breach() {
  const q = useGet<unknown>(`${B}/breach`);
  const act = useAction(q.reload);
  const [f, setF] = useState({ incident: "", audience: "regulator", body: "", affected: "" });
  const o = rec(q.data);
  const notices = rowsIn(o, "notices");
  const incidents = rowsIn(o, "incidents", "open", "pending");
  const sweep = useAction(q.reload);
  return (
    <div className="space-y-4">
      <Aside>
        When personal data is exposed, the regulator and the people affected must be told. A notice
        is drafted by one person and approved by another before it is sent.
      </Aside>
      <Panel
        title="Breach board"
        action={
          <Go
            quiet
            busy={sweep.busy}
            onClick={() =>
              sweep.run(`${B}/breach/deadline-check`, "POST", undefined, "Deadlines checked.")
            }
          >
            Check the 72-hour deadline
          </Go>
        }
      >
        <Loaded q={q}>
          {() => (
            <>
              {incidents.length > 0 && (
                <AutoTable
                  rows={incidents}
                  caption="Incidents that involve personal data"
                  max={5}
                />
              )}
              <ItemList
                rows={notices}
                empty="No notices drafted."
                title={(r) => `Notice to ${words(tx(r, "audience"))}`}
                status={(r) => tx(r, "status")}
                meta={(r) => [
                  { k: "People affected", v: String(num(r.affected) || "") },
                  { k: "Drafted", v: stampOf(r.createdAt) },
                ]}
                actions={(r) => (
                  <>
                    {str(r.status) === "draft" && (
                      <Go
                        quiet
                        busy={act.busy}
                        onClick={() =>
                          act.run(
                            `${B}/breach/notices/${idOf(r)}/approve`,
                            "POST",
                            undefined,
                            "Approved.",
                          )
                        }
                      >
                        Approve
                      </Go>
                    )}
                    {str(r.status) === "approved" && (
                      <TwoStep
                        label="Send the notice"
                        sure="Yes, send it"
                        onYes={() =>
                          act.run(
                            `${B}/breach/notices/${idOf(r)}/send`,
                            "POST",
                            undefined,
                            "Notice sent.",
                          )
                        }
                      />
                    )}
                  </>
                )}
              />
            </>
          )}
        </Loaded>
        <Err a={act} />
        <Err a={sweep} />
      </Panel>
      <FormCard
        title="Draft a notice"
        submit="Save the draft"
        busy={act.busy}
        disabled={!f.incident || (!f.body.trim() && f.audience === "data_subjects")}
        onSubmit={async () => {
          if (
            await act.run(
              `${B}/breach/notices`,
              "POST",
              {
                incidentId: f.incident,
                audience: f.audience,
                body: f.body.trim() || undefined,
                affected: intOr(f.affected) ?? undefined,
              },
              "Draft saved.",
            )
          )
            setF({ ...f, body: "", affected: "" });
        }}
      >
        <Select
          label="Which incident"
          value={f.incident}
          onChange={(v) => setF({ ...f, incident: v })}
          none="Choose…"
          options={incidents.map((r) => ({ id: idOf(r), label: tx(r, "title") }))}
          hint={incidents.length ? undefined : "No incident that involves personal data is open."}
        />
        <Select
          label="Who is told"
          value={f.audience}
          onChange={(v) => setF({ ...f, audience: v })}
          options={[
            { id: "regulator", label: "The regulator" },
            { id: "data_subjects", label: "The people affected" },
          ]}
        />
        <NumberField
          label="How many people are affected"
          value={f.affected}
          onChange={(v) => setF({ ...f, affected: v })}
          min={0}
        />
        <Field
          label="Wording (optional for the regulator, needed for the people affected)"
          area
          rows={4}
          value={f.body}
          onChange={(v) => setF({ ...f, body: v })}
          max={4000}
        />
      </FormCard>
    </div>
  );
}

/* ---------- processors, transfers, objectives ---------- */
function Processors() {
  const q = useGet<unknown>(`${B}/processors`);
  const tr = useGet<unknown>(`${B}/transfers`);
  const [f, setF] = useState({
    name: "",
    service: "",
    country: "",
    tier: "medium",
    email: "",
    every: "365",
  });
  const [cats, setCats] = useState("");
  const [open, setOpen] = useState("");
  const [signed, setSigned] = useState("");
  const [exp, setExp] = useState("");
  const act = useAction(() => {
    q.reload();
    tr.reload();
    setOpen("");
  });
  const rows = rowsIn(q.data, "processors", "items");
  const cl = lines(cats.replace(/,/g, "\n"));
  return (
    <div className="space-y-4">
      <Panel
        title="Outside processors of personal data"
        note="Every company that handles personal data for the institution needs a signed agreement and a regular review."
      >
        <Loaded q={q}>
          {() => (
            <ItemList
              rows={rows}
              empty="No processors recorded."
              tone={(r) => (!r.agreementSignedOn && !r.signedOn ? "warn" : undefined)}
              title={(r) => str(r.name)}
              status={(r) => (r.retiredAt ? "retired" : tx(r, "riskTier"))}
              meta={(r) => [
                { k: "Service", v: tx(r, "service") },
                { k: "Country", v: tx(r, "country") },
                { k: "Agreement", v: stampOf(r.agreementSignedOn ?? r.signedOn) || "None" },
                { k: "Next review", v: stampOf(r.nextReviewAt) },
              ]}
              actions={(r) =>
                !r.retiredAt && (
                  <>
                    <button
                      type="button"
                      className="text-sm text-navy underline"
                      onClick={() => setOpen(open === idOf(r) ? "" : idOf(r))}
                    >
                      Record the agreement
                    </button>
                    <Go
                      quiet
                      busy={act.busy}
                      onClick={() =>
                        act.run(
                          `${B}/processors/${idOf(r)}/reviewed`,
                          "POST",
                          undefined,
                          "Review recorded.",
                        )
                      }
                    >
                      Reviewed today
                    </Go>
                    <TwoStep
                      danger
                      label="Retire"
                      sure="Yes, retire"
                      onYes={() =>
                        act.run(
                          `${B}/processors/${idOf(r)}/retire`,
                          "POST",
                          undefined,
                          "Processor retired.",
                        )
                      }
                    />
                  </>
                )
              }
              body={(r) =>
                open === idOf(r) ? (
                  <div className="space-y-2 border-t border-line pt-2">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="block text-sm font-medium">
                        Signed on
                        <input
                          type="date"
                          className="input mt-1 w-full"
                          value={signed}
                          onChange={(e) => setSigned(e.target.value)}
                        />
                      </label>
                      <label className="block text-sm font-medium">
                        Expires (optional)
                        <input
                          type="date"
                          className="input mt-1 w-full"
                          value={exp}
                          onChange={(e) => setExp(e.target.value)}
                        />
                      </label>
                    </div>
                    <Go
                      busy={act.busy}
                      disabled={!signed}
                      onClick={() =>
                        act.run(
                          `${B}/processors/${idOf(r)}/agreement`,
                          "POST",
                          { signedOn: dayIso(signed), ...(exp ? { expiresOn: dayIso(exp) } : {}) },
                          "Agreement recorded.",
                        )
                      }
                    >
                      Save
                    </Go>
                  </div>
                ) : null
              }
            />
          )}
        </Loaded>
        <Err a={act} />
      </Panel>
      <FormCard
        title="Add a processor"
        submit="Add it"
        busy={act.busy}
        disabled={f.name.trim().length < 2 || !f.service.trim() || !f.country.trim() || !cl.length}
        onSubmit={async () => {
          if (
            await act.run(
              `${B}/processors`,
              "POST",
              {
                name: f.name.trim(),
                service: f.service.trim(),
                dataCategories: cl,
                country: f.country.trim(),
                riskTier: f.tier,
                contactEmail: f.email.trim() || undefined,
                reviewEveryDays: intOr(f.every) ?? undefined,
              },
              "Processor added.",
            )
          ) {
            setF({ name: "", service: "", country: "", tier: "medium", email: "", every: "365" });
            setCats("");
          }
        }}
      >
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Company" value={f.name} onChange={(v) => setF({ ...f, name: v })} />
          <Field
            label="What they do for us"
            value={f.service}
            onChange={(v) => setF({ ...f, service: v })}
          />
          <Field
            label="Country where data is held"
            value={f.country}
            onChange={(v) => setF({ ...f, country: v })}
          />
        </div>
        <Field
          label="Kinds of data they hold"
          value={cats}
          onChange={setCats}
          hint="Separate with commas, e.g. contact, academic."
        />
        <div className="grid gap-3 sm:grid-cols-3">
          <Select
            label="Risk"
            value={f.tier}
            onChange={(v) => setF({ ...f, tier: v })}
            options={[
              { id: "low", label: "Low" },
              { id: "medium", label: "Medium" },
              { id: "high", label: "High" },
            ]}
          />
          <Field
            label="Contact e-mail (optional)"
            value={f.email}
            onChange={(v) => setF({ ...f, email: v })}
            type="email"
          />
          <NumberField
            label="Review every"
            suffix="days"
            value={f.every}
            onChange={(v) => setF({ ...f, every: v })}
            min={30}
          />
        </div>
      </FormCard>
      <Transfers
        rows={processorOptions(rows)}
        q={tr}
        onDone={() => {
          q.reload();
          tr.reload();
        }}
      />
    </div>
  );
}
const processorOptions = (rows: ReturnType<typeof rowsIn>) =>
  rows
    .filter((r) => !r.retiredAt)
    .map((r) => ({ id: idOf(r), label: `${str(r.name)} (${tx(r, "country")})` }));

const MECH = [
  { id: "adequacy", label: "The country has an adequacy decision" },
  { id: "standard_clauses", label: "Standard contract clauses" },
  { id: "binding_rules", label: "Binding corporate rules" },
  { id: "consent", label: "Explicit consent" },
  { id: "none", label: "None yet" },
];
function Transfers({
  rows,
  q,
  onDone,
}: {
  rows: { id: string; label: string }[];
  q: { data: unknown; reload: () => void; busy: boolean; err: string };
  onDone: () => void;
}) {
  const [f, setF] = useState({
    processor: "",
    country: "",
    mech: "standard_clauses",
    safeguards: "",
  });
  const [note, setNote] = useState("");
  const [open, setOpen] = useState("");
  const act = useAction(() => {
    onDone();
    setOpen("");
  });
  const list = rowsIn(q.data, "transfers", "items");
  return (
    <Panel
      title="Sending personal data to another country"
      note="Each transfer abroad needs a legal basis and a decision by a second person."
    >
      <ItemList
        rows={list}
        empty="No transfers recorded."
        title={(r) => `To ${tx(r, "country")}`}
        status={(r) => tx(r, "status")}
        meta={(r) => [
          { k: "Basis", v: words(tx(r, "mechanism")) },
          { k: "Safeguards", v: clip(tx(r, "safeguards"), 120) },
        ]}
        actions={(r) =>
          str(r.status) === "requested" && (
            <button
              type="button"
              className="text-sm text-navy underline"
              onClick={() => setOpen(open === idOf(r) ? "" : idOf(r))}
            >
              Decide
            </button>
          )
        }
        body={(r) =>
          open === idOf(r) ? (
            <div className="space-y-2 border-t border-line pt-2">
              <Field label="Reasons" value={note} onChange={setNote} max={500} />
              <div className="flex gap-2">
                <Go
                  busy={act.busy}
                  disabled={note.trim().length < 5}
                  onClick={() =>
                    act.run(
                      `${B}/transfers/${idOf(r)}/decide`,
                      "POST",
                      { approve: true, note: note.trim() },
                      "Approved.",
                    )
                  }
                >
                  Approve
                </Go>
                <Go
                  danger
                  busy={act.busy}
                  disabled={note.trim().length < 5}
                  onClick={() =>
                    act.run(
                      `${B}/transfers/${idOf(r)}/decide`,
                      "POST",
                      { approve: false, note: note.trim() },
                      "Refused.",
                    )
                  }
                >
                  Refuse
                </Go>
              </div>
            </div>
          ) : null
        }
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <Select
          label="Processor"
          value={f.processor}
          onChange={(v) => setF({ ...f, processor: v })}
          none="Choose…"
          options={rows}
        />
        <Field label="Country" value={f.country} onChange={(v) => setF({ ...f, country: v })} />
      </div>
      <Select
        label="Legal basis"
        value={f.mech}
        onChange={(v) => setF({ ...f, mech: v })}
        options={MECH}
      />
      <Field
        label="Safeguards in place"
        area
        rows={2}
        value={f.safeguards}
        onChange={(v) => setF({ ...f, safeguards: v })}
        max={1000}
      />
      <Go
        busy={act.busy}
        disabled={!f.processor || !f.country.trim() || f.safeguards.trim().length < 10}
        onClick={async () => {
          if (
            await act.run(
              `${B}/transfers`,
              "POST",
              {
                processorId: f.processor,
                country: f.country.trim(),
                mechanism: f.mech,
                safeguards: f.safeguards.trim(),
              },
              "Transfer requested.",
            )
          )
            setF({ processor: "", country: "", mech: "standard_clauses", safeguards: "" });
        }}
      >
        Request approval
      </Go>
      <Err a={act} />
    </Panel>
  );
}

function Objectives() {
  const q = useGet<unknown>(`${B}/objectives`);
  const [f, setF] = useState({ system: "", tier: "medium", rpo: "60", rto: "240" });
  const act = useAction(q.reload);
  const rows = rowsIn(q.data, "objectives", "systems", "items");
  return (
    <div className="space-y-4">
      <Aside>
        Two numbers for each system: how much recent data we can afford to lose (RPO) and how long
        we can afford to be down (RTO). They set how often backups run and how fast recovery must
        be.
      </Aside>
      <Panel title="Recovery targets">
        <Loaded q={q}>
          {() => (
            <ItemList
              rows={rows}
              empty="No targets set."
              title={(r) => tx(r, "systemName", "name")}
              status={(r) => (r.approvedAt ? "approved" : "waiting")}
              meta={(r) => [
                { k: "Importance", v: words(tx(r, "tier")) },
                { k: "Data we can lose", v: `${num(r.rpoMinutes)} min` },
                { k: "Time we can be down", v: `${num(r.rtoMinutes)} min` },
                { k: "Proven", v: r.met === true ? "Yes" : r.met === false ? "Not yet" : "" },
              ]}
              actions={(r) =>
                !r.approvedAt && (
                  <Go
                    quiet
                    busy={act.busy}
                    onClick={() =>
                      act.run(`${B}/objectives/${idOf(r)}/approve`, "POST", undefined, "Approved.")
                    }
                  >
                    Approve
                  </Go>
                )
              }
            />
          )}
        </Loaded>
        <Err a={act} />
      </Panel>
      <FormCard
        title="Set a target"
        submit="Save it"
        busy={act.busy}
        disabled={!f.system.trim() || (intOr(f.rpo) ?? -1) < 0 || (intOr(f.rto) ?? 0) < 1}
        onSubmit={() =>
          act.run(
            `${B}/objectives`,
            "POST",
            {
              systemName: f.system.trim(),
              tier: f.tier,
              rpoMinutes: intOr(f.rpo),
              rtoMinutes: intOr(f.rto),
            },
            "Target saved; a second person must approve it.",
          )
        }
      >
        <div className="grid gap-3 sm:grid-cols-4">
          <Field label="System" value={f.system} onChange={(v) => setF({ ...f, system: v })} />
          <Select
            label="Importance"
            value={f.tier}
            onChange={(v) => setF({ ...f, tier: v })}
            options={[
              { id: "low", label: "Low" },
              { id: "medium", label: "Medium" },
              { id: "high", label: "High" },
            ]}
          />
          <NumberField
            label="Data we can lose"
            suffix="min"
            value={f.rpo}
            onChange={(v) => setF({ ...f, rpo: v })}
            min={0}
          />
          <NumberField
            label="Time we can be down"
            suffix="min"
            value={f.rto}
            onChange={(v) => setF({ ...f, rto: v })}
            min={1}
          />
        </div>
      </FormCard>
    </div>
  );
}

const PARTS = [
  { id: "keys", label: "Keys" },
  { id: "scans", label: "Security scans" },
  { id: "pen", label: "Penetration tests" },
  { id: "backups", label: "Backups" },
  { id: "pia", label: "Privacy impact assessments" },
  { id: "breach", label: "Breach notices" },
  { id: "proc", label: "Processors and transfers" },
  { id: "obj", label: "Recovery targets" },
];
export default function SecAssurance() {
  const [part, setPart] = useState("keys");
  return (
    <div className="space-y-5">
      <Select label="Work on" value={part} onChange={setPart} options={PARTS} />
      {part === "keys" && <Keys />}
      {part === "scans" && <Scans />}
      {part === "pen" && <Pentests />}
      {part === "backups" && <Backups />}
      {part === "pia" && <Pia />}
      {part === "breach" && <Breach />}
      {part === "proc" && <Processors />}
      {part === "obj" && <Objectives />}
    </div>
  );
}
