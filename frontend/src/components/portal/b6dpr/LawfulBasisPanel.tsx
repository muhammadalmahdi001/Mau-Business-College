// Routes called: GET /registry-b6-dpr/basis, /basis/options; POST /basis, /basis/:id/approve|refuse|review|retire, /basis/check-purpose, /basis/remind
import { useState } from "react";
import { Loaded, useGet, day, words } from "../ui51";
import { Card, Field, Figure, FigureRow } from "../ui56";
import { Banner, Empty, Hint, ToneBadge } from "../ui57";
import { ActionButton, SelectField, tone } from "../b3shared";
import { Item, ReasonAction, Ticks, useDo } from "../b6shared/b6kit";

const BASE = "/registry-b6-dpr";
type Entry = {
  id: string;
  code: string;
  activity: string;
  purpose: string;
  basis: string;
  basisLabel: string;
  basisNote: string;
  dataCategories: string[];
  subjectGroups: string[];
  special: boolean;
  childrenData: boolean;
  status: string;
  owner: string;
  approvedBy: string | null;
  approvedAt: string | null;
  reviewDue: string;
  review: string;
};
type Reg = {
  items: Entry[];
  coverage: { total: number; covered: number; missing: string[] };
  tally: { draft: number; approved: number; reviewDue: number; special: number };
};
type Opts = {
  bases: { id: string; label: string; needs: string }[];
  categories: { id: string; label: string; sensitive: boolean }[];
  groups: string[];
  points: string[];
  canWork: boolean;
  canApprove: boolean;
};

