// Routes called: GET /registry-b6-ict/patches; POST /patches, /patches/import-audit, /patches/remind, /patches/:id/decide
import { useState } from "react";
import { Loaded, useGet, day, words } from "../ui51";
import { Card, Field, Figure, FigureRow } from "../ui56";
import { Banner, Empty, ToneBadge } from "../ui57";
import { ActionButton, DateBox, SelectField } from "../b3shared";
import { Item, inputDate, useDo } from "../b6shared/b6kit";

const BASE = "/registry-b6-ict";
type P = {
  id: string;
  component: string;
  kind: string;
  installed: string;
  fixedIn: string | null;
  severity: string;
  advisory: string | null;
  found: string;
  dueAt: string;
  status: string;
  owner: string | null;
  note: string | null;
  decidedBy: string | null;
  state: string;
  days: number;
};
type Board = {
  options: {
    severities: { id: string; label: string; days: number }[];
    kinds: string[];
    statuses: { id: string; label: string }[];
    maxAcceptDays: number;
  };
  canWork: boolean;
  bySeverity: { severity: string; label: string; open: number; overdue: number }[];
  items: P[];
};
const sevTone = (s: string) =>
  (s === "critical" || s === "high" ? "danger" : s === "medium" ? "warn" : "neutral") as
    | "danger"
    | "warn"
    | "neutral";

