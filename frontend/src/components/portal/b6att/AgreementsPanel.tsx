// ATT-005 staff side: draft terms, send, withdraw, sign for the college, start the placement.
// Routes called: GET /registry-b6-att/agreements; POST /agreements/:id/{save,send,withdraw,sign-college,start-placement}
import { useState } from "react";
import { Loaded, useGet, day, when } from "../ui51";
import { Check, Field } from "../ui56";
import { Banner, Empty, Hint, ToneBadge } from "../ui57";
import { ActionButton, NumberBox, SelectField } from "../b3shared";
import { Item, ReasonAction, Stat, useDo } from "../b6shared/b6kit";

const BASE = "/registry-b6-att";
export type Agr = {
  id: string;
  version: number;
  duties: string;
  hoursPerWeek: number;
  stipendKes: number;
  insuranceCover: boolean;
  insuranceRef: string | null;
  confidentiality: boolean;
  supervisorName: string;
  status: string;
  statusLabel: string;
  studentSignedAt: string | null;
  employerSignedAt: string | null;
  employerSignedBy: string | null;
  collegeSignedAt: string | null;
  collegeSignedBy: string | null;
  waiting: string[];
};
type Row = {
  placementId: string;
  trainee: string;
  employer: string;
  startDate: string;
  endDate: string;
  placementStatus: string;
  supervisorName: string;
  agreement: Agr | null;
  startsInDays: number;
};
type D = {
  items: Row[];
  canWork: boolean;
  canSignCollege: boolean;
  limits: { minHours: number; maxHours: number; maxStipend: number };
  tally: { without: number; draft: number; out: number; signed: number; startingUnsigned: number };
};
const FILTERS = [
  { id: "todo", label: "Needs action" },
  { id: "all", label: "All" },
  { id: "none", label: "No agreement" },
  { id: "sent", label: "Out for signature" },
  { id: "signed", label: "Signed" },
];
const tone = (s?: string) =>
  (s === "signed" ? "ok" : s === "sent" ? "neutral" : s === "withdrawn" ? "danger" : "warn") as
    | "ok"
    | "danger"
    | "warn"
    | "neutral";

