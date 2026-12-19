// A60 CMP024-CMP030 — competency reassessment: a learner asks for another go at a competency with a reason, follows the request from asked to approved to done and can withdraw it; a trainer or examiner
// decides each request, sets a date, and records the new level once the learner has been reassessed.
// Real routes (under /registry-cmp38): GET|POST /reassessments (mine, new), POST /reassessments/:id/withdraw, GET /reassessments/queue, POST /reassessments/:id/decide|complete, GET /scales/labels;
// the learner's competencies come from GET /competency/passport/mine and a staff member's names from GET /competency-map/competencies.
import { useMemo, useState } from "react";
import { Loaded, Notice, useAction, useGet } from "./ui51";
import { Chip, Figure, FigureRow, TwoStep } from "./ui56";
import { Field } from "./ui56";
import { Banner, Hint, NumberField, Steps, asArr, num, rec, str, type Rec } from "./ui57";
import { Go, ItemList, idOf, pick, stampOf } from "./ui59";
import { Aside, Block, FormCard, Select, State, listIn } from "./ui60";

const B = "/registry-cmp38";
const FLOW = ["requested", "approved", "done"];
const FLOW_WORDS: Record<string, string> = {
  requested: "Asked for",
  approved: "Approved",
  done: "Reassessed",
  rejected: "Not approved",
  withdrawn: "Withdrawn",
};
const LEVELS = [
  { id: "developing", label: "Still developing" },
  { id: "competent", label: "Competent" },
  { id: "advanced", label: "Advanced" },
];
const levelWord = (l: string) =>
  LEVELS.find((x) => x.id === l)?.label ?? (l ? l.replace(/_/g, " ") : "No level yet");

function Progress({ status }: { status: string }) {
  const at = FLOW.indexOf(status);
  if (status === "rejected" || status === "withdrawn")
    return <State tone="warn">{FLOW_WORDS[status]}</State>;
  return (
    <Steps
      items={FLOW.map((s, i) => ({
        id: s,
        title: FLOW_WORDS[s],
        state: i < at ? "done" : i === at ? "current" : "open",
      }))}
    />
  );
}

