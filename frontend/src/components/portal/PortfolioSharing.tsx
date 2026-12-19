// A56 — a learner's control over who sees the portfolio: share it with one reviewer for a limited time, switch each item's visibility,
// archive a finished course's portfolio, and read the log of who has looked.
// Real routes (under /registry-port41): GET /visibility/levels, GET /visibility, POST /visibility/all, POST /items/:id/visibility,
// GET|POST /shares, POST /shares/:id/revoke, GET /archives, POST /archives, POST /archives/:id/restore, GET /access/mine?days=.
// Trainers who can be chosen as a reviewer come from GET /student-hub/trainers.
import { useMemo, useState } from "react";
import { Badge } from "./Primitives";
import { EmptyState } from "./StateViews";
import { Loaded, Notice, useAction, useGet } from "./ui51";
import {
  Card,
  Chip,
  Field,
  Figure,
  FigureRow,
  StatusPill,
  SubHead,
  TwoStep,
  dayOnly,
  plural,
  stamp,
} from "./ui56";
import { Pick } from "./ui52";
import { apiFetch } from "../../lib/api";
import type { PortfolioItemLite } from "./PortfolioEvidence";

const B = "/registry-port41";

/* ---------- visibility ---------- */
type Level = string;
const LEVEL_WORDS: Record<string, { label: string; hint: string }> = {
  private: { label: "Only me", hint: "Nobody else can open it." },
  reviewers: { label: "My reviewers", hint: "Trainers and assessors who review your work." },
  course: { label: "My course", hint: "Your trainer and people on your course." },
  institution: { label: "The whole college", hint: "Any signed-in member of the college." },
};
const levelLabel = (l: string) => LEVEL_WORDS[l]?.label ?? l;

