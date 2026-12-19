// Routes called: GET /registry-b6-dpr/dpia, /dpia/options; POST /dpia, /dpia/screen, /dpia/:id/approve|refuse|change, /dpia/:id/safeguards/:i/done, /dpia/sweep
import { useState } from "react";
import { Loaded, useGet, day, words } from "../ui51";
import { Card, Field, Figure, FigureRow } from "../ui56";
import { Banner, Empty, ToneBadge } from "../ui57";
import { ActionButton, SelectField, tone } from "../b3shared";
import {
  FactorPicker,
  Item,
  ReasonAction,
  emptyFactors,
  levelTone,
  useDo,
} from "../b6shared/b6kit";
import { apiFetch } from "../../../lib/api";

const BASE = "/registry-b6-dpr";
type Mit = { text: string; reduces: number; done: boolean };
type Dpia = {
  id: string;
  code: string;
  title: string;
  description: string;
  triggers: string[];
  score: number;
  level: string;
  mitigations: Mit[];
  residualScore: number;
  residualLevel: string;
  status: string;
  owner: string;
  approvedBy: string | null;
  decisionNote: string | null;
  nextReviewAt: string | null;
  review: string;
};
type List = {
  items: Dpia[];
  tally: { draft: number; approved: number; reviewDue: number; highResidual: number };
};
type Opts = {
  factors: { id: string; label: string; hint?: string }[];
  changes: { id: string; label: string }[];
  activities: { id: string; code: string; activity: string }[];
  canWork: boolean;
  canApprove: boolean;
};
const lvl = (l: string) => l.replace("_", " ");

