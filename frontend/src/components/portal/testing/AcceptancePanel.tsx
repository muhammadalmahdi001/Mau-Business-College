// A62 TST039 — user acceptance: people carry out written scenarios for their own role and record whether each one worked.
// Real routes (under /registry-tst46/user-acceptance): GET /scenarios, POST /results, GET /summary (staff only).
import { useMemo, useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Meter } from "../ui56";
import { Banner, Segmented, asArr, label as words, num, rec, str, type Rec } from "../ui57";
import { Go } from "../ui59";
import { Field } from "../ui56";
import { Section, Stat, Stats } from "../ui62";
import { TOOL } from "./packRoutes";

type Outcome = "pass" | "fail" | "blocked";
const OUTCOMES: { id: Outcome; label: string }[] = [
  { id: "pass", label: "It worked" },
  { id: "fail", label: "It went wrong" },
  { id: "blocked", label: "I could not try it" },
];

function ScenarioCard({
  s,
  staff,
  done,
  onSaved,
}: {
  s: Rec;
  staff: boolean;
  done?: string;
  onSaved: (o: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [outcome, setOutcome] = useState<Outcome>("pass");
  const [note, setNote] = useState("");
  const act = useAction(() => {
    setOpen(false);
    setNote("");
    onSaved(outcome);
  });
  const steps = asArr<string>(s.steps).map((x) => str(x));
  const problem =
    outcome !== "pass" && note.trim().length < 10
      ? "Say what went wrong (at least 10 characters)."
      : "";
  return (
    <li className="border border-line bg-white p-3 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-medium">{str(s.title)}</p>
          <p className="text-xs text-ink/60">
            {words(str(s.role))}
            {s.feature ? ` · feature ${str(s.feature)}` : ""}
            {s.route ? ` · starts at ${str(s.route)}` : ""}
          </p>
        </div>
        {done && (
          <span
            className={`border px-2 py-0.5 text-xs ${done === "pass" ? "border-forest/40 bg-forest/5" : done === "fail" ? "border-red-300 bg-red-50" : "border-gold/60 bg-gold/5"}`}
          >
            {done === "pass" ? "Passed" : done === "fail" ? "Failed" : "Blocked"}
          </span>
        )}
      </div>
      <ol className="mt-2 list-decimal space-y-0.5 pl-5">
        {steps.map((x, i) => (
          <li key={i}>{x}</li>
        ))}
      </ol>
      <p className="mt-2 text-ink/80">
        <span className="font-medium">You should see:</span> {str(s.expected)}
      </p>
      {!open ? (
        <div className="mt-2">
          <Go quiet onClick={() => setOpen(true)}>
            {done ? "Record another result" : "Record my result"}
          </Go>
        </div>
      ) : (
        <form
          className="mt-3 space-y-3 border-t border-line pt-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!problem)
              void act.run(
                TOOL.uatResults,
                "POST",
                {
                  scenarioId: str(s.id),
                  outcome,
                  ...(note.trim() ? { note: note.trim().slice(0, 1000) } : {}),
                },
                "Result recorded.",
              );
          }}
        >
          <Segmented name="Outcome" value={outcome} onChange={setOutcome} options={OUTCOMES} />
          <Field
            label={outcome === "pass" ? "Anything to add? (optional)" : "What happened?"}
            area
            rows={3}
            value={note}
            onChange={setNote}
            max={1000}
          />
          {problem && <p className="text-xs text-ink/60">{problem}</p>}
          <div className="flex flex-wrap items-center gap-3">
            <Go type="submit" busy={act.busy} disabled={!!problem}>
              Save result
            </Go>
            <Go quiet onClick={() => setOpen(false)}>
              Cancel
            </Go>
            {act.err && (
              <span role="alert" className="text-xs text-red-700">
                {act.err}
              </span>
            )}
          </div>
        </form>
      )}
      {act.msg && (
        <p role="status" className="mt-2 text-xs text-forest">
          {act.msg}
        </p>
      )}
      {staff && <p className="mt-1 text-xs text-ink/50">Staff can record on behalf of any role.</p>}
    </li>
  );
}

