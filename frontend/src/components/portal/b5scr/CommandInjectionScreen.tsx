// B5 SCR-010 — command injection review: scan the server source for process-spawning and code-evaluating calls, then triage each.
// Routes called: GET /registry-b5-scr/command-injection/sinks; POST /command-injection/scan, /command-injection/sinks/:id/triage
import { useState } from "react";
import { Loaded, Notice, useAction, useGet, when, words } from "../ui51";
import { Card, Field, Figure, FigureRow } from "../ui56";
import { Banner, DataTable, Hint, PageHeader, ToneBadge, type Column } from "../ui57";
import { ActionButton, SelectField } from "../b3shared";

const BASE = "/registry-b5-scr";
type Sink = {
  id: string;
  file: string;
  line: number;
  pattern: string;
  snippet: string;
  dynamicArg: boolean;
  risk: string;
  status: string;
  rationale: string | null;
  reviewedBy: string;
  reviewedAt: string | null;
  firstSeenAt: string;
};
type Data = {
  items: Sink[];
  lastScan: {
    ranAt: string;
    filesScanned: number;
    sinksFound: number;
    newSinks: number;
    goneSinks: number;
  } | null;
  tally: { open: number; openHigh: number; fixRequired: number; acceptedSafe: number };
};
const RISK: Record<string, "danger" | "warn" | "neutral"> = {
  high: "danger",
  medium: "warn",
  low: "neutral",
};
const ST: Record<string, string> = {
  open: "Needs review",
  accepted_safe: "Accepted as safe",
  fix_required: "Fix required",
  fixed: "Fixed",
  gone: "No longer in the code",
};
const PATTERN: Record<string, string> = {
  child_process: "Imports child_process",
  exec: "Runs a command",
  spawn: "Starts a process",
  eval: "Evaluates code dynamically",
  new_function: "Function constructor",
  vm: "Node vm module",
};

