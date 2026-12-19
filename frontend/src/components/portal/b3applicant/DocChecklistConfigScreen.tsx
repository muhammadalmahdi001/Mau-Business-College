// B3 ADS-003 — set which documents each programme asks applicants for, and see how the list changed over time.
// Routes called: GET /registry-b3-applicant/staff/checklists, /staff/checklists/types, /staff/checklists/:id, /staff/checklists/:id/history; POST /staff/checklists/:id, /staff/checklists/:id/copy
import { useEffect, useState } from "react";
import { Loaded, Notice, useAction, useGet, when } from "../ui51";
import { Card, Check, Field, TwoStep } from "../ui56";
import { Banner, Empty, Hint, PageHeader, ToneBadge } from "../ui57";
import { ActionButton, NumberBox, SelectField } from "../b3shared";

const BASE = "/registry-b3-applicant";
type Programme = {
  id: string;
  name: string;
  level: number | string | null;
  configured: boolean;
  documents: number;
};
type Item = {
  category: string;
  label: string;
  hint: string;
  mandatory: boolean;
  appliesWhen: "always" | "prior_learning";
  acceptedFormats: string[];
  maxSizeMb: number;
  sortOrder: number;
};
type Checklist = { configured: boolean; items: Item[] };
type Type = { id: string; label: string };
type Hist = { id: string; summary: string; changes: unknown; by: string; at: string };

export default function DocChecklistConfigScreen() {
  const programmes = useGet<Programme[]>(`${BASE}/staff/checklists`);
  const types = useGet<Type[]>(`${BASE}/staff/checklists/types`);
  const [pid, setPid] = useState("");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Application document checklists"
        intro="Choose a programme and say which documents applicants must upload, in what format and size. Programmes with no list of their own use the standard list."
      />
      <Loaded q={programmes} empty={<Empty>No programmes found.</Empty>}>
        {(rows) => (
          <>
            <SelectField
              label="Programme"
              value={pid}
              onChange={setPid}
              blank="Choose a programme…"
              options={rows.map((p) => ({
                id: p.id,
                label: `${p.name}${p.configured ? ` (${p.documents} documents)` : " (standard list)"}`,
              }))}
            />
            {pid && (
              <Loaded q={types}>
                {(t) => (
                  <Editor
                    key={pid}
                    programmeId={pid}
                    types={t}
                    others={rows.filter((p) => p.id !== pid && p.configured)}
                    onSaved={programmes.reload}
                  />
                )}
              </Loaded>
            )}
          </>
        )}
      </Loaded>
    </div>
  );
}

