// B2 ADS-009 / ADS-010 — issue offer letters (capacity-checked), withdraw them and chase replies.
// Routes called: GET /registry-b2-applicant/offers/desk, POST /applications/:id/offers/preview, POST /applications/:id/offers,
//   POST /offers/:id/withdraw, POST /offers/expire-lapsed
import { useState } from "react";
import { Loaded, Notice, useAction, useGet, day } from "../ui51";
import { Banner, Empty, PageHeader, ToneBadge } from "../ui57";
import { Card, Field, TwoStep } from "../ui56";
import { INTAKE_WORDS } from "./applicantShared";
import { postJson } from "./applicantShared";

const BASE = "/registry-b2-applicant";
type Row = {
  applicationId: string;
  refNumber: string;
  applicant: string;
  programme: string;
  offerStatus: string;
  intakeKey: string | null;
  expiresAt: string | null;
  offerId: string | null;
};
type Cap = { level: "ok" | "warn" | "full"; message: string; remaining: number };
type Preview = { letter: string; capacity: Cap; canOverride: boolean };
type Board = { intakes: { key: string; label: string }[] };
const WORDS: Record<string, string> = {
  none: "No offer yet",
  issued: "Waiting for reply",
  accepted: "Accepted",
  declined: "Declined",
  withdrawn: "Withdrawn",
  expired: "Expired",
};

