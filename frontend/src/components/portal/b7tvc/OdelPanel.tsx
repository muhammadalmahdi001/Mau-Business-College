// Routes called: GET /registry-b7-tvc/odel, /odel/courses; POST /odel/snapshot, /odel/thresholds
import { useState } from "react";
import { Loaded, useGet, day, when } from "../ui51";
import { Card, Figure, FigureRow } from "../ui56";
import { Banner } from "../ui57";
import { ActionButton, NumberBox, SelectField } from "../b3shared";
import { useDo } from "../b6shared/b6kit";
import { Status } from "../b7shared/b7kit";

const BASE = "/registry-b7-tvc";
type Rag = { value: number | null; target: number; rag: string };
type Threshold = {
  key: string;
  label: string;
  value: number;
  unit: string;
  source: string;
  clauseRef: string | null;
};
type Board = {
  windowDays: number;
  courses: number;
  metrics: Record<string, number>;
  rag: Record<string, Rag>;
  overall: string;
  thresholds: Threshold[];
  canWork: boolean;
  history: { id: string; takenAt: string; windowDays: number; overall: string }[];
};
const RAG_LABEL: Record<string, string> = {
  activeLearners: "Learners active online",
  liveHeld: "Live sessions that went ahead",
  marking: "Typical days to mark work",
  feedback: "Learners giving feedback",
  sittings: "Most sittings of one unit",
};
const RAG_TONE: Record<string, string> = {
  green: "approved",
  amber: "due_soon",
  red: "overdue",
  none: "neutral",
};
const RAG_TEXT: Record<string, string> = {
  green: "On target",
  amber: "Close",
  red: "Off target",
  none: "No data yet",
};

export default function OdelPanel() {
  const [days, setDays] = useState("30");
  const q = useGet<Board>(`${BASE}/odel?days=${days}`);
  const courses = useGet<{
    items: {
      id: string;
      title: string;
      learners: number;
      overall: string;
      active: number | null;
      live: number | null;
      marking: number | null;
    }[];
  }>(`${BASE}/odel/courses?days=${days}`);
  const act = useDo(q.reload);
  return (
    <Loaded q={q}>
      {(d) => (
        <div className="space-y-4">
          {act.view}
          <Banner tone="neutral" title="Where these numbers come from">
            The standard TVETS 05:2023 sets only the number of sittings and the blended-learning
            range. Other targets are the college's own and are marked as such below.
          </Banner>
          <div className="flex flex-wrap items-end gap-3">
            <SelectField
              label="Period"
              value={days}
              onChange={setDays}
              options={[
                { id: "14", label: "Last 14 days" },
                { id: "30", label: "Last 30 days" },
                { id: "90", label: "Last 90 days" },
              ]}
            />
            {d.canWork && (
              <ActionButton
                busy={act.busy}
                onClick={() =>
                  void act.run(
                    `${BASE}/odel/snapshot`,
                    "POST",
                    { days: Number(days) },
                    "Snapshot saved to the history.",
                  )
                }
              >
                Save a snapshot for the record
              </ActionButton>
            )}
          </div>
          <FigureRow>
            <Figure
              label="Overall"
              value={RAG_TEXT[d.overall] ?? d.overall}
              tone={d.overall === "red" ? "danger" : d.overall === "amber" ? "warn" : undefined}
            />
            <Figure label="Courses" value={d.courses} />
            <Figure label="Learners" value={d.metrics.learners ?? 0} />
          </FigureRow>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {Object.entries(d.rag).map(([k, r]) => (
              <Card key={k} title={RAG_LABEL[k] ?? k}>
                <p className="text-2xl font-semibold tabular-nums">
                  {r.value === null ? "—" : r.value}
                </p>
                <p className="text-xs text-ink/60">Target {r.target}</p>
                <Status s={RAG_TONE[r.rag] ?? "neutral"} text={RAG_TEXT[r.rag] ?? r.rag} />
              </Card>
            ))}
          </div>
          <Loaded q={courses}>
            {(c) =>
              c.items.length > 0 ? (
                <Card title="By course">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left text-xs uppercase text-ink/60">
                        <th className="py-1">Course</th>
                        <th className="py-1">Learners</th>
                        <th className="py-1">Active %</th>
                        <th className="py-1">Marking days</th>
                        <th className="py-1">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {c.items.map((r) => (
                        <tr key={r.id} className="border-t border-line">
                          <td className="py-1">{r.title}</td>
                          <td className="py-1">{r.learners}</td>
                          <td className="py-1">{r.active ?? "—"}</td>
                          <td className="py-1">{r.marking ?? "—"}</td>
                          <td className="py-1">
                            <Status
                              s={RAG_TONE[r.overall] ?? "neutral"}
                              text={RAG_TEXT[r.overall] ?? r.overall}
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </Card>
              ) : null
            }
          </Loaded>
          <Card title="Targets">
            <ul className="space-y-2">
              {d.thresholds.map((t) => (
                <ThresholdRow key={t.key} t={t} canWork={d.canWork} reload={q.reload} />
              ))}
            </ul>
          </Card>
          {d.history.length > 0 && (
            <Card title="Saved snapshots">
              <ul className="text-sm">
                {d.history.map((h) => (
                  <li key={h.id}>
                    {when(h.takenAt)} — {h.windowDays} days —{" "}
                    <Status
                      s={RAG_TONE[h.overall] ?? "neutral"}
                      text={RAG_TEXT[h.overall] ?? h.overall}
                    />
                  </li>
                ))}
              </ul>
            </Card>
          )}
          <p className="text-xs text-ink/50">Figures as of {day(new Date().toISOString())}.</p>
        </div>
      )}
    </Loaded>
  );
}

function ThresholdRow({
  t,
  canWork,
  reload,
}: {
  t: Threshold;
  canWork: boolean;
  reload: () => void;
}) {
  const act = useDo(reload);
  const [v, setV] = useState(String(t.value));
  const locked = t.source === "standard";
  return (
    <li className="grid items-end gap-2 border-t border-line pt-2 first:border-t-0 sm:grid-cols-[1fr_140px_auto]">
      <div>
        <p className="text-sm font-medium">{t.label}</p>
        <p className="text-xs text-ink/60">
          {locked
            ? `Set by TVETS 05:2023${t.clauseRef ? `, clause ${t.clauseRef}` : ""} — cannot be changed here`
            : "College target"}{" "}
          ({t.unit})
        </p>
      </div>
      {canWork && !locked ? (
        <>
          <NumberBox label={`Target for ${t.label}`} value={v} onChange={setV} min={0} />
          <ActionButton
            busy={act.busy}
            disabled={v === "" || Number(v) === t.value}
            why="Change the number first."
            onClick={() =>
              void act.run(
                `${BASE}/odel/thresholds`,
                "POST",
                { key: t.key, value: Number(v) },
                "Target saved.",
              )
            }
          >
            Save
          </ActionButton>
        </>
      ) : (
        <p className="text-sm tabular-nums">{t.value}</p>
      )}
      {act.view}
    </li>
  );
}