export default function LawfulBasisPanel() {
  const q = useGet<Reg>(`${BASE}/basis`);
  const o = useGet<Opts>(`${BASE}/basis/options`);
  const act = useDo(q.reload);
  const [adding, setAdding] = useState(false);
  return (
    <Loaded q={q}>
      {(d) => (
        <Loaded q={o}>
          {(opt) => (
            <div className="space-y-4">
              {act.view}
              <FigureRow>
                <Figure
                  label="Covered collection points"
                  value={`${d.coverage.covered} of ${d.coverage.total}`}
                  tone={d.coverage.missing.length ? "warn" : "ok"}
                />
                <Figure label="Waiting for approval" value={d.tally.draft} />
                <Figure
                  label="Reviews due"
                  value={d.tally.reviewDue}
                  tone={d.tally.reviewDue ? "warn" : undefined}
                />
                <Figure label="With sensitive data" value={d.tally.special} />
              </FigureRow>
              {d.coverage.missing.length > 0 && (
                <Banner tone="warn" title="Not yet registered">
                  {d.coverage.missing.join(", ")}.
                </Banner>
              )}
              <div className="flex flex-wrap gap-3">
                {opt.canWork && (
                  <ActionButton
                    kind={adding ? "plain" : "primary"}
                    onClick={() => setAdding(!adding)}
                  >
                    {adding ? "Close" : "Register an activity"}
                  </ActionButton>
                )}
                {opt.canWork && (
                  <ActionButton
                    kind="plain"
                    busy={act.busy}
                    onClick={() =>
                      void act.run(`${BASE}/basis/remind`, "POST", {}, "Owners have been reminded.")
                    }
                  >
                    Remind owners of reviews
                  </ActionButton>
                )}
              </div>
              {adding && (
                <Form
                  opt={opt}
                  done={() => {
                    setAdding(false);
                    q.reload();
                  }}
                />
              )}
              <PurposeCheck opt={opt} />
              {d.items.length === 0 && <Empty>Nothing registered yet.</Empty>}
              {d.items.map((e) => (
                <Item
                  key={e.id}
                  title={`${e.activity} — ${e.basisLabel}`}
                  sub={`${e.code} · owner ${e.owner}${e.approvedBy ? ` · approved by ${e.approvedBy}` : ""}`}
                  badges={
                    <>
                      <ToneBadge text={words(e.status)} tone={tone(e.status)} />
                      {e.special && <ToneBadge text="Sensitive data" tone="warn" />}
                      {e.childrenData && <ToneBadge text="Children" tone="warn" />}
                      {e.status === "approved" && e.review !== "ok" && (
                        <ToneBadge
                          text={e.review === "overdue" ? "Review overdue" : "Review soon"}
                          tone={e.review === "overdue" ? "danger" : "warn"}
                        />
                      )}
                    </>
                  }
                  actions={
                    <>
                      {e.status === "draft" && opt.canApprove && (
                        <ActionButton
                          busy={act.busy}
                          onClick={() =>
                            void act.run(`${BASE}/basis/${e.id}/approve`, "POST", {}, "Approved.")
                          }
                        >
                          Approve
                        </ActionButton>
                      )}
                      {e.status === "draft" && opt.canApprove && (
                        <ReasonAction
                          label="Refuse"
                          min={10}
                          busy={act.busy}
                          onGo={(note) =>
                            void act.run(
                              `${BASE}/basis/${e.id}/refuse`,
                              "POST",
                              { note },
                              "Refused.",
                            )
                          }
                        />
                      )}
                      {e.status === "approved" && opt.canWork && (
                        <ReasonAction
                          label="Record yearly review"
                          kind="plain"
                          min={15}
                          placeholder="What did you check?"
                          busy={act.busy}
                          onGo={(note) =>
                            void act.run(
                              `${BASE}/basis/${e.id}/review`,
                              "POST",
                              { note },
                              "Review recorded.",
                            )
                          }
                        />
                      )}
                      {e.status === "approved" && opt.canApprove && (
                        <ReasonAction
                          label="Retire"
                          min={10}
                          busy={act.busy}
                          onGo={(reason) =>
                            void act.run(
                              `${BASE}/basis/${e.id}/retire`,
                              "POST",
                              { reason },
                              "Retired.",
                            )
                          }
                        />
                      )}
                    </>
                  }
                >
                  <p>{e.purpose}</p>
                  <p className="text-ink/70">{e.basisNote}</p>
                  <p className="text-xs text-ink/60">
                    Data: {e.dataCategories.join(", ")} · People: {e.subjectGroups.join(", ")}
                    {e.status === "approved" ? ` · next review ${day(e.reviewDue)}` : ""}
                  </p>
                </Item>
              ))}
            </div>
          )}
        </Loaded>
      )}
    </Loaded>
  );
}
function Form({ opt, done }: { opt: Opts; done: () => void }) {
  const [f, setF] = useState({
    activity: "",
    purpose: "",
    basis: "consent",
    basisNote: "",
    dataCategories: [] as string[],
    subjectGroups: [] as string[],
  });
  const act = useDo(done);
  const b = opt.bases.find((x) => x.id === f.basis);
  const why =
    f.activity.trim().length < 4
      ? "Name the activity."
      : f.purpose.trim().length < 15
        ? "Describe the purpose (15 characters or more)."
        : f.basisNote.trim().length < 30
          ? `${b?.needs ?? ""} (30 characters or more)`
          : f.dataCategories.length === 0
            ? "Choose the kinds of data."
            : f.subjectGroups.length === 0
              ? "Choose whose data it is."
              : "";
  return (
    <Card title="Register an activity">
      {act.view}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field
          label="Activity"
          value={f.activity}
          onChange={(v) => setF({ ...f, activity: v })}
          hint={`For example: ${opt.points.slice(0, 3).join(", ")}`}
          max={200}
        />
        <SelectField
          label="Lawful basis"
          value={f.basis}
          options={opt.bases}
          onChange={(v) => setF({ ...f, basis: v })}
        />
      </div>
      <Field
        label="Purpose — what the data is used for"
        area
        rows={2}
        value={f.purpose}
        onChange={(v) => setF({ ...f, purpose: v })}
        max={600}
      />
      <Field
        label="Why this basis applies"
        hint={b?.needs}
        area
        rows={3}
        value={f.basisNote}
        onChange={(v) => setF({ ...f, basisNote: v })}
        max={1500}
      />
      <Ticks
        label="Kinds of data"
        options={opt.categories.map((c) => ({
          id: c.id,
          label: c.label,
          hint: c.sensitive ? "Sensitive" : undefined,
        }))}
        value={f.dataCategories}
        onChange={(v) => setF({ ...f, dataCategories: v })}
      />
      <Ticks
        label="Whose data"
        options={opt.groups.map((g) => ({ id: g, label: g }))}
        value={f.subjectGroups}
        onChange={(v) => setF({ ...f, subjectGroups: v })}
      />
      <ActionButton
        busy={act.busy}
        disabled={!!why}
        why={why}
        onClick={() => void act.run(`${BASE}/basis`, "POST", f, "Sent for approval.")}
      >
        Send for approval
      </ActionButton>
    </Card>
  );
}
function PurposeCheck({ opt }: { opt: Opts }) {
  const [a, setA] = useState("");
  const [p, setP] = useState("");
  const [cats, setCats] = useState<string[]>([]);
  const [res, setRes] = useState<{ allowed: boolean; reason: string } | null>(null);
  const [open, setOpen] = useState(false);
  const act = useDo();
  const go = async () => {
    const { apiFetch } = await import("../../../lib/api");
    try {
      setRes(
        await apiFetch(`${BASE}/basis/check-purpose`, {
          method: "POST",
          body: JSON.stringify({ activity: a, purpose: p, categories: cats }),
        }),
      );
    } catch (e) {
      setRes({ allowed: false, reason: (e as Error).message });
    }
  };
  if (!open)
    return (
      <button
        type="button"
        className="min-h-[44px] text-sm underline"
        onClick={() => setOpen(true)}
      >
        Check whether a purpose is allowed
      </button>
    );
  return (
    <Card title="Is this use allowed?">
      {act.view}
      <Hint>
        Collection must match the registered purpose and only the registered kinds of data.
      </Hint>
      <div className="grid gap-3 sm:grid-cols-2">
        <SelectField
          label="Activity"
          value={a}
          blank="Choose…"
          options={opt.points.map((x) => ({ id: x, label: x }))}
          onChange={setA}
        />
        <Field label="What do you want to use it for?" value={p} onChange={setP} max={600} />
      </div>
      <Ticks
        label="Data you want to collect"
        options={opt.categories.map((c) => ({ id: c.id, label: c.label }))}
        value={cats}
        onChange={setCats}
      />
      <ActionButton
        disabled={!a || p.trim().length < 5}
        why="Choose the activity and say the purpose."
        onClick={() => void go()}
      >
        Check
      </ActionButton>
      {res && (
        <Banner
          tone={res.allowed ? "ok" : "danger"}
          title={res.allowed ? "Allowed" : "Not allowed"}
        >
          {res.reason}
        </Banner>
      )}
      <button
        type="button"
        className="min-h-[44px] text-sm underline"
        onClick={() => setOpen(false)}
      >
        Close
      </button>
    </Card>
  );
}