/* ---------- the learner ---------- */
export function MyReassessments() {
  const passport = useGet<unknown>("/competency/passport/mine");
  const mine = useGet<unknown>(`${B}/reassessments/mine`);
  const act = useAction(mine.reload);
  const [comp, setComp] = useState("");
  const [reason, setReason] = useState("");
  const records = listIn(passport.data);
  const rows = listIn(mine.data);
  const nameOf = (id: string) =>
    pick(rec(records.find((r) => str(r.competencyId) === id)?.competency), "name") ||
    "A competency";
  const open = rows.filter((r) => ["requested", "approved"].includes(pick(r, "status")));
  const options = useMemo(
    () =>
      records
        .filter((r) => pick(r, "level") !== "advanced")
        .map((r) => ({
          id: str(r.competencyId),
          label: `${pick(rec(r.competency), "name")} · now ${levelWord(pick(r, "level")).toLowerCase()}`,
        })),
    [records],
  );
  const taken = new Set(open.map((r) => pick(r, "competencyId")));
  const chosen = records.find((r) => str(r.competencyId) === comp);
  return (
    <div className="space-y-4">
      <Aside title="Not happy with a result?">
        If you have been marked developing or competent, you can ask to be assessed again. Give a
        clear reason. There is a limit on attempts and a waiting time after each one.
      </Aside>
      <FigureRow>
        <Figure label="Open requests" value={open.length} />
        <Figure label="Finished" value={rows.filter((r) => pick(r, "status") === "done").length} />
        <Figure label="Competencies you can retry" value={options.length} />
      </FigureRow>
      <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <Block title="My requests">
          <Loaded q={mine}>
            {() => (
              <ItemList
                rows={rows}
                empty="You have not asked for a reassessment."
                title={(r) => `${nameOf(pick(r, "competencyId"))} · attempt ${num(r.attempt)}`}
                meta={(r) => [
                  { k: "Asked", v: stampOf(r.createdAt) },
                  { k: "Planned for", v: r.scheduledFor ? stampOf(r.scheduledFor) : "Not yet" },
                  {
                    k: "Result",
                    v: pick(r, "resultLevel", "level")
                      ? levelWord(pick(r, "resultLevel", "level"))
                      : "—",
                  },
                ]}
                body={(r) => (
                  <div className="space-y-2">
                    <Progress status={pick(r, "status")} />
                    <p className="text-sm text-ink/80">Your reason: {pick(r, "reason")}</p>
                    {pick(r, "note") && (
                      <p className="text-sm">Trainer&apos;s note: {pick(r, "note")}</p>
                    )}
                  </div>
                )}
                actions={(r) =>
                  ["requested", "approved"].includes(pick(r, "status")) ? (
                    <TwoStep
                      label="Withdraw"
                      danger
                      sure="Yes, withdraw"
                      onYes={() =>
                        act.run(
                          `${B}/reassessments/${encodeURIComponent(idOf(r))}/withdraw`,
                          "POST",
                          undefined,
                          "Request withdrawn.",
                        )
                      }
                    />
                  ) : null
                }
              />
            )}
          </Loaded>
        </Block>
        <FormCard
          title="Ask for a reassessment"
          submit="Send request"
          busy={act.busy}
          disabled={!comp || taken.has(comp) || reason.trim().length < 10}
          msg={act.msg}
          err={act.err}
          onSubmit={async () => {
            if (
              await act.run(
                `${B}/reassessments`,
                "POST",
                { competencyId: comp, reason: reason.trim() },
                "Request sent. Your trainer will decide.",
              )
            ) {
              setReason("");
              setComp("");
            }
          }}
        >
          <Loaded q={passport}>
            {() => (
              <Select
                label="Competency"
                value={comp}
                onChange={setComp}
                none="Choose…"
                options={options}
              />
            )}
          </Loaded>
          {chosen && (
            <Hint>
              Your last result was {levelWord(pick(chosen, "level")).toLowerCase()} on{" "}
              {stampOf(chosen.createdAt)}.
            </Hint>
          )}
          {taken.has(comp) && (
            <Banner tone="warn">You already have an open request for this one.</Banner>
          )}
          <Field
            label="Why do you want another go?"
            value={reason}
            onChange={setReason}
            area
            rows={4}
            max={500}
            required
            hint="At least 10 characters. What has changed since the last time?"
          />
        </FormCard>
      </div>
    </div>
  );
}

