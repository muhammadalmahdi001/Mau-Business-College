// ATT-005 student and employer side: read the agreement and sign it by typing your name.
// Routes called: GET /registry-b6-att/agreements/mine; POST /agreements/:id/sign-student or sign-employer
import { useState } from "react";
import { Loaded, useGet, day, when } from "../ui51";
import { Check, Field } from "../ui56";
import { Banner, Empty, PageHeader, ToneBadge } from "../ui57";
import { ActionButton } from "../b3shared";
import { Item, useDo } from "../b6shared/b6kit";
import { getRole } from "../../../lib/api";
import type { Agr } from "./AgreementsPanel";

const BASE = "/registry-b6-att";
type Row = Agr & {
  placementId: string;
  trainee: string;
  employer: string;
  startDate: string;
  endDate: string;
  canSign: boolean;
  myName: string;
};

export default function AgreementSignScreen() {
  const q = useGet<{ items: Row[] }>(`${BASE}/agreements/mine`);
  const student = getRole() === "STUDENT";
  return (
    <div className="space-y-4">
      <PageHeader
        title="Attachment agreement"
        intro={
          student
            ? "Your attachment agreement sets out what you will do, your hours, any allowance and the cover you have. Read it, then sign by typing your name."
            : "The attachment agreement for each trainee you host. An owner or manager signs for the organisation."
        }
      />
      <Loaded q={q}>
        {(d) => (
          <div className="space-y-3">
            {d.items.length === 0 && <Empty>No agreement has been sent for signature yet.</Empty>}
            {d.items.map((r) => (
              <Card key={r.id} r={r} student={student} reload={q.reload} />
            ))}
          </div>
        )}
      </Loaded>
    </div>
  );
}
function Card({ r, student, reload }: { r: Row; student: boolean; reload: () => void }) {
  const [name, setName] = useState("");
  const [read, setRead] = useState(false);
  const act = useDo(reload);
  const mineSigned = student ? r.studentSignedAt : r.employerSignedAt;
  return (
    <Item
      title={student ? r.employer : r.trainee}
      sub={`${day(r.startDate)} to ${day(r.endDate)} · version ${r.version}`}
      badges={
        <ToneBadge
          text={
            mineSigned ? "You signed" : r.canSign ? "Waiting for your signature" : r.statusLabel
          }
          tone={mineSigned ? "ok" : r.canSign ? "warn" : "neutral"}
        />
      }
    >
      {act.view}
      <div className="space-y-1 text-sm">
        <p className="font-medium">Duties</p>
        <p>{r.duties}</p>
        <p>
          {r.hoursPerWeek} hours a week · KES {r.stipendKes.toLocaleString()} a month · supervisor{" "}
          {r.supervisorName}
        </p>
        <p>
          {r.insuranceCover
            ? `Insurance cover is in place (${r.insuranceRef}).`
            : "No insurance recorded."}{" "}
          {r.confidentiality ? "Confidentiality of the workplace's information is agreed." : ""}
        </p>
        <p className="text-ink/70">
          Student {r.studentSignedAt ? `signed ${when(r.studentSignedAt)}` : "not yet signed"} ·
          Employer {r.employerSignedAt ? `signed ${when(r.employerSignedAt)}` : "not yet signed"} ·
          College {r.collegeSignedAt ? `signed ${when(r.collegeSignedAt)}` : "not yet signed"}
        </p>
      </div>
      {r.canSign && (
        <div className="space-y-3 border-t border-line pt-3">
          <Banner tone="neutral" title="Signing">
            Typing your name is your signature. If the college changes the terms later, signatures
            are cleared and you will be asked again.
          </Banner>
          <Check label="I have read the whole agreement" checked={read} onChange={setRead} />
          <Field
            label={
              student ? "Type your full name as on your student record" : "Type your full name"
            }
            value={name}
            onChange={setName}
            max={200}
          />
          <ActionButton
            busy={act.busy}
            disabled={!read || name.trim().length < 4}
            why={
              !read
                ? "Tick that you have read it."
                : name.trim().length < 4
                  ? "Type your full name."
                  : undefined
            }
            onClick={() =>
              void act.run(
                `${BASE}/agreements/${r.placementId}/${student ? "sign-student" : "sign-employer"}`,
                "POST",
                { typedName: name.trim(), read },
                "Signed.",
              )
            }
          >
            Sign agreement
          </ActionButton>
        </div>
      )}
    </Item>
  );
}