export default function AgreementsPanel() {
  const q = useGet<D>(`${BASE}/agreements`);
  const [f, setF] = useState("todo");
  return (
    <Loaded q={q}>
      {(d) => {
        const rows = d.items.filter((r) =>
          f === "all"
            ? true
            : f === "none"
              ? !r.agreement
              : f === "sent"
                ? r.agreement?.status === "sent"
                : f === "signed"
                  ? r.agreement?.status === "signed"
                  : (r.placementStatus === "pending" && r.agreement?.status !== "signed") ||
                    (r.agreement?.status === "signed" && r.placementStatus === "pending"),
        );
        return (
          <div className="space-y-4">
            <dl className="grid gap-3 sm:grid-cols-5">
              <Stat label="No agreement" value={d.tally.without} />
              <Stat label="Draft" value={d.tally.draft} />
              <Stat label="Out for signature" value={d.tally.out} />
              <Stat label="Signed" value={d.tally.signed} />
              <Stat label="Starting within 7 days, unsigned" value={d.tally.startingUnsigned} />
            </dl>
            {d.tally.startingUnsigned > 0 && (
              <Banner tone="warn" title="Placements about to start without a signed agreement">
                A placement cannot be started until the student, the employer and the college have
                all signed.
              </Banner>
            )}
            <div className="max-w-xs">
              <SelectField label="Show" value={f} onChange={setF} options={FILTERS} />
            </div>
            {rows.length === 0 && <Empty>Nothing in this view.</Empty>}
            {rows.map((r) => (
              <PlacementRow key={r.placementId} r={r} d={d} reload={q.reload} />
            ))}
          </div>
        );
      }}
    </Loaded>
  );
}
function PlacementRow({ r, d, reload }: { r: Row; d: D; reload: () => void }) {
  const [open, setOpen] = useState(false);
  const act = useDo(reload);
  const a = r.agreement;
  const signed = a?.status === "signed";
  const canStart = signed && r.placementStatus === "pending";
  return (
    <Item
      title={r.trainee}
      sub={`${r.employer} · ${day(r.startDate)} to ${day(r.endDate)}${r.startsInDays >= 0 ? ` · starts in ${r.startsInDays} days` : ""}`}
      badges={
        <>
          <ToneBadge
            text={a ? `${a.statusLabel} (v${a.version})` : "No agreement"}
            tone={a ? tone(a.status) : "danger"}
          />
          <ToneBadge
            text={`Placement ${r.placementStatus}`}
            tone={r.placementStatus === "active" ? "ok" : "neutral"}
          />
        </>
      }
      actions={
        d.canWork && !signed ? (
          <button
            type="button"
            className="min-h-[44px] text-sm underline"
            onClick={() => setOpen(!open)}
          >
            {open ? "Close" : a ? "Edit terms" : "Draft agreement"}
          </button>
        ) : undefined
      }
    >
      {act.view}
      {a && (
        <div className="space-y-1 text-sm">
          <p>{a.duties}</p>
          <p className="text-ink/70">
            {a.hoursPerWeek} hours a week · KES {a.stipendKes.toLocaleString()} a month · supervisor{" "}
            {a.supervisorName} ·{" "}
            {a.insuranceCover ? `insured (${a.insuranceRef})` : "no insurance recorded"}
          </p>
          <p>
            Student: {a.studentSignedAt ? `signed ${when(a.studentSignedAt)}` : "not signed"} ·
            Employer:{" "}
            {a.employerSignedAt
              ? `signed ${when(a.employerSignedAt)}${a.employerSignedBy ? ` by ${a.employerSignedBy}` : ""}`
              : "not signed"}{" "}
            · College:{" "}
            {a.collegeSignedAt
              ? `signed ${when(a.collegeSignedAt)}${a.collegeSignedBy ? ` by ${a.collegeSignedBy}` : ""}`
              : "not signed"}
          </p>
          {a.status === "sent" && a.waiting.length > 0 && (
            <Hint>Waiting for {a.waiting.join(", ")}.</Hint>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-start gap-3">
        {d.canWork && a?.status === "draft" && (
          <ActionButton
            busy={act.busy}
            onClick={() =>
              void act.run(
                `${BASE}/agreements/${r.placementId}/send`,
                "POST",
                {},
                "Sent for signature.",
              )
            }
          >
            Send for signature
          </ActionButton>
        )}
        {d.canSignCollege && a?.status === "sent" && !a.collegeSignedAt && (
          <ActionButton
            busy={act.busy}
            disabled={!a.studentSignedAt || !a.employerSignedAt}
            why={!a.studentSignedAt || !a.employerSignedAt ? "The college signs last." : undefined}
            onClick={() =>
              void act.run(
                `${BASE}/agreements/${r.placementId}/sign-college`,
                "POST",
                {},
                "Signed for the college.",
              )
            }
          >
            Sign for the college
          </ActionButton>
        )}
        {d.canWork && canStart && (
          <ActionButton
            busy={act.busy}
            onClick={() =>
              void act.run(
                `${BASE}/agreements/${r.placementId}/start-placement`,
                "POST",
                {},
                "Placement started.",
              )
            }
          >
            Start placement
          </ActionButton>
        )}
        {d.canWork && a && a.status !== "withdrawn" && r.placementStatus !== "active" && (
          <ReasonAction
            label="Withdraw"
            min={10}
            placeholder="Why is it being withdrawn?"
            busy={act.busy}
            onGo={(reason) =>
              void act.run(
                `${BASE}/agreements/${r.placementId}/withdraw`,
                "POST",
                { reason },
                "Withdrawn.",
              )
            }
          />
        )}
      </div>
      {open && (
        <TermsForm
          r={r}
          limits={d.limits}
          done={() => {
            setOpen(false);
            reload();
          }}
        />
      )}
    </Item>
  );
}
function TermsForm({ r, limits, done }: { r: Row; limits: D["limits"]; done: () => void }) {
  const a = r.agreement;
  const [duties, setDuties] = useState(a?.duties ?? "");
  const [hours, setHours] = useState(String(a?.hoursPerWeek ?? 40));
  const [stipend, setStipend] = useState(String(a?.stipendKes ?? 0));
  const [ins, setIns] = useState(a?.insuranceCover ?? false);
  const [ref, setRef] = useState(a?.insuranceRef ?? "");
  const [conf, setConf] = useState(a?.confidentiality ?? false);
  const [sup, setSup] = useState(a?.supervisorName ?? r.supervisorName);
  const act = useDo(done);
  const h = Number(hours),
    s = Number(stipend);
  const why =
    duties.trim().length < 40
      ? "Describe the duties in at least 40 characters."
      : !Number.isInteger(h) || h < limits.minHours || h > limits.maxHours
        ? `Hours per week must be ${limits.minHours} to ${limits.maxHours}.`
        : !Number.isInteger(s) || s < 0 || s > limits.maxStipend
          ? `Stipend must be 0 to ${limits.maxStipend}.`
          : ins && ref.trim().length < 4
            ? "Enter the policy reference."
            : sup.trim().length < 3
              ? "Name the supervisor."
              : undefined;
  return (
    <div className="space-y-3 border-t border-line pt-3">
      {act.view}
      {a?.status === "sent" && (
        <Banner tone="warn" title="This agreement is out for signature">
          Changing the terms clears the signatures already given and the agreement goes back to
          draft.
        </Banner>
      )}
      <Field
        label="Duties"
        area
        rows={4}
        value={duties}
        onChange={setDuties}
        max={3000}
        hint="What the trainee will actually do."
      />
      <div className="grid gap-3 sm:grid-cols-3">
        <NumberBox label="Hours per week" value={hours} onChange={setHours} />
        <NumberBox label="Monthly stipend (KES)" value={stipend} onChange={setStipend} step={500} />
        <Field label="Workplace supervisor" value={sup} onChange={setSup} max={120} />
      </div>
      <Check label="Insurance cover is in place" checked={ins} onChange={setIns} />{" "}
      {ins && <Field label="Policy reference" value={ref} onChange={setRef} max={80} />}
      <Check label="The confidentiality clause is accepted" checked={conf} onChange={setConf} />
      <ActionButton
        busy={act.busy}
        disabled={!!why}
        why={why}
        onClick={() =>
          void act.run(
            `${BASE}/agreements/${r.placementId}/save`,
            "POST",
            {
              duties: duties.trim(),
              hoursPerWeek: h,
              stipendKes: s,
              insuranceCover: ins,
              insuranceRef: ins ? ref.trim() : null,
              confidentiality: conf,
              supervisorName: sup.trim(),
            },
            "Saved.",
          )
        }
      >
        Save terms
      </ActionButton>
    </div>
  );
}