function Summary() {
  const q = useGet<unknown>("/registry-tst46/user-acceptance/summary");
  return (
    <Loaded q={q}>
      {(raw) => {
        const s = rec(raw);
        const total = num(s.total);
        const roles = asArr<Rec>(s.byRole).filter((r) => num(r.total) > 0);
        return (
          <Section
            title="Where acceptance stands"
            note="Each scenario counts by its latest result."
          >
            <Stats>
              <Stat label="Scenarios" value={total} />
              <Stat label="Passed" value={num(s.pass)} tone="ok" />
              <Stat
                label="Failed or blocked"
                value={num(s.fail) + num(s.blocked)}
                tone={num(s.fail) + num(s.blocked) ? "danger" : "ok"}
              />
              <Stat
                label="Not tried yet"
                value={num(s.notRun)}
                tone={num(s.notRun) ? "warn" : "ok"}
              />
            </Stats>
            <Meter
              label={`${num(s.pass)} of ${total} scenarios passed`}
              value={num(s.pass)}
              max={Math.max(1, total)}
            />
            {s.signOff === true ? (
              <Banner tone="ok" title="Ready to sign off">
                Every scenario has passed.
              </Banner>
            ) : (
              <Banner tone="warn" title="Not ready to sign off">
                Acceptance needs every scenario to pass.
              </Banner>
            )}
            <ul className="space-y-1">
              {roles.map((r) => (
                <li key={str(r.role)}>
                  <div className="flex justify-between text-xs">
                    <span>{words(str(r.role))}</span>
                    <span>
                      {num(r.pass)} of {num(r.total)}
                    </span>
                  </div>
                  <Meter
                    label={`${words(str(r.role))}: ${num(r.pass)} of ${num(r.total)}`}
                    value={num(r.pass)}
                    max={Math.max(1, num(r.total))}
                  />
                </li>
              ))}
            </ul>
          </Section>
        );
      }}
    </Loaded>
  );
}

export default function AcceptancePanel({ staff }: { staff: boolean }) {
  const [role, setRole] = useState("all");
  const [seen, setSeen] = useState<Record<string, string>>({});
  const [n, setN] = useState(0);
  const q = useGet<unknown>("/registry-tst46/user-acceptance/scenarios", [n]);
  const rows = asArr<Rec>(q.data);
  const roles = useMemo(() => [...new Set(rows.map((r) => str(r.role)))], [rows]);
  const shown = rows.filter((r) => role === "all" || str(r.role) === role);
  return (
    <div className="space-y-4">
      <Banner tone="neutral" title="How this works">
        Follow the steps exactly as written, then say whether what you saw matched. Honest “went
        wrong” results are what make this useful.
      </Banner>
      {staff && <Summary key={n} />}
      <Section
        title="Scenarios"
        note={
          staff ? "All roles. Choose one to filter." : "Only the scenarios written for your role."
        }
      >
        {staff && roles.length > 1 && (
          <Segmented
            name="Role"
            value={role}
            onChange={setRole}
            options={[
              { id: "all", label: "All roles", count: rows.length },
              ...roles.map((r) => ({
                id: r,
                label: words(r),
                count: rows.filter((x) => str(x.role) === r).length,
              })),
            ]}
          />
        )}
        <Loaded q={q}>
          {() =>
            shown.length ? (
              <ul className="space-y-3">
                {shown.map((s) => (
                  <ScenarioCard
                    key={str(s.id)}
                    s={s}
                    staff={staff}
                    done={seen[str(s.id)]}
                    onSaved={(o) => {
                      setSeen({ ...seen, [str(s.id)]: o });
                      setN(n + 1);
                    }}
                  />
                ))}
              </ul>
            ) : (
              <p className="text-sm text-ink/60">There are no scenarios for this role yet.</p>
            )
          }
        </Loaded>
      </Section>
    </div>
  );
}
