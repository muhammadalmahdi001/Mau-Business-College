// B12 CAR-002 — Career appointments. Routes: GET/POST /registry-b12/career/slots, POST /career/slots/:id/book, /career/bookings/:id/cancel, /career/bookings/:id/outcome
import { useState } from "react";
import { Loaded, Notice, useAction, useGet, when, words } from "../ui51";
import { PageHeader } from "../ui57";
import { Card } from "../ui56";
import { ActionButton } from "../b3shared";
import { Pill, TextBox } from "../b9/b9ui";
import { Tbl } from "../b10/b10ui";

const BASE = "/registry-b12/career";
type Slot = {
  id: string;
  adviser: string;
  startsAt: string;
  minutes: number;
  location: string;
  cancelled: boolean;
  taken: boolean;
  booking: { id: string; status: string; topic: string; outcome: string; student?: string } | null;
}[];
export default function CareerAppointmentsScreen({ staff }: { staff: boolean }) {
  const q = useGet<Slot>(`${BASE}/slots`);
  const act = useAction(() => q.reload());
  const [when_, setWhen] = useState("");
  const [mins, setMins] = useState("30");
  const [loc, setLoc] = useState("");
  const [topic, setTopic] = useState<Record<string, string>>({});
  const [out, setOut] = useState<Record<string, string>>({});
  return (
    <div className="space-y-4">
      <PageHeader
        title={staff ? "Career appointments" : "Book a careers appointment"}
        intro={
          staff
            ? "Offer times, see who has booked and record what was agreed."
            : "Pick a free time with a careers adviser. You can hold two upcoming appointments."
        }
      />
      {staff && (
        <Card title="Offer a time">
          <div className="space-y-3">
            <TextBox label="Start" type="datetime-local" value={when_} onChange={setWhen} />
            <TextBox label="Minutes" value={mins} onChange={setMins} />
            <TextBox label="Where" value={loc} onChange={setLoc} hint="Room or video link" />
            <ActionButton
              onClick={() =>
                void act.run(
                  `${BASE}/slots`,
                  "POST",
                  { startsAt: new Date(when_).toISOString(), minutes: Number(mins), location: loc },
                  "Time offered.",
                )
              }
              disabled={!when_ || loc.trim().length < 3}
              why="Choose a start and say where."
              busy={act.busy}
            >
              Offer this time
            </ActionButton>
          </div>
        </Card>
      )}
      <Notice msg={act.msg} err={act.err} />
      <Loaded q={q}>
        {(rows) => (
          <Tbl
            caption="Appointment times"
            empty={staff ? "You have not offered any times." : "No times are open right now."}
            rows={rows}
            cols={[
              { head: "When", cell: (r) => `${when(r.startsAt)} · ${r.minutes} min` },
              { head: "Adviser", cell: (r) => r.adviser },
              { head: "Where", cell: (r) => r.location },
              {
                head: "State",
                cell: (r) =>
                  r.cancelled ? (
                    <Pill text="Cancelled" tone="neutral" />
                  ) : r.booking && r.booking.status !== "cancelled" ? (
                    <Pill
                      text={`${words(r.booking.status)}${r.booking.student ? ` · ${r.booking.student}` : ""}`}
                      tone={
                        r.booking.status === "booked"
                          ? "warn"
                          : r.booking.status === "attended"
                            ? "ok"
                            : "danger"
                      }
                    />
                  ) : r.taken ? (
                    <Pill text="Taken" tone="neutral" />
                  ) : (
                    <Pill text="Open" tone="ok" />
                  ),
              },
              {
                head: "Action",
                cell: (r) => {
                  const b = r.booking && r.booking.status === "booked" ? r.booking : null;
                  if (!staff)
                    return b ? (
                      <ActionButton
                        kind="plain"
                        onClick={() =>
                          void act.run(
                            `${BASE}/bookings/${b.id}/cancel`,
                            "POST",
                            {},
                            "Appointment cancelled.",
                          )
                        }
                        busy={act.busy}
                      >{`Cancel appointment on ${when(r.startsAt)}`}</ActionButton>
                    ) : r.booking?.outcome ? (
                      <span className="text-sm">Agreed: {r.booking.outcome}</span>
                    ) : r.taken || r.cancelled ? (
                      ""
                    ) : (
                      <span className="flex items-end gap-2">
                        <TextBox
                          label="What would you like to discuss?"
                          value={topic[r.id] ?? ""}
                          onChange={(v) => setTopic((s) => ({ ...s, [r.id]: v }))}
                        />
                        <ActionButton
                          onClick={() =>
                            void act.run(
                              `${BASE}/slots/${r.id}/book`,
                              "POST",
                              { topic: topic[r.id] },
                              "Booked. You will get a notice.",
                            )
                          }
                          disabled={(topic[r.id] ?? "").trim().length < 5}
                          why="Say what you would like to discuss (5+ characters)."
                          busy={act.busy}
                        >{`Book ${when(r.startsAt)}`}</ActionButton>
                      </span>
                    );
                  if (!b) return "";
                  if (new Date(r.startsAt).getTime() > Date.now())
                    return (
                      <span className="flex flex-col gap-1">
                        <span className="text-xs">Topic: {b.topic}</span>
                        <span className="text-xs text-ink/65">
                          The outcome can be recorded once the appointment has started.
                        </span>
                        <ActionButton
                          kind="plain"
                          onClick={() =>
                            void act.run(
                              `${BASE}/bookings/${b.id}/cancel`,
                              "POST",
                              {},
                              "Cancelled.",
                            )
                          }
                          busy={act.busy}
                        >{`Cancel for ${b.student}`}</ActionButton>
                      </span>
                    );
                  return (
                    <span className="flex flex-col gap-1">
                      <span className="text-xs">Topic: {b.topic}</span>
                      <TextBox
                        label={`What was agreed (${b.student})`}
                        value={out[b.id] ?? ""}
                        onChange={(v) => setOut((s) => ({ ...s, [b.id]: v }))}
                      />
                      <span className="flex gap-2">
                        <ActionButton
                          onClick={() =>
                            void act.run(
                              `${BASE}/bookings/${b.id}/outcome`,
                              "POST",
                              { status: "attended", outcome: out[b.id] ?? "" },
                              "Recorded.",
                            )
                          }
                          disabled={(out[b.id] ?? "").trim().length < 10}
                          why="Summarise what was agreed (10+ characters)."
                          busy={act.busy}
                        >{`Mark ${b.student} attended`}</ActionButton>
                        <ActionButton
                          kind="warn"
                          onClick={() =>
                            void act.run(
                              `${BASE}/bookings/${b.id}/outcome`,
                              "POST",
                              { status: "no_show", outcome: "" },
                              "Recorded as a no-show.",
                            )
                          }
                          busy={act.busy}
                        >{`Mark ${b.student} no-show`}</ActionButton>
                        <ActionButton
                          kind="plain"
                          onClick={() =>
                            void act.run(
                              `${BASE}/bookings/${b.id}/cancel`,
                              "POST",
                              {},
                              "Cancelled.",
                            )
                          }
                          busy={act.busy}
                        >{`Cancel for ${b.student}`}</ActionButton>
                      </span>
                    </span>
                  );
                },
              },
            ]}
          />
        )}
      </Loaded>
    </div>
  );
}
