// B3 HRM-025 — staff see their own record and ask HR to correct one detail at a time.
// Routes called: GET /registry-b3-hr/corrections/{options,my-record,mine}; POST /corrections, /corrections/:id/withdraw
import { useState } from "react";
import { Loaded, Notice, useAction, useGet, when, words } from "../ui51";
import { Card, Field } from "../ui56";
import { Empty, Hint, KeyValue, PageHeader, ToneBadge } from "../ui57";
import { ActionButton, DateBox, SelectField, tone } from "../b3shared";

const BASE = "/registry-b3-hr";
type Options = {
  fields: { field: string; label: string; kind: string; needsEvidence: boolean }[];
  contractTypes: string[];
};
type Record_ = {
  fullName: string;
  title: string | null;
  department: string | null;
  hireDate: string;
  contractType: string | null;
  photoUrl: string | null;
};
type Mine = {
  id: string;
  field: string;
  oldValue: string | null;
  newValue: string;
  evidenceNote: string;
  status: string;
  decidedBy: string;
  decisionNote: string | null;
  at: string;
};

export default function RecordCorrectionScreen() {
  const opts = useGet<Options>(`${BASE}/corrections/options`);
  const rec = useGet<Record_>(`${BASE}/corrections/my-record`);
  const mine = useGet<Mine[]>(`${BASE}/corrections/mine`);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Correct my staff record"
        intro="If something on your staff record is wrong, tell HR what it should say and why. HR checks it and updates the record. You can see every request you have made."
      />
      <Loaded q={rec}>
        {(r) => (
          <Card title="What the record says now">
            <KeyValue
              items={[
                { k: "Full name", v: r.fullName },
                { k: "Job title", v: r.title ?? "Not recorded" },
                { k: "Department", v: r.department ?? "Not recorded" },
                { k: "Hire date", v: r.hireDate || "Not recorded" },
                { k: "Contract type", v: r.contractType ? words(r.contractType) : "Not recorded" },
                { k: "Photo", v: r.photoUrl ? "On file" : "None" },
              ]}
            />
          </Card>
        )}
      </Loaded>
      <Loaded q={opts}>
        {(o) => (
          <Form
            opts={o}
            onDone={() => {
              mine.reload();
              rec.reload();
            }}
          />
        )}
      </Loaded>
      <h2 className="font-display text-lg">My requests</h2>
      <Loaded q={mine} empty={<Empty>You have not asked for any corrections.</Empty>}>
        {(rows) =>
          rows.length === 0 ? (
            <Empty>You have not asked for any corrections.</Empty>
          ) : (
            <ul className="space-y-3">
              {rows.map((m) => (
                <li key={m.id}>
                  <Row m={m} onDone={mine.reload} />
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </div>
  );
}

function Form({ opts, onDone }: { opts: Options; onDone: () => void }) {
  const [field, setField] = useState("");
  const [value, setValue] = useState("");
  const [note, setNote] = useState("");
  const [url, setUrl] = useState("");
  const info = opts.fields.find((f) => f.field === field);
  const act = useAction(() => {
    setField("");
    setValue("");
    setNote("");
    setUrl("");
    onDone();
  });
  const why = !info
    ? "Choose what to correct."
    : !value.trim()
      ? "Enter the corrected value."
      : note.trim().length < 10
        ? "Explain what is wrong in at least 10 characters."
        : info.needsEvidence && !url.trim() && note.trim().length < 30
          ? "This detail needs a link to evidence, or a fuller explanation."
          : "";
  return (
    <Card title="Ask for a correction">
      <div className="space-y-3">
        <SelectField
          label="What is wrong?"
          value={field}
          onChange={(v) => {
            setField(v);
            setValue("");
          }}
          blank="Choose a detail…"
          options={opts.fields.map((f) => ({ id: f.field, label: f.label }))}
        />
        {info?.kind === "choice" && (
          <SelectField
            label="It should say"
            value={value}
            onChange={setValue}
            blank="Choose…"
            options={opts.contractTypes.map((c) => ({ id: c, label: words(c) }))}
          />
        )}
        {info?.kind === "date" && (
          <DateBox label="It should say" value={value} onChange={setValue} />
        )}
        {info && (info.kind === "text" || info.kind === "url") && (
          <Field
            label="It should say"
            value={value}
            onChange={setValue}
            max={info.kind === "url" ? 300 : 120}
            hint={info.kind === "url" ? "A web address starting with http or https." : undefined}
          />
        )}
        <Field
          label="What is wrong, and how do you know?"
          value={note}
          onChange={setNote}
          area
          rows={3}
          max={600}
        />
        <Field
          label="Link to evidence (optional)"
          value={url}
          onChange={setUrl}
          max={400}
          hint={info?.needsEvidence ? "Helps HR approve this detail faster." : undefined}
        />
        <ActionButton
          busy={act.busy}
          disabled={!!why}
          why={why}
          onClick={() =>
            void act.run(
              `${BASE}/corrections`,
              "POST",
              { field, newValue: value, evidenceNote: note, evidenceUrl: url.trim() || null },
              "Sent to HR.",
            )
          }
        >
          Send to HR
        </ActionButton>
        <Notice msg={act.msg} err={act.err} />
      </div>
    </Card>
  );
}

function Row({ m, onDone }: { m: Mine; onDone: () => void }) {
  const act = useAction(onDone);
  return (
    <Card title={m.field}>
      <p className="text-sm">
        <ToneBadge text={words(m.status)} tone={tone(m.status)} /> {when(m.at)}
      </p>
      <p className="mt-1 text-sm">
        {m.oldValue ? `${m.oldValue} → ` : ""}
        <strong>{m.newValue}</strong>
      </p>
      <p className="text-sm text-ink/70">{m.evidenceNote}</p>
      {m.decisionNote && (
        <p className="text-sm">
          {m.decidedBy}: {m.decisionNote}
        </p>
      )}
      {m.status === "pending" && (
        <>
          <Hint>HR has not looked at this yet.</Hint>
          <ActionButton
            kind="warn"
            busy={act.busy}
            onClick={() =>
              void act.run(`${BASE}/corrections/${m.id}/withdraw`, "POST", undefined, "Withdrawn.")
            }
          >
            Withdraw
          </ActionButton>
        </>
      )}
      <Notice msg={act.msg} err={act.err} />
    </Card>
  );
}