function Editor({
  programmeId,
  types,
  others,
  onSaved,
}: {
  programmeId: string;
  types: Type[];
  others: Programme[];
  onSaved: () => void;
}) {
  const q = useGet<Checklist>(`${BASE}/staff/checklists/${programmeId}`, [programmeId]);
  const hist = useGet<Hist[]>(`${BASE}/staff/checklists/${programmeId}/history`, [programmeId]);
  const [items, setItems] = useState<Item[]>([]);
  const [from, setFrom] = useState("");
  useEffect(() => {
    if (q.data) setItems(q.data.items.map((i) => ({ ...i })));
  }, [q.data]);
  const done = () => {
    q.reload();
    hist.reload();
    onSaved();
  };
  const save = useAction(done);
  const copy = useAction(done);
  const patch = (n: number, p: Partial<Item>) =>
    setItems((a) => a.map((x, i) => (i === n ? { ...x, ...p } : x)));
  const move = (n: number, d: number) =>
    setItems((a) => {
      const b = [...a];
      const t = b[n];
      b[n] = b[n + d];
      b[n + d] = t;
      return b;
    });
  const add = () =>
    setItems((a) => [
      ...a,
      {
        category: types[0]?.id ?? "certificate",
        label: "",
        hint: "",
        mandatory: true,
        appliesWhen: "always",
        acceptedFormats: ["pdf", "jpg", "png"],
        maxSizeMb: 5,
        sortOrder: a.length,
      },
    ]);
  const why =
    items.length === 0
      ? "Add at least one document."
      : items.some((i) => !i.label.trim())
        ? "Every document needs a name."
        : items.some((i) => i.acceptedFormats.length === 0)
          ? "Every document needs at least one accepted file type."
          : "";
  return (
    <Loaded q={q}>
      {(c) => (
        <div className="space-y-4">
          {!c.configured && (
            <Banner tone="neutral" title="This programme uses the standard list">
              Saving creates a list of its own. Applicants already in progress will see the new
              list.
            </Banner>
          )}
          <ul className="space-y-3">
            {items.map((it, n) => (
              <li key={n}>
                <Card title={`Document ${n + 1}`}>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <SelectField
                      label="Kind"
                      value={it.category}
                      onChange={(v) => patch(n, { category: v })}
                      options={types.map((t) => ({ id: t.id, label: t.label }))}
                    />
                    <Field
                      label="Name shown to the applicant"
                      value={it.label}
                      onChange={(v) => patch(n, { label: v })}
                      max={120}
                    />
                  </div>
                  <div className="mt-3">
                    <Field
                      label="Help text"
                      value={it.hint}
                      onChange={(v) => patch(n, { hint: v })}
                      max={300}
                      hint="Tell the applicant what a good upload looks like."
                    />
                  </div>
                  <div className="mt-3 grid gap-3 sm:grid-cols-3">
                    <Field
                      label="Accepted file types"
                      value={it.acceptedFormats.join(", ")}
                      onChange={(v) =>
                        patch(n, {
                          acceptedFormats: v
                            .split(/[,\s]+/)
                            .map((s) => s.replace(/^\./, "").toLowerCase())
                            .filter(Boolean)
                            .slice(0, 6),
                        })
                      }
                      hint="For example: pdf, jpg, png"
                    />
                    <NumberBox
                      label="Largest file (MB)"
                      value={String(it.maxSizeMb)}
                      onChange={(v) =>
                        patch(n, {
                          maxSizeMb: Math.min(25, Math.max(1, Math.round(Number(v)) || 1)),
                        })
                      }
                      min={1}
                      max={25}
                    />
                    <SelectField
                      label="Needed"
                      value={it.appliesWhen}
                      onChange={(v) => patch(n, { appliesWhen: v as Item["appliesWhen"] })}
                      options={[
                        { id: "always", label: "Always" },
                        { id: "prior_learning", label: "Only if prior learning is claimed" },
                      ]}
                    />
                  </div>
                  <div className="mt-2">
                    <Check
                      label="Applicant must provide this before review"
                      checked={it.mandatory}
                      onChange={(v) => patch(n, { mandatory: v })}
                    />
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-3">
                    <ActionButton kind="plain" disabled={n === 0} onClick={() => move(n, -1)}>
                      Move up
                    </ActionButton>
                    <ActionButton
                      kind="plain"
                      disabled={n === items.length - 1}
                      onClick={() => move(n, 1)}
                    >
                      Move down
                    </ActionButton>
                    <TwoStep
                      label="Remove"
                      sure="Yes, remove"
                      danger
                      onYes={() => setItems((a) => a.filter((_, i) => i !== n))}
                    />
                  </div>
                </Card>
              </li>
            ))}
          </ul>
          {items.length < 15 && (
            <ActionButton kind="plain" onClick={add}>
              Add a document
            </ActionButton>
          )}
          <div>
            <ActionButton
              busy={save.busy}
              disabled={!!why}
              why={why}
              onClick={() =>
                void save.run(
                  `${BASE}/staff/checklists/${programmeId}`,
                  "POST",
                  { items },
                  "Checklist saved.",
                )
              }
            >
              Save checklist
            </ActionButton>
          </div>
          <Notice msg={save.msg} err={save.err} />
          {others.length > 0 && (
            <Card title="Copy from another programme">
              <SelectField
                label="Copy the list from"
                value={from}
                onChange={setFrom}
                blank="Choose a programme…"
                options={others.map((p) => ({ id: p.id, label: p.name }))}
                hint="Replaces this programme's list. The change is kept in the history."
              />
              <div className="mt-2">
                <ActionButton
                  kind="warn"
                  busy={copy.busy}
                  disabled={!from}
                  why="Choose a programme to copy from."
                  onClick={() =>
                    void copy.run(
                      `${BASE}/staff/checklists/${programmeId}/copy`,
                      "POST",
                      { fromProgrammeId: from },
                      "List copied.",
                    )
                  }
                >
                  Copy list
                </ActionButton>
              </div>
              <Notice msg={copy.msg} err={copy.err} />
            </Card>
          )}
          <Card title="Change history">
            <Loaded q={hist} empty={<Empty>No changes yet.</Empty>}>
              {(rows) =>
                rows.length === 0 ? (
                  <Empty>No changes yet.</Empty>
                ) : (
                  <ul className="divide-y text-sm">
                    {rows.map((h) => (
                      <li key={h.id} className="py-2">
                        <ToneBadge text={when(h.at)} tone="neutral" /> {h.by}: {h.summary}
                      </li>
                    ))}
                  </ul>
                )
              }
            </Loaded>
            <Hint>Each save records who changed what.</Hint>
          </Card>
        </div>
      )}
    </Loaded>
  );
}
