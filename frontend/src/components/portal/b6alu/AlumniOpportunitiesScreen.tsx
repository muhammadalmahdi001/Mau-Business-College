// B6 ALU-003 opportunities board (alumni portal) and the post-an-opportunity form shared with the employer portal.
// Routes called: GET /registry-b6-alu/opportunities/board, /opportunities/options; POST /opportunities, /opportunities/:id/interest
import { useState } from "react";
import { Loaded, useGet, day } from "../ui51";
import { Field } from "../ui56";
import { Banner, Empty, PageHeader, ToneBadge } from "../ui57";
import { ActionButton, DateBox, SelectField } from "../b3shared";
import { Item, useDo, inputDate, dateOnly } from "../b6shared/b6kit";

const BASE = "/registry-b6-alu";
export type Opp = {
  id: string;
  code: string;
  title: string;
  kind: string;
  organisation: string | null;
  description: string;
  location: string | null;
  industry: string | null;
  applyBy: string;
  contactEmail: string | null;
  status: string;
  postedBy: string;
  reviewNote: string | null;
  createdAt: string;
  interested: number;
  interestedByMe: boolean;
};
type Board = { items: Opp[] };
type Opts = { kinds: { id: string; label: string }[] };

export default function AlumniOpportunitiesScreen() {
  const q = useGet<Board>(`${BASE}/opportunities/board`);
  const kinds = useGet<Opts>(`${BASE}/opportunities/options`);
  const act = useDo(q.reload);
  const [kind, setKind] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const label = (id: string) => kinds.data?.kinds.find((k) => k.id === id)?.label ?? id;
  return (
    <div className="space-y-4">
      <PageHeader
        title="Opportunities"
        intro="Jobs, internships and other openings that the career office has checked. Tell us you are interested and the career office will connect you with the poster."
      />
      <Banner tone="warn" title="Never pay to apply">
        The college does not publish openings that ask for a fee. If anyone asks you for money, tell
        the career office.
      </Banner>
      {act.view}
      <div className="max-w-xs">
        <SelectField
          label="Show"
          value={kind}
          options={[{ id: "", label: "All kinds" }, ...(kinds.data?.kinds ?? [])]}
          onChange={setKind}
        />
      </div>
      <Loaded q={q}>
        {(d) => {
          const items = d.items.filter((o) => !kind || o.kind === kind);
          return items.length === 0 ? (
            <Empty>No open opportunities{kind ? " of this kind" : ""} right now.</Empty>
          ) : (
            <div className="space-y-3">
              {items.map((o) => (
                <Item
                  key={o.id}
                  title={o.title}
                  sub={`${o.organisation ?? o.postedBy} · apply by ${day(o.applyBy)}`}
                  badges={
                    <>
                      <ToneBadge text={label(o.kind)} tone="neutral" />
                      {o.location && <ToneBadge text={o.location} tone="neutral" />}
                      {o.interestedByMe && <ToneBadge text="You are interested" tone="ok" />}
                    </>
                  }
                  actions={
                    <>
                      <ActionButton
                        kind={o.interestedByMe ? "plain" : "primary"}
                        busy={act.busy}
                        onClick={() =>
                          void act.run(
                            `${BASE}/opportunities/${o.id}/interest`,
                            "POST",
                            { on: !o.interestedByMe, note: null },
                            o.interestedByMe
                              ? "Interest withdrawn."
                              : "Thank you. The career office will be in touch.",
                          )
                        }
                      >
                        {o.interestedByMe ? "Withdraw interest" : "I am interested"}
                      </ActionButton>
                      <button
                        type="button"
                        className="min-h-[44px] text-sm underline"
                        onClick={() => setOpen(open === o.id ? null : o.id)}
                      >
                        {open === o.id ? "Hide details" : "Read more"}
                      </button>
                    </>
                  }
                >
                  {open === o.id && (
                    <div className="space-y-1">
                      <p className="whitespace-pre-wrap">{o.description}</p>
                      {o.industry && <p className="text-xs text-ink/60">Industry: {o.industry}</p>}
                      {o.contactEmail && (
                        <p className="text-xs text-ink/60">Contact: {o.contactEmail}</p>
                      )}
                    </div>
                  )}
                </Item>
              ))}
            </div>
          );
        }}
      </Loaded>
    </div>
  );
}

/** Used by employers and by the career officer. Employer postings wait for the career office before alumni see them. */
export function PostOpportunityForm({
  onDone,
  employer,
}: {
  onDone?: () => void;
  employer?: boolean;
}) {
  const kinds = useGet<Opts>(`${BASE}/opportunities/options`);
  const act = useDo(onDone);
  const blank = {
    title: "",
    kind: "job",
    organisation: "",
    description: "",
    location: "",
    industry: "",
    applyBy: inputDate(21),
    contactEmail: "",
  };
  const [f, setF] = useState(blank);
  const set = (p: Partial<typeof blank>) => setF({ ...f, ...p });
  const why =
    f.title.trim().length < 5
      ? "Give the opening a title of at least 5 characters."
      : f.description.trim().length < 40
        ? "Describe the role in at least 40 characters."
        : !f.applyBy || new Date(`${f.applyBy}T23:59:59`) < new Date()
          ? "Choose a closing date in the future."
          : "";
  return (
    <div className="space-y-3">
      {act.view}
      {employer && (
        <Banner tone="neutral" title="How this works">
          The career office checks every opening before alumni see it. Openings that ask applicants
          to pay a fee are refused.
        </Banner>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Title" value={f.title} onChange={(v) => set({ title: v })} max={200} />
        <SelectField
          label="Kind"
          value={f.kind}
          options={kinds.data?.kinds ?? [{ id: "job", label: "Job" }]}
          onChange={(v) => set({ kind: v })}
        />
        <Field
          label="Organisation"
          value={f.organisation}
          onChange={(v) => set({ organisation: v })}
          max={200}
        />
        <Field
          label="Town or region"
          value={f.location}
          onChange={(v) => set({ location: v })}
          max={120}
        />
        <Field
          label="Industry"
          value={f.industry}
          onChange={(v) => set({ industry: v })}
          max={120}
        />
        <Field
          label="Where applicants should write"
          value={f.contactEmail}
          onChange={(v) => set({ contactEmail: v })}
          max={200}
        />
        <DateBox
          label="Applications close"
          value={f.applyBy}
          onChange={(v) => set({ applyBy: v })}
        />
      </div>
      <Field
        label="What the role involves"
        area
        rows={5}
        value={f.description}
        onChange={(v) => set({ description: v })}
        max={5000}
      />
      <ActionButton
        busy={act.busy}
        disabled={!!why}
        why={why}
        onClick={() =>
          void act
            .run(
              `${BASE}/opportunities`,
              "POST",
              {
                title: f.title.trim(),
                kind: f.kind,
                organisation: f.organisation.trim() || undefined,
                description: f.description.trim(),
                location: f.location.trim() || null,
                industry: f.industry.trim() || null,
                applyBy: dateOnly(f.applyBy),
                contactEmail: f.contactEmail.trim() || null,
              },
              employer ? "Sent to the career office for checking." : "Opportunity submitted.",
            )
            .then((ok) => ok && setF(blank))
        }
      >
        Submit opportunity
      </ActionButton>
    </div>
  );
}
