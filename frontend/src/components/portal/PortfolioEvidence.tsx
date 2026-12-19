// A56 — portfolio evidence tools for a learner: tag items, see which unit outcomes the portfolio proves, and go back through an item's version history.
// Real routes (under /registry-port41): GET /tags/cloud, GET /tags/find?tag=, GET|POST /items/:id/tags, POST /items/:id/tags/remove,
// GET /outcomes/coverage?unitId=, GET|POST /items/:id/outcomes, POST /items/:id/outcomes/remove,
// GET /items/:id/versions, GET /items/:id/versions/compare?a=&b=, POST /items/:id/versions/restore.
import { useState } from "react";
import { Badge } from "./Primitives";
import { EmptyState } from "./StateViews";
import { Loaded, Notice, useAction, useGet } from "./ui51";
import {
  Card,
  Chip,
  Field,
  Figure,
  FigureRow,
  Meter,
  StatusPill,
  SubHead,
  TwoStep,
  pct,
  plural,
  stamp,
} from "./ui56";
import { Pick, type Rec } from "./ui52";

const B = "/registry-port41";
export type PortfolioItemLite = {
  id: string;
  title: string;
  category?: string;
  reviewStatus?: string;
};

/* ---------- tags ---------- */
type Cloud = { tag: string; items: number }[];

function ItemTags({ item, onChanged }: { item: PortfolioItemLite; onChanged: () => void }) {
  const q = useGet<string[]>(`${B}/items/${item.id}/tags`, [item.id]);
  const act = useAction(() => {
    q.reload();
    onChanged();
  });
  const [text, setText] = useState("");
  const add = async () => {
    const tags = text
      .split(/[,;\n]/)
      .map((t) => t.trim())
      .filter(Boolean)
      .slice(0, 8);
    if (!tags.length) return;
    if (await act.run(`${B}/items/${item.id}/tags`, "POST", { tags }, "Tags added.")) setText("");
  };
  return (
    <Loaded q={q}>
      {(tags) => (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            {tags.length === 0 && <span className="text-sm text-ink/60">No tags yet.</span>}
            {tags.map((t) => (
              <span
                key={t}
                className="inline-flex items-center gap-1 rounded-full bg-navy/10 px-3 py-1 text-sm"
              >
                {t}
                <button
                  type="button"
                  aria-label={`Remove tag ${t}`}
                  className="text-ink/60 hover:text-red-700"
                  onClick={() =>
                    act.run(`${B}/items/${item.id}/tags/remove`, "POST", { tag: t }, "Tag removed.")
                  }
                >
                  ×
                </button>
              </span>
            ))}
          </div>
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void add();
            }}
          >
            <div className="min-w-[14rem] flex-1">
              <Field
                label="Add tags"
                value={text}
                onChange={setText}
                hint="Separate with commas. Up to 8 at a time, for example welding, safety, teamwork."
              />
            </div>
            <button
              className="btn-secondary disabled:opacity-50"
              disabled={act.busy || !text.trim()}
            >
              Add
            </button>
          </form>
          <Notice msg={act.msg} err={act.err} />
        </div>
      )}
    </Loaded>
  );
}

