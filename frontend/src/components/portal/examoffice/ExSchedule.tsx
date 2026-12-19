// A61 EXO — when and where: the exam timetable, moving or cancelling a sitting, who is allowed to sit (eligibility), and who is registered.
// Real routes (under /registry-exam-ops): POST /assessments/:id/schedule|reschedule|schedule/cancel, GET /schedule?from=&to=&venue=, GET /assessments/:id/schedule/history,
// GET|PUT /eligibility/policy, POST /assessments/:id/eligibility/roll, POST /assessments/:id/registrations/sync, GET /assessments/:id/registrations, GET /timetable.
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, TwoStep } from "../ui56";
import { Banner, DateTimeField, NumberField, Toggle, label as words, num, rec, str } from "../ui57";
import { Go, ItemList, Panel, Tally, stampOf } from "../ui59";
import { Aside, FormCard } from "../ui60";
import { AutoTable, intOr, iso, rowsIn, tx, useAssessmentOptions } from "../ui61";
import { Timeline } from "../ui58";

const OP = "/registry-exam-ops";

function Timetable() {
  const [venue, setVenue] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const qs = new URLSearchParams();
  if (venue.trim()) qs.set("venue", venue.trim());
  if (from) qs.set("from", iso(from) ?? "");
  if (to) qs.set("to", iso(to) ?? "");
  const q = useGet<unknown>(`${OP}/schedule?${qs.toString()}`, [venue, from, to]);
  const rows = rowsIn(q.data, "schedule", "sittings", "items");
  return (
    <Panel
      title="Exam timetable"
      note="Every scheduled sitting. Two sittings in the same venue at overlapping times are shown as a clash."
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Venue" value={venue} onChange={setVenue} />
        <DateTimeField label="From" value={from} onChange={setFrom} />
        <DateTimeField label="To" value={to} onChange={setTo} />
      </div>
      <Loaded q={q}>
        {() => {
          const clashes = new Set<number>();
          rows.forEach((a, i) =>
            rows.forEach((b, j) => {
              if (i < j && tx(a, "venue") && tx(a, "venue") === tx(b, "venue")) {
                const s1 = new Date(str(a.startsAt)).getTime(),
                  e1 = s1 + num(a.durationMinutes ?? 60) * 60000,
                  s2 = new Date(str(b.startsAt)).getTime(),
                  e2 = s2 + num(b.durationMinutes ?? 60) * 60000;
                if (s1 < e2 && s2 < e1) {
                  clashes.add(i);
                  clashes.add(j);
                }
              }
            }),
          );
          return (
            <>
              {clashes.size > 0 && (
                <Banner tone="danger" title={`${clashes.size} sittings clash`}>
                  Two sittings overlap in the same venue. Reschedule one of them below.
                </Banner>
              )}
              <ItemList
                rows={rows}
                empty="Nothing is scheduled in this range."
                tone={(r) => (clashes.has(rows.indexOf(r)) ? "danger" : undefined)}
                title={(r) => tx(r, "title", "assessmentTitle")}
                status={(r) => tx(r, "status")}
                meta={(r) => [
                  { k: "Starts", v: stampOf(r.startsAt) },
                  { k: "Venue", v: tx(r, "venue") },
                  { k: "Section", v: tx(r, "section") },
                  { k: "Seats", v: String(num(r.capacity) || "") },
                ]}
              />
            </>
          );
        }}
      </Loaded>
    </Panel>
  );
}

function Sitting({ id }: { id: string }) {
  const hist = useGet<unknown>(`${OP}/assessments/${id}/schedule/history`, [id]);
  const [at, setAt] = useState("");
  const [venue, setVenue] = useState("");
  const [section, setSection] = useState("");
  const [cap, setCap] = useState("");
  const [why, setWhy] = useState("");
  const act = useAction(hist.reload);
  const events = rowsIn(hist.data, "history", "events", "items").map((e, i) => ({
    id: String(i),
    at: str(e.at ?? e.createdAt),
    title: words(tx(e, "action", "kind", "event")) || "Change",
    note: [tx(e, "venue"), tx(e, "startsAt") ? stampOf(e.startsAt) : "", tx(e, "reason")]
      .filter(Boolean)
      .join(" · "),
  }));
  const capN = intOr(cap);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="space-y-4">
        <FormCard
          title="Schedule or move this sitting"
          note="If it is already scheduled, moving it needs a reason, and candidates are told."
          submit="Schedule it"
          busy={act.busy}
          msg={act.msg}
          err={act.err}
          disabled={!at || !venue.trim()}
          onSubmit={() =>
            act.run(
              `${OP}/assessments/${id}/schedule`,
              "POST",
              {
                startsAt: iso(at),
                venue: venue.trim(),
                section: section.trim() || null,
                capacity: capN,
              },
              "Sitting scheduled.",
            )
          }
        >
          <DateTimeField label="Starts" value={at} onChange={setAt} />
          <Field label="Venue" value={venue} onChange={setVenue} max={120} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Section (optional)" value={section} onChange={setSection} max={40} />
            <NumberField label="Seats (optional)" value={cap} onChange={setCap} min={1} />
          </div>
          <Field
            label="Reason for moving (when rescheduling)"
            value={why}
            onChange={setWhy}
            max={300}
          />
          <Go
            quiet
            busy={act.busy}
            disabled={!at || !venue.trim() || why.trim().length < 5}
            onClick={() =>
              act.run(
                `${OP}/assessments/${id}/reschedule`,
                "POST",
                { startsAt: iso(at), venue: venue.trim(), reason: why.trim() },
                "Sitting moved.",
              )
            }
          >
            Move it instead
          </Go>
        </FormCard>
        <Panel title="Cancel this sitting">
          <Field label="Why" value={why} onChange={setWhy} max={300} />
          <TwoStep
            danger
            label="Cancel the sitting"
            sure="Yes, cancel it"
            onYes={() =>
              why.trim().length >= 5 &&
              act.run(
                `${OP}/assessments/${id}/schedule/cancel`,
                "POST",
                { reason: why.trim() },
                "Sitting cancelled.",
              )
            }
            disabled={why.trim().length < 5}
          />
          {why.trim().length < 5 && <p className="text-xs text-ink/60">Give a reason first.</p>}
        </Panel>
      </div>
      <Panel title="History of this sitting">
        <Loaded q={hist}>{() => <Timeline items={events} empty="Not scheduled yet." />}</Loaded>
      </Panel>
    </div>
  );
}