export default function CommandInjectionScreen() {
  const [status, setStatus] = useState("open");
  const [sel, setSel] = useState<string | null>(null);
  const q = useGet<Data>(`${BASE}/command-injection/sinks?status=${status}`, [status]);
  const act = useAction(() => q.reload());
  return (
    <div className="space-y-4">
      <PageHeader
        title="Command injection review"
        intro="Finds the places in the server code that start a process or evaluate text as code, and rates each by whether the argument can be influenced from outside. High-risk ones can only be accepted as safe by a Super Admin. A changed line shows up as a new item that needs a fresh review."
      />
      <Loaded q={q}>
        {(d) => (
          <>
            <FigureRow>
              <Figure label="Needs review" value={d.tally.open} />
              <Figure label="High risk, unreviewed" value={d.tally.openHigh} />
              <Figure label="Fix required" value={d.tally.fixRequired} />
              <Figure label="Accepted as safe" value={d.tally.acceptedSafe} />
            </FigureRow>
            <div className="flex flex-wrap items-end gap-3">
              <ActionButton
                busy={act.busy}
                onClick={() =>
                  void act.run(`${BASE}/command-injection/scan`, "POST", {}, "Scan finished.")
                }
              >
                {d.lastScan ? "Scan again" : "Run the first scan"}
              </ActionButton>
              <SelectField
                label="Show"
                value={status}
                onChange={(v) => {
                  setStatus(v);
                  setSel(null);
                }}
                options={[
                  { id: "open", label: "Needs review" },
                  { id: "fix_required", label: "Fix required" },
                  { id: "accepted_safe", label: "Accepted as safe" },
                  { id: "fixed", label: "Fixed" },
                  { id: "gone", label: "No longer in the code" },
                  { id: "all", label: "Everything" },
                ]}
              />
              <Notice msg={act.msg} err={act.err} />
            </div>
            {d.lastScan ? (
              <Hint>
                Last scan {when(d.lastScan.ranAt)}: {d.lastScan.filesScanned} files,{" "}
                {d.lastScan.sinksFound} sinks, {d.lastScan.newSinks} new, {d.lastScan.goneSinks}{" "}
                gone.
              </Hint>
            ) : (
              <Banner tone="warn" title="Nothing has been scanned yet">
                Run the first scan to list the sinks.
              </Banner>
            )}
            <DataTable
              caption="Sinks in the server code"
              rows={d.items}
              rowKey={(s) => s.id}
              empty="Nothing in this view."
              columns={
                [
                  {
                    key: "r",
                    head: "Risk",
                    cell: (s) => (
                      <ToneBadge text={words(s.risk)} tone={RISK[s.risk] ?? "neutral"} />
                    ),
                    sort: (s) => ["high", "medium", "low"].indexOf(s.risk),
                  },
                  {
                    key: "w",
                    head: "Where",
                    cell: (s) => (
                      <button
                        type="button"
                        className="min-h-[44px] text-left underline"
                        onClick={() => setSel(s.id)}
                      >
                        {s.file}:{s.line}
                      </button>
                    ),
                    sort: (s) => s.file,
                  },
                  {
                    key: "p",
                    head: "What",
                    cell: (s) =>
                      `${PATTERN[s.pattern] ?? s.pattern}${s.dynamicArg ? " · argument is not a fixed string" : ""}`,
                  },
                  {
                    key: "s",
                    head: "Status",
                    cell: (s) => ST[s.status] ?? words(s.status),
                    sort: (s) => s.status,
                  },
                ] as Column<Sink>[]
              }
            />
            {sel && d.items.find((s) => s.id === sel) && (
              <Triage
                key={sel}
                s={d.items.find((s) => s.id === sel)!}
                onClose={() => setSel(null)}
                onDone={q.reload}
              />
            )}
          </>
        )}
      </Loaded>
    </div>
  );
}
function Triage({ s, onClose, onDone }: { s: Sink; onClose: () => void; onDone: () => void }) {
  const [note, setNote] = useState("");
  const act = useAction(onDone);
  const high = s.risk === "high";
  const post = (to: string, ok: string) =>
    void act.run(
      `${BASE}/command-injection/sinks/${s.id}/triage`,
      "POST",
      { to, rationale: note },
      ok,
    );
  const need = high ? 60 : 20;
  const ok = note.trim().length >= need;
  return (
    <Card
      title={`${s.file}:${s.line}`}
      action={
        <button type="button" className="min-h-[44px] text-sm underline" onClick={onClose}>
          Close
        </button>
      }
    >
      <pre className="overflow-auto whitespace-pre-wrap bg-black/5 p-2 text-xs">{s.snippet}</pre>
      <p className="mt-1 text-xs text-ink/70">
        First seen {when(s.firstSeenAt)}
        {s.reviewedAt ? ` · last reviewed by ${s.reviewedBy} on ${when(s.reviewedAt)}` : ""}
      </p>
      {s.rationale && <p className="mt-1 text-sm">Reason given: {s.rationale}</p>}
      {s.status !== "gone" && (
        <div className="mt-3 space-y-3 border-t pt-3">
          {high && (
            <Banner tone="danger" title="High risk">
              Only a Super Admin can accept this as safe, and the reason must say what input reaches
              it and why it cannot be controlled (60 characters).
            </Banner>
          )}
          <Field
            label="Reason"
            value={note}
            onChange={setNote}
            area
            rows={3}
            max={3000}
            hint={`At least ${need} characters.`}
          />
          <div className="flex flex-wrap items-center gap-3">
            <ActionButton
              busy={act.busy}
              disabled={!ok}
              why={`Write at least ${need} characters.`}
              onClick={() => post("accepted_safe", "Accepted as safe.")}
            >
              Accept as safe
            </ActionButton>
            <ActionButton
              kind="warn"
              busy={act.busy}
              disabled={!ok}
              why="Write at least 20 characters."
              onClick={() => post("fix_required", "Marked as needing a fix.")}
            >
              Needs a fix
            </ActionButton>
            {s.status === "fix_required" && (
              <ActionButton
                kind="plain"
                busy={act.busy}
                disabled={!ok}
                why="Write at least 20 characters."
                onClick={() => post("fixed", "Marked fixed.")}
              >
                Mark fixed
              </ActionButton>
            )}
            <Notice msg={act.msg} err={act.err} />
          </div>
        </div>
      )}
    </Card>
  );
}