export default function PatchPanel() {
  const [show, setShow] = useState("open");
  const q = useGet<Board>(`${BASE}/patches${show === "open" ? "?status=open" : ""}`);
  const act = useDo(q.reload);
  const [mode, setMode] = useState<"" | "add" | "import">("");
  return (
    <Loaded q={q}>
      {(d) => (
        <div className="space-y-4">
          {act.view}
          <FigureRow>
            {d.bySeverity.map((s) => (
              <Figure
                key={s.severity}
                label={`${s.label} open`}
                value={s.open}
                hint={s.overdue ? `${s.overdue} overdue` : undefined}
                tone={s.overdue ? "danger" : undefined}
              />
            ))}
          </FigureRow>
          <p className="text-xs text-ink/60">
            Fix within: {d.options.severities.map((s) => `${s.label} ${s.days} days`).join(" · ")}
          </p>
          <div className="flex flex-wrap gap-3">
            {d.canWork && (
              <ActionButton
                kind={mode === "add" ? "plain" : "primary"}
                onClick={() => setMode(mode === "add" ? "" : "add")}
              >
                Track a patch
              </ActionButton>
            )}
            {d.canWork && (
              <ActionButton kind="plain" onClick={() => setMode(mode === "import" ? "" : "import")}>
                Import npm audit
              </ActionButton>
            )}
            {d.canWork && (
              <ActionButton
                kind="plain"
                busy={act.busy}
                onClick={() =>
                  void act.run(`${BASE}/patches/remind`, "POST", {}, "Owners reminded.")
                }
              >
                Remind owners
              </ActionButton>
            )}
            <SelectField
              label=""
              value={show}
              options={[
                { id: "open", label: "Open items" },
                { id: "", label: "Everything" },
              ]}
              onChange={setShow}
            />
          </div>
          {mode === "add" && (
            <Add
              d={d}
              done={() => {
                setMode("");
                q.reload();
              }}
            />
          )}
          {mode === "import" && (
            <Import
              done={() => {
                setMode("");
                q.reload();
              }}
            />
          )}
          {d.items.length === 0 && (
            <Empty>Nothing to patch. Import an npm audit or track an update by hand.</Empty>
          )}
          {d.items.map((p) => (
            <Row key={p.id} p={p} d={d} reload={q.reload} />
          ))}
        </div>
      )}
    </Loaded>
  );
}
function Row({ p, d, reload }: { p: P; d: Board; reload: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <Item
      title={`${p.component} ${p.installed}`}
      sub={`${p.kind} · found ${day(p.found)}${p.fixedIn ? ` · fixed in ${p.fixedIn}` : ""}${p.advisory ? ` · ${p.advisory}` : ""}`}
      badges={
        <>
          <ToneBadge text={p.severity} tone={sevTone(p.severity)} />
          <ToneBadge
            text={
              p.state === "closed"
                ? words(p.status)
                : p.state === "overdue"
                  ? `${-p.days} days late`
                  : `${p.days} days left`
            }
            tone={
              p.state === "overdue"
                ? "danger"
                : p.state === "due_soon"
                  ? "warn"
                  : p.state === "closed"
                    ? "ok"
                    : "neutral"
            }
          />
        </>
      }
      actions={
        d.canWork && (p.status === "open" || p.status === "scheduled") ? (
          <button
            type="button"
            className="min-h-[44px] text-sm underline"
            onClick={() => setOpen(!open)}
          >
            {open ? "Close" : "Record a decision"}
          </button>
        ) : undefined
      }
    >
      {p.note && (
        <p className="text-ink/70">
          {p.note}
          {p.decidedBy ? ` — ${p.decidedBy}` : ""}
        </p>
      )}
      {open && (
        <Decide
          p={p}
          max={d.options.maxAcceptDays}
          done={() => {
            setOpen(false);
            reload();
          }}
        />
      )}
    </Item>
  );
}
function Decide({ p, max, done }: { p: P; max: number; done: () => void }) {
  const [s, setS] = useState("applied");
  const [n, setN] = useState("");
  const [until, setUntil] = useState(inputDate(30));
  const act = useDo(done);
  const min = s === "applied" || s === "scheduled" ? 5 : 30;
  const why =
    n.trim().length < min
      ? `Write at least ${min} characters.`
      : s === "accepted_risk" && !until
        ? "Choose until when."
        : "";
  return (
    <div className="space-y-2 border-t border-line pt-2">
      {act.view}
      <div className="grid gap-3 sm:grid-cols-2">
        <SelectField
          label="Decision"
          value={s}
          options={[
            { id: "applied", label: "Applied" },
            { id: "scheduled", label: "Scheduled" },
            { id: "not_affected", label: "Not affected" },
            { id: "accepted_risk", label: "Accept the risk for now" },
          ]}
          onChange={setS}
        />
        {s === "accepted_risk" && (
          <DateBox
            label={`Review again on (within ${max} days)`}
            value={until}
            onChange={setUntil}
          />
        )}
      </div>
      {s === "accepted_risk" && p.severity === "critical" && (
        <Banner tone="warn" title="Critical">
          Only the Principal can accept the risk of a critical issue.
        </Banner>
      )}
      <Field
        label={s === "applied" ? "What was done" : "Why"}
        area
        rows={2}
        value={n}
        onChange={setN}
        max={1500}
      />
      <ActionButton
        busy={act.busy}
        disabled={!!why}
        why={why}
        onClick={() =>
          void act.run(
            `${BASE}/patches/${p.id}/decide`,
            "POST",
            {
              status: s,
              note: n,
              until: s === "accepted_risk" ? new Date(`${until}T12:00:00`).toISOString() : null,
            },
            "Recorded.",
          )
        }
      >
        Save decision
      </ActionButton>
    </div>
  );
}
function Add({ d, done }: { d: Board; done: () => void }) {
  const [f, setF] = useState({
    component: "",
    kind: "npm",
    installed: "",
    fixedIn: "",
    severity: "medium",
    advisory: "",
  });
  const act = useDo(done);
  const why =
    f.component.trim().length < 2
      ? "Name the component."
      : !f.installed.trim()
        ? "Enter the installed version."
        : "";
  return (
    <Card title="Track a patch">
      {act.view}
      <div className="grid gap-3 sm:grid-cols-3">
        <Field
          label="Component"
          value={f.component}
          onChange={(v) => setF({ ...f, component: v })}
        />
        <SelectField
          label="Kind"
          value={f.kind}
          options={d.options.kinds.map((k) => ({ id: k, label: k }))}
          onChange={(v) => setF({ ...f, kind: v })}
        />
        <SelectField
          label="Severity"
          value={f.severity}
          options={d.options.severities.map((s) => ({
            id: s.id,
            label: `${s.label} (${s.days} days)`,
          }))}
          onChange={(v) => setF({ ...f, severity: v })}
        />
        <Field
          label="Installed version"
          value={f.installed}
          onChange={(v) => setF({ ...f, installed: v })}
        />
        <Field label="Fixed in" value={f.fixedIn} onChange={(v) => setF({ ...f, fixedIn: v })} />
        <Field
          label="Advisory link or id"
          value={f.advisory}
          onChange={(v) => setF({ ...f, advisory: v })}
        />
      </div>
      <ActionButton
        busy={act.busy}
        disabled={!!why}
        why={why}
        onClick={() =>
          void act.run(
            `${BASE}/patches`,
            "POST",
            { ...f, fixedIn: f.fixedIn || null, advisory: f.advisory || null },
            "Tracked.",
          )
        }
      >
        Track
      </ActionButton>
    </Card>
  );
}
function Import({ done }: { done: () => void }) {
  const [t, setT] = useState("");
  const act = useDo(done);
  return (
    <Card title="Import npm audit">
      {act.view}
      <p className="text-sm text-ink/70">
        Run <code>npm audit --json</code> in the backend and frontend folders and paste the output.
        Items already tracked are skipped.
      </p>
      <label className="block text-sm font-medium">
        Output
        <textarea
          className="input mt-1 min-h-[120px] w-full font-mono text-xs"
          value={t}
          onChange={(e) => setT(e.target.value)}
        />
      </label>
      <ActionButton
        busy={act.busy}
        disabled={t.trim().length < 10}
        why="Paste the audit output."
        onClick={() =>
          void act.run(`${BASE}/patches/import-audit`, "POST", { text: t }, "Imported.")
        }
      >
        Import
      </ActionButton>
    </Card>
  );
}