function Eligibility({ id }: { id: string }) {
  const pol = useGet<unknown>(`${OP}/eligibility/policy`);
  const regs = useGet<unknown>(`${OP}/assessments/${id}/registrations`, [id]);
  const p = rec(pol.data);
  const [fee, setFee] = useState(true);
  const [owe, setOwe] = useState("0");
  const [enrol, setEnrol] = useState(true);
  const [seen, setSeen] = useState("");
  if (seen !== JSON.stringify(p) && pol.data) {
    setSeen(JSON.stringify(p));
    setFee(p.requireFeeClearance !== false);
    setOwe(String(num(p.maxOutstanding)));
    setEnrol(p.requireEnrolment !== false);
  }
  const act = useAction(() => {
    pol.reload();
    regs.reload();
  });
  const roll = useAction(regs.reload);
  const sync = useAction(regs.reload);
  const rows = rowsIn(regs.data, "registrations", "roster", "items");
  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-2">
        <FormCard
          title="Who may sit"
          note="One rule for the whole institution."
          submit="Save the rule"
          busy={act.busy}
          msg={act.msg}
          err={act.err}
          disabled={Number(owe) < 0 || owe === ""}
          onSubmit={() =>
            act.run(
              `${OP}/eligibility/policy`,
              "PUT",
              { requireFeeClearance: fee, maxOutstanding: Number(owe), requireEnrolment: enrol },
              "Rule saved.",
            )
          }
        >
          <Toggle label="Fees must be cleared" on={fee} onChange={setFee} />
          <NumberField
            label="Outstanding balance still allowed"
            value={owe}
            onChange={setOwe}
            min={0}
            hint="In the currency fees are charged in."
          />
          <Toggle label="Must be enrolled in the unit" on={enrol} onChange={setEnrol} />
        </FormCard>
        <Panel
          title="For this assessment"
          note="Check every enrolled candidate against the rule, then bring the registration list up to date."
        >
          <div className="flex flex-wrap gap-2">
            <Go
              busy={roll.busy}
              onClick={() =>
                roll.run(
                  `${OP}/assessments/${id}/eligibility/roll`,
                  "POST",
                  undefined,
                  "Eligibility checked.",
                )
              }
            >
              Check everyone's eligibility
            </Go>
            <Go
              quiet
              busy={sync.busy}
              onClick={() =>
                sync.run(
                  `${OP}/assessments/${id}/registrations/sync`,
                  "POST",
                  undefined,
                  "Registrations updated.",
                )
              }
            >
              Update registrations
            </Go>
          </div>
          {(roll.msg || sync.msg) && (
            <p role="status" className="text-sm text-green-800">
              {roll.msg || sync.msg}
            </p>
          )}
          {(roll.err || sync.err) && (
            <p role="alert" className="text-sm text-red-700">
              {roll.err || sync.err}
            </p>
          )}
        </Panel>
      </div>
      <Panel title="Registered candidates">
        <Loaded q={regs}>
          {() => (
            <>
              <Tally
                items={[
                  { k: "Registered", v: String(rows.length) },
                  {
                    k: "Not eligible",
                    v: String(
                      rows.filter((r) => r.eligible === false || str(r.status) === "ineligible")
                        .length,
                    ),
                    tone: rows.some((r) => r.eligible === false) ? "warn" : undefined,
                  },
                ]}
              />
              <AutoTable
                rows={rows}
                caption="Registered candidates"
                max={6}
                empty="Nobody is registered yet."
              />
            </>
          )}
        </Loaded>
      </Panel>
    </div>
  );
}

export default function ExSchedule({ assessmentId }: { assessmentId: string }) {
  const a = useAssessmentOptions();
  const [part, setPart] = useState("table");
  const parts = [
    ["table", "Timetable"],
    ["sitting", "This sitting"],
    ["eligible", "Eligibility and registration"],
  ];
  return (
    <div className="space-y-5">
      <Aside>
        The timetable shows every sitting. To move, cancel or register candidates for one exam, work
        on it under “This sitting”.{" "}
        {a.list.length ? "" : "No assessments are available to this account."}
      </Aside>
      <div className="flex flex-wrap gap-2">
        {parts.map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={part === id}
            onClick={() => setPart(id)}
            className={`min-h-[40px] border px-3 text-sm ${part === id ? "border-navy bg-navy text-white" : "border-line bg-white"}`}
          >
            {label}
          </button>
        ))}
      </div>
      {part === "table" && <Timetable />}
      {part === "sitting" && <Sitting id={assessmentId} />}
      {part === "eligible" && <Eligibility id={assessmentId} />}
    </div>
  );
}
