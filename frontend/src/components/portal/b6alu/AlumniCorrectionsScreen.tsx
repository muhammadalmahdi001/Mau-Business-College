// B6 ALU-005 ask for a detail on your record to be corrected (alumni portal). The college must answer within 14 days.
// Routes called: GET /registry-b6-alu/corrections/options, /corrections/mine; POST /corrections
import { useState } from "react";
import { Loaded, useGet, day, words } from "../ui51";
import { Field } from "../ui56";
import { Banner, Empty, PageHeader, ToneBadge } from "../ui57";
import { ActionButton, SelectField, tone } from "../b3shared";
import { Item, useDo } from "../b6shared/b6kit";

const BASE = "/registry-b6-alu";
type Opts = {
  fields: { id: string; label: string; official?: boolean }[];
  current: Record<string, string | null>;
  days: number;
};
type Mine = {
  items: {
    id: string;
    code: string;
    field: string;
    currentValue: string | null;
    requestedValue: string;
    status: string;
    decisionNote: string | null;
    createdAt: string;
    dueBy: string;
    appliedAt: string | null;
  }[];
};

export default function AlumniCorrectionsScreen() {
  const opts = useGet<Opts>(`${BASE}/corrections/options`);
  const mine = useGet<Mine>(`${BASE}/corrections/mine`);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Correct my details"
        intro="If something the college holds about you is wrong, tell us here. You do not need to explain the law, just what is wrong and what it should say."
      />
      <Loaded q={opts}>{(o) => <Form o={o} reload={mine.reload} />}</Loaded>
      <h2 className="text-lg font-semibold">My requests</h2>
      <Loaded q={mine}>
        {(m) =>
          m.items.length === 0 ? (
            <Empty>You have not asked for any corrections.</Empty>
          ) : (
            <div className="space-y-2">
              {m.items.map((c) => (
                <Item
                  key={c.id}
                  title={`${c.field} — ${c.code}`}
                  sub={`Sent ${day(c.createdAt)} · answer due ${day(c.dueBy)}`}
                  badges={<ToneBadge text={words(c.status)} tone={tone(c.status)} />}
                >
                  <p>
                    From “{c.currentValue ?? "blank"}” to “{c.requestedValue}”.
                  </p>
                  {c.decisionNote && <p className="text-ink/70">College note: {c.decisionNote}</p>}
                  {c.appliedAt && (
                    <p className="text-xs text-ink/60">Updated on {day(c.appliedAt)}.</p>
                  )}
                </Item>
              ))}
            </div>
          )
        }
      </Loaded>
    </div>
  );
}
function Form({ o, reload }: { o: Opts; reload: () => void }) {
  const [field, setField] = useState("");
  const [value, setValue] = useState("");
  const [reason, setReason] = useState("");
  const act = useDo(reload);
  const f = o.fields.find((x) => x.id === field);
  const why = !field
    ? "Choose which detail is wrong."
    : value.trim().length < 1
      ? "Enter what it should say."
      : value.trim() === (o.current[field] ?? "")
        ? "That is what we already hold."
        : reason.trim().length < 10
          ? "Tell us briefly why (10 characters or more)."
          : "";
  return (
    <div className="space-y-3 rounded border border-line p-4">
      {act.view}
      <SelectField
        label="Which detail is wrong?"
        value={field}
        options={[
          { id: "", label: "Choose…" },
          ...o.fields.map((x) => ({ id: x.id, label: x.label })),
        ]}
        onChange={(v) => {
          setField(v);
          setValue("");
        }}
      />
      {field && (
        <p className="text-sm text-ink/70">
          We hold: <strong>{o.current[field] ?? "nothing"}</strong>
        </p>
      )}
      {f?.official && (
        <Banner tone="warn" title="College record">
          This is part of your official record. The Registrar decides it and may ask for a document.
        </Banner>
      )}
      <Field label="What it should say" value={value} onChange={setValue} max={700} />
      <Field label="Why" area rows={3} value={reason} onChange={setReason} max={2000} />
      <ActionButton
        busy={act.busy}
        disabled={!!why}
        why={why}
        onClick={() =>
          void act
            .run(
              `${BASE}/corrections`,
              "POST",
              { field, requestedValue: value.trim(), reason: reason.trim() },
              `Sent. The college will answer within ${o.days} days.`,
            )
            .then((ok) => {
              if (ok) {
                setField("");
                setValue("");
                setReason("");
              }
            })
        }
      >
        Send request
      </ActionButton>
    </div>
  );
}