/* ---------- staff ---------- */
function QueueRow({
  r,
  onChanged,
  nameOf,
}: {
  r: Rec;
  onChanged: () => void;
  nameOf: (id: string) => string;
}) {
  const id = idOf(r);
  const labels = useGet<unknown>(`${B}/scales/labels`);
  const act = useAction(onChanged);
  const [date, setDate] = useState("");
  const [note, setNote] = useState("");
  const [level, setLevel] = useState("competent");
  const [score, setScore] = useState("");
  const st = pick(r, "status");
  const labelOpts = asArr<unknown>(labels.data, "levels", "labels").map((l) =>
    typeof l === "string"
      ? { id: l, label: levelWord(l) }
      : { id: pick(rec(l), "id", "code", "level"), label: pick(rec(l), "label", "name") },
  );
  return (
    <div className="space-y-3">
      <Progress status={st} />
      <p className="text-sm">Reason: {pick(r, "reason")}</p>
      {st === "requested" && (
        <div className="space-y-2">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Date of the reassessment" type="date" value={date} onChange={setDate} />
            <Field label="Note to the learner" value={note} onChange={setNote} max={300} />
          </div>
          <div className="flex flex-wrap gap-2">
            <Go
              onClick={() =>
                act.run(
                  `${B}/reassessments/${encodeURIComponent(id)}/decide`,
                  "POST",
                  {
                    approve: true,
                    ...(date ? { scheduledFor: date } : {}),
                    ...(note.trim() ? { note: note.trim() } : {}),
                  },
                  "Approved.",
                )
              }
              busy={act.busy}
            >
              Approve
            </Go>
            <TwoStep
              label="Decline"
              danger
              sure="Yes, decline"
              onYes={() =>
                act.run(
                  `${B}/reassessments/${encodeURIComponent(id)}/decide`,
                  "POST",
                  { approve: false, ...(note.trim() ? { note: note.trim() } : {}) },
                  "Declined.",
                )
              }
            />
          </div>
          <Hint>A note is kept with the decision and shown to the learner.</Hint>
        </div>
      )}
      {st === "approved" && (
        <div className="space-y-2">
          <p className="text-sm text-ink/70">
            {pick(r, "scheduledFor")
              ? `Planned for ${stampOf(r.scheduledFor)}.`
              : "No date was set."}{" "}
            Record the result once the learner has been reassessed.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Select
              label="New level"
              value={level}
              onChange={setLevel}
              options={labelOpts.length ? labelOpts : LEVELS}
            />
            <NumberField
              label="Score (optional)"
              value={score}
              onChange={setScore}
              min={0}
              max={100}
              suffix="/ 100"
            />
          </div>
          <Go
            onClick={() =>
              act.run(
                `${B}/reassessments/${encodeURIComponent(id)}/complete`,
                "POST",
                { level, ...(score.trim() !== "" ? { score: Number(score) } : {}) },
                "Result recorded.",
              )
            }
            busy={act.busy}
            disabled={score.trim() !== "" && !(Number(score) >= 0 && Number(score) <= 100)}
          >
            Record the result
          </Go>
        </div>
      )}
      <Notice msg={act.msg} err={act.err} />
      <span className="sr-only">{nameOf(pick(r, "competencyId"))}</span>
    </div>
  );
}

export function ReassessmentQueue() {
  const q = useGet<unknown>(`${B}/reassessments/queue`);
  const comps = useGet<unknown>("/competency-map/competencies");
  const [filter, setFilter] = useState<"all" | "requested" | "approved">("all");
  const [open, setOpen] = useState("");
  const rows = listIn(q.data);
  const names = new Map(listIn(comps.data).map((c) => [idOf(c), pick(c, "name", "title")]));
  const nameOf = (id: string) => names.get(id) ?? "A competency";
  const shown = rows.filter((r) => filter === "all" || pick(r, "status") === filter);
  const count = (s: string) => rows.filter((r) => pick(r, "status") === s).length;
  return (
    <div className="space-y-4">
      <FigureRow>
        <Figure
          label="Waiting for a decision"
          value={count("requested")}
          tone={count("requested") ? "warn" : "ok"}
        />
        <Figure label="Approved, to be assessed" value={count("approved")} />
      </FigureRow>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Show">
        <Chip on={filter === "all"} onClick={() => setFilter("all")} count={rows.length}>
          All
        </Chip>
        <Chip
          on={filter === "requested"}
          onClick={() => setFilter("requested")}
          count={count("requested")}
        >
          To decide
        </Chip>
        <Chip
          on={filter === "approved"}
          onClick={() => setFilter("approved")}
          count={count("approved")}
        >
          To record
        </Chip>
      </div>
      <Loaded q={q}>
        {() => (
          <ItemList
            rows={shown}
            empty="Nothing is waiting."
            title={(r) => `${nameOf(pick(r, "competencyId"))} · attempt ${num(r.attempt)}`}
            status={(r) => pick(r, "status")}
            meta={(r) => [
              { k: "Asked", v: stampOf(r.createdAt) },
              { k: "Planned for", v: r.scheduledFor ? stampOf(r.scheduledFor) : "Not yet" },
            ]}
            body={(r) =>
              open === idOf(r) ? <QueueRow r={r} onChanged={q.reload} nameOf={nameOf} /> : null
            }
            actions={(r) => (
              <Go quiet onClick={() => setOpen(open === idOf(r) ? "" : idOf(r))}>
                {open === idOf(r)
                  ? "Close"
                  : pick(r, "status") === "requested"
                    ? "Decide"
                    : "Record result"}
              </Go>
            )}
          />
        )}
      </Loaded>
    </div>
  );
}