export default function DpiaPanel() {
  const q = useGet<List>(`${BASE}/dpia`);
  const o = useGet<Opts>(`${BASE}/dpia/options`);
  const act = useDo(q.reload);
  const [adding, setAdding] = useState(false);
  const [chg, setChg] = useState<Record<string, string>>({});
  return (
    <Loaded q={q}>
      {(d) => (
        <Loaded q={o}>
          {(opt) => (
            <div className="space-y-4">
              {act.view}
              <FigureRow>
                <Figure label="Waiting for a decision" value={d.tally.draft} />
                <Figure label="Approved" value={d.tally.approved} />
                <Figure
                  label="Review due"
                  value={d.tally.reviewDue}
                  tone={d.tally.reviewDue ? "warn" : undefined}
                />
                <Figure
                  label="High risk remaining"
                  value={d.tally.highResidual}
                  tone={d.tally.highResidual ? "danger" : undefined}
                />
              </FigureRow>
              <div className="flex flex-wrap gap-3">
                {opt.canWork && (
                  <ActionButton
                    kind={adding ? "plain" : "primary"}
                    onClick={() => setAdding(!adding)}
                  >
                    {adding ? "Close" : "New risk assessment"}
                  </ActionButton>
                )}
                {opt.canWork && (
                  <ActionButton
                    kind="plain"
                    busy={act.busy}
                    onClick={() =>
                      void act.run(`${BASE}/dpia/sweep`, "POST", {}, "Review dates checked.")
                    }
                  >
                    Check review dates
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
              {d.items.length === 0 && <Empty>No risk assessments yet.</Empty>}
              {d.items.map((x) => (
                <Item
                  key={x.id}
                  title={x.title}
                  sub={`${x.code} · owner ${x.owner}`}
                  badges={
                    <>
                      <ToneBadge text={words(x.status)} tone={tone(x.status)} />
                      <ToneBadge
                        text={`Risk ${x.score} → ${x.residualScore} (${lvl(x.residualLevel)})`}
                        tone={levelTone(x.residualLevel)}
                      />
                      {x.status === "approved" && x.review !== "ok" && (
                        <ToneBadge text="Review due" tone="warn" />
                      )}
                    </>
                  }
                  actions={
                    <>
                      {["assessed", "review_due"].includes(x.status) && opt.canApprove && (
                        <ReasonAction
                          label="Approve"
                          kind="primary"
                          min={x.residualLevel === "very_high" ? 60 : 0}
                          placeholder="Why is the remaining risk acceptable?"
                          busy={act.busy}
                          onGo={(note) =>
                            void act.run(
                              `${BASE}/dpia/${x.id}/approve`,
                              "POST",
                              { note },
                              "Approved.",
                            )
                          }
                        />
                      )}
                      {["assessed", "review_due"].includes(x.status) && opt.canApprove && (
                        <ReasonAction
                          label="Refuse"
                          min={15}
                          busy={act.busy}
                          onGo={(note) =>
                            void act.run(
                              `${BASE}/dpia/${x.id}/refuse`,
                              "POST",
                              { note },
                              "Refused.",
                            )
                          }
                        />
                      )}
                      {x.status === "approved" && opt.canWork && (
                        <span className="flex flex-wrap items-end gap-2">
                          <SelectField
                            label="Something changed"
                            value={chg[x.id] ?? ""}
                            blank="Choose…"
                            options={opt.changes}
                            onChange={(v) => setChg({ ...chg, [x.id]: v })}
                          />
                          {chg[x.id] && (
                            <ChangeNote
                              id={x.id}
                              change={chg[x.id]}
                              done={() => {
                                setChg({ ...chg, [x.id]: "" });
                                q.reload();
                              }}
                            />
                          )}
                        </span>
                      )}
                    </>
                  }
                >
                  <p>{x.description}</p>
                  {x.triggers.length > 0 && (
                    <p className="text-xs text-ink/60">Why a DPIA: {x.triggers.join("; ")}</p>
                  )}
                  {x.mitigations.length > 0 && (
                    <ul className="space-y-1">
                      {x.mitigations.map((m, i) => (
                        <li key={i} className="flex flex-wrap items-center gap-2">
                          <span>
                            {m.done ? "✔" : "○"} {m.text}{" "}
                            <span className="text-xs text-ink/60">(lowers risk {m.reduces}%)</span>
                          </span>
                          {!m.done && opt.canWork && x.status !== "rejected" && (
                            <button
                              type="button"
                              className="min-h-[44px] text-sm underline"
                              onClick={() =>
                                void act.run(
                                  `${BASE}/dpia/${x.id}/safeguards/${i}/done`,
                                  "POST",
                                  {},
                                  "Marked as in place.",
                                )
                              }
                            >
                              Mark in place
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                  {x.decisionNote && (
                    <p className="text-xs text-ink/60">
                      Decision{x.approvedBy ? ` by ${x.approvedBy}` : ""}: {x.decisionNote}
                    </p>
                  )}
                  {x.nextReviewAt && (
                    <p className="text-xs text-ink/60">Next review {day(x.nextReviewAt)}</p>
                  )}
                </Item>
              ))}
            </div>
          )}
        </Loaded>
      )}
    </Loaded>
  );
}
function ChangeNote({ id, change, done }: { id: string; change: string; done: () => void }) {
  const [n, setN] = useState("");
  const act = useDo(done);
  return (
    <span className="flex items-end gap-2">
      {act.view}
      <Field label="What changed?" value={n} onChange={setN} max={1500} />
      <ActionButton
        busy={act.busy}
        disabled={n.trim().length < 15}
        why="Describe it (15 characters or more)."
        onClick={() =>
          void act.run(
            `${BASE}/dpia/${id}/change`,
            "POST",
            { change, note: n },
            "Sent back for review.",
          )
        }
      >
        Send for review
      </ActionButton>
    </span>
  );
}
function Form({ opt, done }: { opt: Opts; done: () => void }) {
  const [t, setT] = useState("");
  const [desc, setDesc] = useState("");
  const [act0, setAct0] = useState("");
  const [f, setF] = useState(emptyFactors(opt.factors));
  const [m, setM] = useState<Mit[]>([]);
  const [nm, setNm] = useState({ text: "", reduces: 20, done: false });
  const [screen, setScreen] = useState<{
    score: number;
    level: string;
    triggers: string[];
    dpiaRequired: boolean;
    existing: { code: string; status: string } | null;
  } | null>(null);
  const act = useDo(done);
  const check = async () => {
    try {
      setScreen(
        await apiFetch(`${BASE}/dpia/screen`, {
          method: "POST",
          body: JSON.stringify({ factors: f, activityId: act0 || null }),
        }),
      );
    } catch {
      setScreen(null);
    }
  };
  const why =
    t.trim().length < 5
      ? "Give it a title."
      : desc.trim().length < 40
        ? "Describe the processing (40 characters or more)."
        : "";
  return (
    <Card title="New risk assessment">
      {act.view}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Title" value={t} onChange={setT} max={200} />
        <SelectField
          label="Registered activity (optional)"
          value={act0}
          blank="None"
          options={opt.activities.map((a) => ({ id: a.id, label: `${a.activity} (${a.code})` }))}
          onChange={setAct0}
        />
      </div>
      <Field
        label="What will be done with the data?"
        area
        rows={3}
        value={desc}
        onChange={setDesc}
        max={3000}
      />
      <FactorPicker
        factors={opt.factors}
        value={f}
        onChange={(v) => {
          setF(v);
          setScreen(null);
        }}
      />
      <ActionButton kind="plain" onClick={() => void check()}>
        Is a DPIA needed?
      </ActionButton>
      {screen && (
        <Banner
          tone={screen.dpiaRequired ? "warn" : "ok"}
          title={`Risk ${screen.score} of 100 (${lvl(screen.level)}) — ${screen.dpiaRequired ? "an assessment is required" : "no assessment required"}`}
        >
          {screen.triggers.length ? screen.triggers.join("; ") : "No high-risk triggers."}
          {screen.existing
            ? ` Existing: ${screen.existing.code} (${words(screen.existing.status)}).`
            : ""}
        </Banner>
      )}
      <div className="space-y-2">
        <h4 className="text-sm font-semibold">Safeguards</h4>
        {m.map((x, i) => (
          <p key={i} className="text-sm">
            {x.done ? "✔" : "○"} {x.text} ({x.reduces}%){" "}
            <button
              type="button"
              className="min-h-[44px] underline"
              onClick={() => setM(m.filter((_, j) => j !== i))}
            >
              Remove
            </button>
          </p>
        ))}
        <div className="grid gap-2 sm:grid-cols-[1fr_8rem_auto]">
          <Field
            label="Safeguard"
            value={nm.text}
            onChange={(v) => setNm({ ...nm, text: v })}
            max={300}
          />
          <Field
            label="Lowers risk by %"
            type="number"
            value={String(nm.reduces)}
            onChange={(v) => setNm({ ...nm, reduces: Number(v) })}
          />
          <ActionButton
            kind="plain"
            disabled={nm.text.trim().length < 8 || nm.reduces < 1 || nm.reduces > 40}
            why="Describe it (8+ characters), 1 to 40 percent."
            onClick={() => setM([...m, nm])}
          >
            Add
          </ActionButton>
        </div>
        {m.length > 0 && (
          <p className="text-xs text-ink/60">
            Mark safeguards as in place later; only those in place lower the risk.
          </p>
        )}
      </div>
      <ActionButton
        busy={act.busy}
        disabled={!!why}
        why={why}
        onClick={() =>
          void act.run(
            `${BASE}/dpia`,
            "POST",
            { title: t, description: desc, activityId: act0 || null, factors: f, mitigations: m },
            "Assessment sent for a decision.",
          )
        }
      >
        Save assessment
      </ActionButton>
    </Card>
  );
}