export function VisibilityPanel() {
  const levels = useGet<Level[]>(`${B}/visibility/levels`);
  const mine = useGet<{ itemId: string; title: string; level: string }[]>(`${B}/visibility`);
  const act = useAction(mine.reload);
  const [bulk, setBulk] = useState("");
  const options = (levels.data ?? Object.keys(LEVEL_WORDS)).map((l) => ({
    id: l,
    label: levelLabel(l),
  }));
  return (
    <Loaded q={mine}>
      {(rows) => {
        const counts = options.map((o) => ({
          ...o,
          n: rows.filter((r) => r.level === o.id).length,
        }));
        return (
          <div className="space-y-4">
            <FigureRow>
              {counts.map((c) => (
                <Figure
                  key={c.id}
                  label={c.label}
                  value={c.n}
                  hint={LEVEL_WORDS[c.id]?.hint}
                  tone={c.id === "institution" && c.n ? "warn" : undefined}
                />
              ))}
            </FigureRow>
            <Card title="Change everything at once">
              <div className="flex flex-wrap items-end gap-3">
                <div className="w-64">
                  <Pick
                    label="Set every item to"
                    value={bulk}
                    onChange={setBulk}
                    options={options}
                    none="Choose who can see…"
                  />
                </div>
                <button
                  type="button"
                  className="btn-secondary disabled:opacity-50"
                  disabled={!bulk || act.busy}
                  onClick={() =>
                    act.run(
                      `${B}/visibility/all`,
                      "POST",
                      { level: bulk },
                      `Every item is now visible to: ${levelLabel(bulk)}.`,
                    )
                  }
                >
                  Apply to all items
                </button>
              </div>
            </Card>
            {rows.length === 0 ? (
              <EmptyState
                title="No items yet"
                hint="Items you add to your portfolio appear here with who can see them."
              />
            ) : (
              <ul className="space-y-1">
                {rows.map((r) => (
                  <li
                    key={r.itemId}
                    className="grid items-center gap-2 border border-line bg-white p-2 sm:grid-cols-[1fr_14rem]"
                  >
                    <span className="text-sm">{r.title}</span>
                    <label className="text-sm">
                      <span className="sr-only">Who can see {r.title}</span>
                      <select
                        className="input w-full"
                        value={r.level}
                        disabled={act.busy}
                        onChange={(e) =>
                          act.run(
                            `${B}/items/${r.itemId}/visibility`,
                            "POST",
                            { level: e.target.value },
                            "Saved.",
                          )
                        }
                      >
                        {options.map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  </li>
                ))}
              </ul>
            )}
            <Notice msg={act.msg} err={act.err} />
          </div>
        );
      }}
    </Loaded>
  );
}

/* ---------- shares ---------- */
type Trainer = { userId: string; fullName: string; courses: string[] };
type Share = {
  id: string;
  reviewerUserId: string;
  items: number;
  expiresAt: string;
  state: string;
  lastViewedAt?: string | null;
};
type Created = { id: string; token?: string; code?: string; expiresAt?: string };

export function SharesPanel({ items }: { items: PortfolioItemLite[] }) {
  const trainers = useGet<Trainer[]>("/student-hub/trainers");
  const shares = useGet<Share[]>(`${B}/shares`);
  const act = useAction(shares.reload);
  const [reviewer, setReviewer] = useState("");
  const [days, setDays] = useState("14");
  const [chosen, setChosen] = useState<string[]>([]);
  const [all, setAll] = useState(true);
  const [made, setMade] = useState<Created | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const nameOf = useMemo(
    () => new Map((trainers.data ?? []).map((t) => [t.userId, t.fullName])),
    [trainers.data],
  );
  const create = async () => {
    setBusy(true);
    setErr("");
    setMade(null);
    try {
      const out = await apiFetch<Created>(`${B}/shares`, {
        method: "POST",
        body: JSON.stringify({
          reviewerUserId: reviewer,
          expiresInDays: Number(days),
          ...(all ? {} : { itemIds: chosen }),
        }),
      });
      setMade(out);
      shares.reload();
    } catch (e) {
      setErr((e as Error).message || "The share could not be made.");
    } finally {
      setBusy(false);
    }
  };
  const bad = !reviewer || !Number(days) || (!all && chosen.length === 0);
  return (
    <div className="space-y-4">
      <Card title="Share with a reviewer">
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!bad) void create();
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <Pick
              label="Who should see it?"
              value={reviewer}
              onChange={setReviewer}
              options={(trainers.data ?? []).map((t) => ({
                id: t.userId,
                label: `${t.fullName}${t.courses.length ? ` (${t.courses.slice(0, 2).join(", ")})` : ""}`,
              }))}
              none="Choose a trainer…"
              hint="Only your own trainers can be chosen here."
            />
            <Pick
              label="For how long?"
              value={days}
              onChange={setDays}
              options={[3, 7, 14, 30, 60].map((d) => ({ id: String(d), label: `${d} days` }))}
              none="Choose…"
            />
          </div>
          <fieldset>
            <legend className="text-sm font-medium">What do you share?</legend>
            <label className="mt-1 flex items-center gap-2 text-sm">
              <input type="radio" checked={all} onChange={() => setAll(true)} /> My whole portfolio
              ({plural(items.length, "item")})
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="radio" checked={!all} onChange={() => setAll(false)} /> Only the items I
              pick
            </label>
            {!all && (
              <div className="mt-2 flex flex-wrap gap-2">
                {items.map((i) => (
                  <Chip
                    key={i.id}
                    on={chosen.includes(i.id)}
                    onClick={() =>
                      setChosen(
                        chosen.includes(i.id)
                          ? chosen.filter((x) => x !== i.id)
                          : [...chosen, i.id],
                      )
                    }
                  >
                    {i.title}
                  </Chip>
                ))}
              </div>
            )}
          </fieldset>
          <button className="btn-primary disabled:opacity-50" disabled={busy || bad}>
            {busy ? "Sharing…" : "Share"}
          </button>
          <Notice err={err} />
        </form>
        {made && (
          <div role="status" className="mt-3 border border-forest/40 bg-forest/5 p-3 text-sm">
            <p className="font-medium">Shared. Your reviewer has been told.</p>
            {(made.token ?? made.code) && (
              <p className="mt-1">
                Share code (give it to them if they ask):{" "}
                <code className="bg-white px-1">{made.token ?? made.code}</code>
              </p>
            )}
            <p className="mt-1 text-xs text-ink/60">
              You can stop the share at any time from the list below.
            </p>
          </div>
        )}
      </Card>
      <SubHead title="Your shares" />
      <Loaded q={shares}>
        {(rows) =>
          rows.length === 0 ? (
            <EmptyState title="You have not shared your portfolio" />
          ) : (
            <ul className="space-y-2">
              {rows.map((s) => (
                <li
                  key={s.id}
                  className="flex flex-wrap items-center justify-between gap-2 border border-line bg-white p-3 text-sm"
                >
                  <div>
                    <p className="font-medium">{nameOf.get(s.reviewerUserId) ?? "A reviewer"}</p>
                    <p className="text-xs text-ink/60">
                      {plural(s.items, "item")} · until {dayOnly(s.expiresAt)}
                      {s.lastViewedAt
                        ? ` · last opened ${stamp(s.lastViewedAt)}`
                        : " · not opened yet"}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <StatusPill status={s.state} />
                    {s.state === "active" && (
                      <TwoStep
                        danger
                        label="Stop sharing"
                        sure="Yes, stop"
                        onYes={() =>
                          void act.run(
                            `${B}/shares/${s.id}/revoke`,
                            "POST",
                            undefined,
                            "Sharing stopped.",
                          )
                        }
                      />
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
      <Notice msg={act.msg} err={act.err} />
    </div>
  );
}

/* ---------- archives ---------- */
type Archive = {
  id: string;
  courseId: string;
  reason: string;
  at: string;
  restoredAt?: string | null;
  sections: number;
};
export function ArchivePanel() {
  const q = useGet<Archive[]>(`${B}/archives`);
  const courses = useGet<{ courseId: string; title: string }[]>("/me/courses");
  const act = useAction(q.reload);
  const [courseId, setCourseId] = useState("");
  const [reason, setReason] = useState("");
  const titleOf = new Map((courses.data ?? []).map((c) => [c.courseId, c.title]));
  return (
    <div className="space-y-4">
      <p className="max-w-2xl text-sm text-ink/70">
        When a course is finished you can put its portfolio sections away so they stop cluttering
        your portfolio. A copy is kept and you can bring it back.
      </p>
      <Card title="Archive a course's portfolio">
        <form
          className="grid gap-3 md:grid-cols-[14rem_1fr_auto] md:items-end"
          onSubmit={async (e) => {
            e.preventDefault();
            if (
              await act.run(
                `${B}/archives`,
                "POST",
                { courseId, reason: reason.trim() },
                "Archived.",
              )
            ) {
              setCourseId("");
              setReason("");
            }
          }}
        >
          <Pick
            label="Course"
            value={courseId}
            onChange={setCourseId}
            options={(courses.data ?? []).map((c) => ({ id: c.courseId, label: c.title }))}
            none="Choose a course…"
          />
          <Field
            label="Why?"
            value={reason}
            onChange={setReason}
            max={300}
            hint="At least 5 characters, for example “Course completed”."
          />
          <button
            className="btn-secondary disabled:opacity-50"
            disabled={act.busy || !courseId || reason.trim().length < 5}
          >
            Archive
          </button>
        </form>
        <Notice msg={act.msg} err={act.err} />
      </Card>
      <Loaded q={q}>
        {(rows) =>
          rows.length === 0 ? (
            <EmptyState title="Nothing archived" />
          ) : (
            <ul className="space-y-2">
              {rows.map((a) => (
                <li
                  key={a.id}
                  className="flex flex-wrap items-center justify-between gap-2 border border-line bg-white p-3 text-sm"
                >
                  <div>
                    <p className="font-medium">{titleOf.get(a.courseId) ?? "Course"}</p>
                    <p className="text-xs text-ink/60">
                      {plural(a.sections, "section")} · archived {dayOnly(a.at)} · {a.reason}
                    </p>
                  </div>
                  {a.restoredAt ? (
                    <Badge tone="ok">Restored {dayOnly(a.restoredAt)}</Badge>
                  ) : (
                    <TwoStep
                      label="Bring it back"
                      sure="Yes, restore"
                      onYes={() =>
                        void act.run(
                          `${B}/archives/${a.id}/restore`,
                          "POST",
                          undefined,
                          "Restored.",
                        )
                      }
                    />
                  )}
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </div>
  );
}

/* ---------- who has looked ---------- */
type Look = { at: string; viewerRole: string; via: string; action: string; itemId?: string | null };
const VIA_WORDS: Record<string, string> = {
  owner: "You",
  share: "A share you made",
  staff: "College staff",
  export: "An export",
};
export function AccessLogPanel({ items }: { items: PortfolioItemLite[] }) {
  const [days, setDays] = useState("90");
  const q = useGet<Look[]>(`${B}/access/mine?days=${days}`, [days]);
  const [via, setVia] = useState("");
  const title = new Map(items.map((i) => [i.id, i.title]));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-48">
          <Pick
            label="Look back"
            value={days}
            onChange={(v) => setDays(v || "90")}
            options={[7, 30, 90, 180, 365].map((d) => ({ id: String(d), label: `${d} days` }))}
            none="Choose…"
          />
        </div>
        <div className="flex gap-2 pb-1">
          <Chip on={via === ""} onClick={() => setVia("")}>
            All
          </Chip>
          {Object.keys(VIA_WORDS)
            .filter((k) => k !== "owner")
            .map((k) => (
              <Chip key={k} on={via === k} onClick={() => setVia(k)}>
                {VIA_WORDS[k]}
              </Chip>
            ))}
        </div>
      </div>
      <Loaded q={q}>
        {(rows) => {
          const shown = rows.filter((r) => !via || r.via === via);
          return shown.length === 0 ? (
            <EmptyState
              title="Nobody else has looked"
              hint="This list shows people other than you who opened your portfolio."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-line text-xs text-ink/60">
                    <th className="pb-2 pr-3">When</th>
                    <th className="pb-2 pr-3">Who</th>
                    <th className="pb-2 pr-3">How</th>
                    <th className="pb-2">What</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {shown.map((r, i) => (
                    <tr key={i}>
                      <td className="py-1.5 pr-3 whitespace-nowrap">{stamp(r.at)}</td>
                      <td className="py-1.5 pr-3">
                        {r.viewerRole.replace(/_/g, " ").toLowerCase()}
                      </td>
                      <td className="py-1.5 pr-3">{VIA_WORDS[r.via] ?? r.via}</td>
                      <td className="py-1.5">
                        {r.itemId ? (title.get(r.itemId) ?? "An item") : "Whole portfolio"} ·{" "}
                        {r.action}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }}
      </Loaded>
    </div>
  );
}