export function TagsPanel({ items }: { items: PortfolioItemLite[] }) {
  const cloud = useGet<Cloud>(`${B}/tags/cloud`);
  const [picked, setPicked] = useState("");
  const [tag, setTag] = useState("");
  const found = useGet<PortfolioItemLite[]>(
    tag ? `${B}/tags/find?tag=${encodeURIComponent(tag)}` : null,
    [tag],
  );
  const item = items.find((i) => i.id === picked);
  return (
    <div className="space-y-4">
      <Card title="Your tags">
        <Loaded q={cloud}>
          {(c) =>
            c.length === 0 ? (
              <p className="text-sm text-ink/70">
                You have not tagged anything yet. Tags help you and your reviewers find evidence
                quickly.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {c.map((t) => (
                  <Chip
                    key={t.tag}
                    on={tag === t.tag}
                    count={t.items}
                    onClick={() => setTag(tag === t.tag ? "" : t.tag)}
                  >
                    {t.tag}
                  </Chip>
                ))}
              </div>
            )
          }
        </Loaded>
        {tag && (
          <div className="mt-3 border-t border-line pt-3">
            <SubHead title={`Items tagged “${tag}”`} />
            <Loaded q={found}>
              {(rows) =>
                rows.length ? (
                  <ul className="mt-2 space-y-1 text-sm">
                    {rows.map((r) => (
                      <li
                        key={r.id}
                        className="flex items-center justify-between gap-2 border-b border-line py-1"
                      >
                        <span>{r.title}</span>
                        <StatusPill status={r.reviewStatus} />
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-2 text-sm text-ink/70">No items carry this tag any more.</p>
                )
              }
            </Loaded>
          </div>
        )}
      </Card>
      <Card title="Tag an item">
        {items.length === 0 ? (
          <p className="text-sm text-ink/70">Add something to your portfolio first.</p>
        ) : (
          <div className="space-y-3">
            <Pick
              label="Item"
              value={picked}
              onChange={setPicked}
              options={items.map((i) => ({ id: i.id, label: i.title }))}
              none="Choose an item…"
            />
            {item && <ItemTags key={item.id} item={item} onChanged={cloud.reload} />}
          </div>
        )}
      </Card>
    </div>
  );
}

/* ---------- outcomes ---------- */
type Coverage = {
  total: number;
  evidenced: number;
  approvedCover: number;
  rows: {
    outcomeId: string;
    unitId: string;
    code: string;
    description: string;
    evidenced: boolean;
    items: number;
    approved: number;
    itemTitles: string[];
  }[];
};
type Mapped = { outcomeId: string; note?: string | null }[];

function MapForm({
  items,
  outcome,
  onDone,
}: {
  items: PortfolioItemLite[];
  outcome: Coverage["rows"][number];
  onDone: () => void;
}) {
  const [itemId, setItemId] = useState("");
  const [note, setNote] = useState("");
  const act = useAction(onDone);
  return (
    <form
      className="mt-2 grid gap-2 border-t border-line pt-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
      onSubmit={async (e) => {
        e.preventDefault();
        if (
          await act.run(
            `${B}/items/${itemId}/outcomes`,
            "POST",
            { outcomeId: outcome.outcomeId, ...(note.trim() ? { note: note.trim() } : {}) },
            "Evidence linked.",
          )
        ) {
          setItemId("");
          setNote("");
        }
      }}
    >
      <Pick
        label="Item that proves it"
        value={itemId}
        onChange={setItemId}
        options={items.map((i) => ({ id: i.id, label: i.title }))}
        none="Choose an item…"
      />
      <Field
        label="How does it prove it?"
        value={note}
        onChange={setNote}
        max={400}
        hint="One sentence."
      />
      <button className="btn-primary disabled:opacity-50" disabled={act.busy || !itemId}>
        Link
      </button>
      <div className="sm:col-span-3">
        <Notice msg={act.msg} err={act.err} />
      </div>
    </form>
  );
}

function ItemOutcomes({
  item,
  rows,
  onChanged,
}: {
  item: PortfolioItemLite;
  rows: Coverage["rows"];
  onChanged: () => void;
}) {
  const q = useGet<Mapped>(`${B}/items/${item.id}/outcomes`, [item.id]);
  const act = useAction(() => {
    q.reload();
    onChanged();
  });
  return (
    <Loaded q={q}>
      {(m) =>
        m.length === 0 ? (
          <p className="text-sm text-ink/70">This item is not linked to any outcome yet.</p>
        ) : (
          <ul className="space-y-1 text-sm">
            {m.map((x) => {
              const o = rows.find((r) => r.outcomeId === x.outcomeId);
              return (
                <li
                  key={x.outcomeId}
                  className="flex flex-wrap items-center justify-between gap-2 border-b border-line py-1"
                >
                  <span>
                    <strong>{o?.code ?? "Outcome"}</strong> {o?.description}
                    {x.note ? <em className="block text-xs text-ink/60">“{x.note}”</em> : null}
                  </span>
                  <TwoStep
                    danger
                    label="Unlink"
                    sure="Yes, unlink"
                    onYes={() =>
                      void act.run(
                        `${B}/items/${item.id}/outcomes/remove`,
                        "POST",
                        { outcomeId: x.outcomeId },
                        "Unlinked.",
                      )
                    }
                  />
                </li>
              );
            })}
          </ul>
        )
      }
    </Loaded>
  );
}

export function OutcomesPanel({ items }: { items: PortfolioItemLite[] }) {
  const q = useGet<Coverage>(`${B}/outcomes/coverage`);
  const [open, setOpen] = useState("");
  const [only, setOnly] = useState<"all" | "gaps">("all");
  const [item, setItem] = useState("");
  return (
    <Loaded q={q}>
      {(c) => {
        const shown = c.rows.filter((r) => (only === "gaps" ? !r.evidenced : true));
        const picked = items.find((i) => i.id === item);
        return (
          <div className="space-y-4">
            <FigureRow>
              <Figure label="Outcomes in your units" value={c.total} />
              <Figure
                label="With evidence"
                value={`${c.evidenced} (${pct(c.evidenced, c.total)}%)`}
                tone={c.evidenced === c.total && c.total ? "ok" : "warn"}
              />
              <Figure
                label="Approved by a reviewer"
                value={c.approvedCover}
                tone={c.approvedCover ? "ok" : undefined}
              />
              <Figure
                label="Still to prove"
                value={c.total - c.evidenced}
                tone={c.total - c.evidenced ? "warn" : "ok"}
              />
            </FigureRow>
            <Meter value={c.evidenced} max={Math.max(1, c.total)} label="Outcomes with evidence" />
            <div className="flex gap-2">
              <Chip on={only === "all"} onClick={() => setOnly("all")}>
                All outcomes
              </Chip>
              <Chip on={only === "gaps"} onClick={() => setOnly("gaps")}>
                Only the gaps
              </Chip>
            </div>
            {shown.length === 0 ? (
              <EmptyState
                title={c.total ? "No gaps. Every outcome has evidence." : "No outcomes yet"}
                hint="Outcomes come from the units you are enrolled in."
              />
            ) : (
              <ul className="space-y-2">
                {shown.map((r) => (
                  <li key={r.outcomeId} className="border border-line bg-white p-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="text-sm">
                        <span className="font-mono text-xs text-ink/60">{r.code}</span>{" "}
                        <span>{r.description}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        {r.evidenced ? (
                          <Badge tone={r.approved ? "ok" : "warn"}>
                            {r.approved
                              ? "Approved evidence"
                              : `${plural(r.items, "item")} waiting`}
                          </Badge>
                        ) : (
                          <Badge tone="danger">No evidence</Badge>
                        )}
                        <button
                          type="button"
                          className="text-sm text-navy underline"
                          onClick={() => setOpen(open === r.outcomeId ? "" : r.outcomeId)}
                        >
                          {open === r.outcomeId ? "Close" : "Link evidence"}
                        </button>
                      </div>
                    </div>
                    {r.itemTitles.length > 0 && (
                      <p className="mt-1 text-xs text-ink/60">
                        Proved by: {r.itemTitles.join(", ")}
                      </p>
                    )}
                    {open === r.outcomeId && (
                      <MapForm items={items} outcome={r} onDone={q.reload} />
                    )}
                  </li>
                ))}
              </ul>
            )}
            <Card title="What does this item prove?">
              <Pick
                label="Item"
                value={item}
                onChange={setItem}
                options={items.map((i) => ({ id: i.id, label: i.title }))}
                none="Choose an item…"
              />
              {picked && (
                <div className="mt-2">
                  <ItemOutcomes key={picked.id} item={picked} rows={c.rows} onChanged={q.reload} />
                </div>
              )}
            </Card>
          </div>
        );
      }}
    </Loaded>
  );
}

/* ---------- version history ---------- */
type Version = {
  version: number;
  title?: string;
  description?: string | null;
  category?: string;
  linkUrl?: string | null;
  changedAt?: string;
  at?: string;
  changedBy?: string;
  changedFields?: string[];
  note?: string;
};
type Compare = {
  a?: Rec;
  b?: Rec;
  changes?: { field: string; from: unknown; to: unknown }[];
  diff?: { field: string; from: unknown; to: unknown }[];
} & Rec;

export function VersionsPanel({ items }: { items: PortfolioItemLite[] }) {
  const [id, setId] = useState("");
  const q = useGet<Version[]>(id ? `${B}/items/${id}/versions` : null, [id]);
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const cmp = useGet<Compare>(
    id && a && b && a !== b ? `${B}/items/${id}/versions/compare?a=${a}&b=${b}` : null,
    [id, a, b],
  );
  const act = useAction(q.reload);
  return (
    <div className="space-y-4">
      <div className="max-w-md">
        <Pick
          label="Item"
          value={id}
          onChange={(v) => {
            setId(v);
            setA("");
            setB("");
          }}
          options={items.map((i) => ({ id: i.id, label: i.title }))}
          none="Choose an item…"
        />
      </div>
      {!id ? (
        <EmptyState
          title="Choose an item"
          hint="Every time you change an item the old version is kept, so you can look back or go back."
        />
      ) : (
        <Loaded q={q}>
          {(vs) =>
            vs.length === 0 ? (
              <EmptyState
                title="No earlier versions"
                hint="This item has not been changed since you added it."
              />
            ) : (
              <div className="space-y-3">
                <ol className="space-y-2">
                  {vs.map((v) => (
                    <li key={v.version} className="border border-line bg-white p-3 text-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium">
                          Version {v.version}
                          {v.title ? ` · ${v.title}` : ""}
                        </span>
                        <span className="text-xs text-ink/60">{stamp(v.changedAt ?? v.at)}</span>
                      </div>
                      {v.description && <p className="mt-1 text-ink/80">{v.description}</p>}
                      {v.changedFields && v.changedFields.length > 0 && (
                        <p className="mt-1 text-xs text-ink/60">
                          Changed: {v.changedFields.join(", ")}
                        </p>
                      )}
                      <div className="mt-2 flex flex-wrap items-center gap-3">
                        <label className="flex items-center gap-1 text-xs">
                          <input
                            type="radio"
                            name="va"
                            checked={a === String(v.version)}
                            onChange={() => setA(String(v.version))}
                          />{" "}
                          Compare from
                        </label>
                        <label className="flex items-center gap-1 text-xs">
                          <input
                            type="radio"
                            name="vb"
                            checked={b === String(v.version)}
                            onChange={() => setB(String(v.version))}
                          />{" "}
                          Compare to
                        </label>
                        <TwoStep
                          label="Go back to this version"
                          sure="Yes, restore"
                          onYes={() =>
                            void act.run(
                              `${B}/items/${id}/versions/restore`,
                              "POST",
                              { version: v.version },
                              `Version ${v.version} restored.`,
                            )
                          }
                        />
                      </div>
                    </li>
                  ))}
                </ol>
                <Notice msg={act.msg} err={act.err} />
                {a && b && a === b && (
                  <p className="text-sm text-ink/70">Choose two different versions to compare.</p>
                )}
                {cmp.data && (
                  <Card title={`What changed between version ${a} and version ${b}`}>
                    {(cmp.data.changes ?? cmp.data.diff ?? []).length ? (
                      <table className="w-full text-left text-sm">
                        <thead>
                          <tr className="text-xs text-ink/60">
                            <th className="pb-1 pr-2">Field</th>
                            <th className="pb-1 pr-2">Before</th>
                            <th className="pb-1">After</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line">
                          {(cmp.data.changes ?? cmp.data.diff ?? []).map((c) => (
                            <tr key={c.field}>
                              <th scope="row" className="py-1 pr-2 font-normal">
                                {c.field}
                              </th>
                              <td className="py-1 pr-2 text-ink/70">{String(c.from ?? "—")}</td>
                              <td className="py-1">{String(c.to ?? "—")}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : (
                      <p className="text-sm text-ink/70">These two versions are the same.</p>
                    )}
                  </Card>
                )}
                {cmp.err && (
                  <p role="alert" className="text-sm text-red-700">
                    {cmp.err}
                  </p>
                )}
              </div>
            )
          }
        </Loaded>
      )}
    </div>
  );
}
