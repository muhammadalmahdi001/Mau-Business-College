// B6 EMP-008 confirm that a trainee finished the placement (employer portal). The attachment officer reviews what is sent.
// Routes called: GET /registry-b6-emp/completion; POST /completion/:id
import { useState } from "react";
import { Loaded, useGet, day, words } from "../ui51";
import { Field } from "../ui56";
import { Banner, Empty, PageHeader, ToneBadge } from "../ui57";
import { ActionButton, NumberBox, SelectField, tone } from "../b3shared";
import { Item, useDo } from "../b6shared/b6kit";

const BASE = "/registry-b6-emp";
type Comp = { name: string; level: string };
type Row = {
  id: string;
  trainee: string;
  startDate: string;
  endDate: string;
  status: string;
  canConfirmNow: boolean;
  opensOn: string;
  confirmation: {
    outcome: string;
    hours: number;
    daysAbsent: number;
    status: string;
    reviewNote: string | null;
    competencies: Comp[];
    comment: string;
    submittedAt: string;
  } | null;
};
type D = {
  canConfirm: boolean;
  levels: { id: string; label: string }[];
  outcomes: { id: string; label: string }[];
  items: Row[];
};

export default function EmployerCompletionScreen() {
  const q = useGet<D>(`${BASE}/completion`);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Confirm completion"
        intro="When a placement ends, confirm the hours, attendance and what the trainee can do. The attachment office reviews it before the placement closes."
      />
      <Loaded q={q}>
        {(d) => (
          <div className="space-y-3">
            {!d.canConfirm && (
              <Banner tone="warn" title="Owner or manager only">
                Only an owner or manager can confirm completion. You can see the status here.
              </Banner>
            )}
            {d.items.length === 0 && <Empty>No active or finished placements.</Empty>}
            {d.items.map((r) => (
              <Placement key={r.id} r={r} d={d} reload={q.reload} />
            ))}
          </div>
        )}
      </Loaded>
    </div>
  );
}
function Placement({ r, d, reload }: { r: Row; d: D; reload: () => void }) {
  const [open, setOpen] = useState(false);
  const c = r.confirmation;
  return (
    <Item
      title={r.trainee}
      sub={`${day(r.startDate)} to ${day(r.endDate)}`}
      badges={
        c ? (
          <ToneBadge text={words(c.status)} tone={tone(c.status)} />
        ) : (
          <ToneBadge
            text={r.canConfirmNow ? "Ready to confirm" : `Opens ${day(r.opensOn)}`}
            tone={r.canConfirmNow ? "warn" : "neutral"}
          />
        )
      }
      actions={
        d.canConfirm && !c && r.canConfirmNow ? (
          <button
            type="button"
            className="min-h-[44px] text-sm underline"
            onClick={() => setOpen(!open)}
          >
            {open ? "Close form" : "Confirm completion"}
          </button>
        ) : c?.status === "queried" && d.canConfirm ? (
          <button
            type="button"
            className="min-h-[44px] text-sm underline"
            onClick={() => setOpen(!open)}
          >
            {open ? "Close form" : "Answer the query and resend"}
          </button>
        ) : undefined
      }
    >
      {c && (
        <div className="space-y-1">
          <p>
            {d.outcomes.find((o) => o.id === c.outcome)?.label} · {c.hours} hours · {c.daysAbsent}{" "}
            days absent
          </p>
          {c.competencies.length > 0 && (
            <p className="text-ink/70">
              {c.competencies.map((x) => `${x.name} (${x.level})`).join(", ")}
            </p>
          )}
          {c.comment && <p className="whitespace-pre-wrap text-ink/70">{c.comment}</p>}
          {c.reviewNote && (
            <p className="rounded bg-amber-50 p-2">Attachment office: {c.reviewNote}</p>
          )}
        </div>
      )}
      {open && (
        <ConfirmForm
          r={r}
          d={d}
          done={() => {
            setOpen(false);
            reload();
          }}
        />
      )}
    </Item>
  );
}
function ConfirmForm({ r, d, done }: { r: Row; d: D; done: () => void }) {
  const [hours, setHours] = useState("");
  const [abs, setAbs] = useState("0");
  const [outcome, setOutcome] = useState("completed");
  const [comment, setComment] = useState("");
  const [comps, setComps] = useState<Comp[]>([{ name: "", level: "competent" }]);
  const act = useDo(done);
  const clean = comps.filter((c) => c.name.trim());
  const why =
    hours.trim() === "" || Number(hours) < 0 || !Number.isInteger(Number(hours))
      ? "Enter the hours the trainee worked."
      : abs.trim() === "" || Number(abs) < 0 || !Number.isInteger(Number(abs))
        ? "Enter days absent (0 if none)."
        : outcome !== "completed" && comment.trim().length < 20
          ? "Explain the concern in at least 20 characters."
          : "";
  return (
    <div className="space-y-3 border-t border-line pt-3">
      {act.view}
      <div className="grid gap-3 sm:grid-cols-3">
        <NumberBox label="Hours worked" value={hours} onChange={setHours} />
        <NumberBox label="Days absent" value={abs} onChange={setAbs} />
        <SelectField label="Outcome" value={outcome} options={d.outcomes} onChange={setOutcome} />
      </div>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">What can the trainee do?</legend>
        {comps.map((c, i) => (
          <div key={i} className="grid gap-2 sm:grid-cols-[1fr_12rem_auto]">
            <Field
              label={`Skill ${i + 1}`}
              value={c.name}
              onChange={(v) => setComps(comps.map((x, j) => (j === i ? { ...x, name: v } : x)))}
              max={120}
            />
            <SelectField
              label="Level"
              value={c.level}
              options={d.levels}
              onChange={(v) => setComps(comps.map((x, j) => (j === i ? { ...x, level: v } : x)))}
            />
            {comps.length > 1 && (
              <button
                type="button"
                className="self-end min-h-[44px] text-sm underline"
                onClick={() => setComps(comps.filter((_, j) => j !== i))}
              >
                Remove
              </button>
            )}
          </div>
        ))}
        {comps.length < 25 && (
          <button
            type="button"
            className="min-h-[44px] text-sm underline"
            onClick={() => setComps([...comps, { name: "", level: "competent" }])}
          >
            Add another skill
          </button>
        )}
      </fieldset>
      <Field label="Comments" area rows={3} value={comment} onChange={setComment} max={3000} />
      <ActionButton
        busy={act.busy}
        disabled={!!why}
        why={why}
        onClick={() =>
          void act.run(
            `${BASE}/completion/${r.id}`,
            "POST",
            {
              hoursCompleted: Number(hours),
              daysAbsent: Number(abs),
              outcome,
              comment: comment.trim(),
              competencies: clean,
            },
            "Sent to the attachment office.",
          )
        }
      >
        Send confirmation
      </ActionButton>
    </div>
  );
}