export default function AdmissionsOffersScreen() {
  const q = useGet<Row[]>(`${BASE}/offers/desk`);
  const act = useAction(q.reload);
  const [open, setOpen] = useState("");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Offers of admission"
        intro="Admitted applicants, their offers and where each reply stands."
        actions={
          <button
            type="button"
            disabled={act.busy}
            className="min-h-[44px] bg-navy px-4 text-sm text-white disabled:opacity-50"
            onClick={() =>
              void act.run(
                `${BASE}/offers/expire-lapsed`,
                "POST",
                undefined,
                "Lapsed offers were marked expired and their applications closed.",
              )
            }
          >
            Expire lapsed offers
          </button>
        }
      />
      <Notice msg={act.msg} err={act.err} />
      <Loaded q={q} empty={<Empty>No admitted applicants.</Empty>}>
        {(rows) =>
          rows.length === 0 ? (
            <Empty>No admitted applicants.</Empty>
          ) : (
            <ul className="space-y-3">
              {rows.map((r) => (
                <li key={r.applicationId}>
                  <Card
                    title={`${r.applicant} · ${r.refNumber}`}
                    action={
                      <ToneBadge
                        text={WORDS[r.offerStatus] ?? r.offerStatus}
                        tone={
                          r.offerStatus === "accepted"
                            ? "ok"
                            : r.offerStatus === "issued"
                              ? "warn"
                              : r.offerStatus === "none"
                                ? "neutral"
                                : "danger"
                        }
                      />
                    }
                  >
                    <p className="text-sm text-ink/75">
                      {r.programme}
                      {r.intakeKey ? ` · ${INTAKE_WORDS(r.intakeKey)}` : ""}
                      {r.expiresAt ? ` · reply by ${day(r.expiresAt)}` : ""}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-4">
                      {["none", "declined", "withdrawn", "expired"].includes(r.offerStatus) && (
                        <button
                          type="button"
                          className="min-h-[44px] bg-navy px-4 text-white"
                          onClick={() => setOpen(open === r.applicationId ? "" : r.applicationId)}
                        >
                          {open === r.applicationId ? "Close the form" : "Prepare an offer"}
                        </button>
                      )}
                      {r.offerId && ["issued", "accepted"].includes(r.offerStatus) && (
                        <Withdraw offerId={r.offerId} onDone={q.reload} />
                      )}
                    </div>
                    {open === r.applicationId && (
                      <IssueForm
                        applicationId={r.applicationId}
                        onDone={() => {
                          setOpen("");
                          q.reload();
                        }}
                      />
                    )}
                  </Card>
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </div>
  );
}

function Withdraw({ offerId, onDone }: { offerId: string; onDone: () => void }) {
  const [why, setWhy] = useState("");
  const act = useAction(onDone);
  return (
    <div className="space-y-1">
      <Field label="Reason for withdrawing" value={why} onChange={setWhy} max={400} />
      <TwoStep
        label="Withdraw the offer"
        sure="Yes, withdraw"
        danger
        disabled={why.trim().length < 5 || act.busy}
        onYes={() =>
          void act.run(
            `${BASE}/offers/${offerId}/withdraw`,
            "POST",
            { reason: why },
            "Offer withdrawn and the applicant told.",
          )
        }
      />
      <Notice msg={act.msg} err={act.err} />
    </div>
  );
}

function IssueForm({ applicationId, onDone }: { applicationId: string; onDone: () => void }) {
  const board = useGet<Board>(`${BASE}/capacity`);
  const [intake, setIntake] = useState("");
  const [cond, setCond] = useState("");
  const [override, setOverride] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [err, setErr] = useState("");
  const act = useAction(onDone);
  const body = () => ({
    intakeKey: intake,
    conditions: cond
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean),
    overrideReason: override || undefined,
  });
  async function show() {
    setErr("");
    try {
      setPreview(
        (await postJson(
          `${BASE}/applications/${applicationId}/offers/preview`,
          "POST",
          body(),
        )) as Preview,
      );
    } catch (e) {
      setErr((e as Error).message);
      setPreview(null);
    }
  }
  return (
    <div className="mt-3 space-y-2 border-t border-line pt-3">
      <Loaded q={board}>
        {(b) => (
          <label className="block text-sm font-medium">
            Intake
            <select
              className="input mt-1 block"
              value={intake}
              onChange={(e) => {
                setIntake(e.target.value);
                setPreview(null);
              }}
            >
              <option value="">Choose an intake</option>
              {b.intakes.map((i) => (
                <option key={i.key} value={i.key}>
                  {i.label}
                </option>
              ))}
            </select>
          </label>
        )}
      </Loaded>
      <Field
        label="Conditions (one per line)"
        value={cond}
        onChange={setCond}
        area
        rows={3}
        max={1500}
        hint="For example: provide the original KCSE certificate at registration."
      />
      <button
        type="button"
        disabled={!intake}
        className="min-h-[44px] border border-navy px-4 text-navy disabled:opacity-50"
        onClick={() => void show()}
      >
        Preview the letter and check capacity
      </button>
      {err && (
        <p role="alert" className="text-sm text-red-700">
          {err}
        </p>
      )}
      {preview && (
        <div className="space-y-2">
          <Banner
            tone={
              preview.capacity.level === "ok"
                ? "ok"
                : preview.capacity.level === "warn"
                  ? "warn"
                  : "danger"
            }
            title="Capacity"
          >
            {preview.capacity.message}
          </Banner>
          {preview.capacity.level === "full" &&
            (preview.canOverride ? (
              <Field
                label="Why is this place still being offered?"
                value={override}
                onChange={setOverride}
                area
                rows={2}
                max={500}
              />
            ) : (
              <p className="text-sm text-red-700">
                Only the Registrar or Principal can offer a place beyond capacity.
              </p>
            ))}
          <pre className="whitespace-pre-wrap border border-line bg-cream/40 p-3 text-sm">
            {preview.letter}
          </pre>
          <button
            type="button"
            disabled={act.busy || (preview.capacity.level === "full" && !preview.canOverride)}
            className="min-h-[44px] bg-navy px-4 text-white disabled:opacity-50"
            onClick={() =>
              void act.run(
                `${BASE}/applications/${applicationId}/offers`,
                "POST",
                body(),
                "Offer issued and the applicant told.",
              )
            }
          >
            {act.busy ? "Issuing…" : "Issue this offer"}
          </button>
          <Notice msg={act.msg} err={act.err} />
        </div>
      )}
    </div>
  );
}
