// A60 CMP016-CMP020 — curriculum documents: a learner reads the syllabus, scheme of work, assessment guide and occupational standard that apply to them, grouped by kind and searchable;
// staff look up what is attached to a programme, unit or competency and remove a wrong attachment.
// Real routes (under /registry-cmp38): GET /documents/mine, GET /documents?scopeType=&scopeId=, DELETE /documents/:id.
import { useMemo, useState } from "react";
import { Loaded, Notice, useAction, useGet } from "./ui51";
import { Chip, Figure, FigureRow, TwoStep } from "./ui56";
import { Field } from "./ui56";
import { Pick } from "./ui52";
import { Banner, Hint, asArr, type Rec } from "./ui57";
import { Go, ItemList, idOf, pick, stampOf } from "./ui59";
import { Aside, Block, Select, listIn, sortBy, tallyBy } from "./ui60";

const B = "/registry-cmp38";
const KINDS: Record<string, { label: string; about: string }> = {
  syllabus: { label: "Syllabus", about: "What the course covers and what you will be able to do." },
  scheme_of_work: {
    label: "Scheme of work",
    about: "Week by week plan of lessons and activities.",
  },
  assessment_guide: {
    label: "Assessment guide",
    about: "How you will be assessed and what is expected.",
  },
  occupational_standard: {
    label: "Occupational standard",
    about: "The national standard the competencies come from.",
  },
  unit_outline: { label: "Unit outline", about: "A short summary of one unit." },
  other: { label: "Other", about: "Other documents about the course." },
};
const kindWord = (k: string) =>
  KINDS[k]?.label ?? k.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
const SCOPES = [
  { id: "programme", label: "A programme" },
  { id: "unit", label: "A unit" },
  { id: "competency", label: "A competency" },
];

function DocList({
  rows,
  canRemove,
  onRemove,
  busy,
}: {
  rows: Rec[];
  canRemove?: boolean;
  onRemove?: (id: string) => void;
  busy?: boolean;
}) {
  return (
    <ItemList
      rows={rows}
      empty="No documents match."
      title={(r) => pick(r, "title") || "Untitled document"}
      meta={(r) => [
        { k: "Kind", v: kindWord(pick(r, "kind")) },
        { k: "About", v: pick(r, "scopeType") ? `${pick(r, "scopeType")}` : "—" },
        { k: "Added", v: stampOf(r.createdAt) },
      ]}
      body={(r) => (
        <span className="text-xs text-ink/60">{KINDS[pick(r, "kind")]?.about ?? ""}</span>
      )}
      actions={(r) =>
        canRemove && onRemove ? (
          <TwoStep
            label={busy ? "Removing…" : "Remove"}
            danger
            sure="Yes, remove"
            onYes={() => onRemove(idOf(r))}
          />
        ) : null
      }
    />
  );
}

export function MyCurriculumDocs() {
  const q = useGet<unknown>(`${B}/documents/mine`);
  const [kind, setKind] = useState("");
  const [find, setFind] = useState("");
  const rows = listIn(q.data);
  const shown = useMemo(
    () =>
      sortBy(
        rows.filter(
          (r) =>
            (!kind || pick(r, "kind") === kind) &&
            pick(r, "title").toLowerCase().includes(find.trim().toLowerCase()),
        ),
        "title",
      ),
    [rows, kind, find],
  );
  const kinds = tallyBy(rows, (r) => pick(r, "kind"));
  return (
    <div className="space-y-4">
      <Aside>
        These are the official documents for your programme. Read the assessment guide before every
        assessment so you know what is expected.
      </Aside>
      <FigureRow>
        <Figure label="Documents" value={rows.length} />
        <Figure label="Kinds" value={kinds.length} />
      </FigureRow>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Search" value={find} onChange={setFind} placeholder="Part of a title" />
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Kind of document">
        <Chip on={kind === ""} onClick={() => setKind("")} count={rows.length}>
          All
        </Chip>
        {Object.keys(KINDS)
          .filter((k) => rows.some((r) => pick(r, "kind") === k))
          .map((k) => (
            <Chip
              key={k}
              on={kind === k}
              onClick={() => setKind(k)}
              count={rows.filter((r) => pick(r, "kind") === k).length}
            >
              {kindWord(k)}
            </Chip>
          ))}
      </div>
      <Loaded q={q}>
        {() =>
          rows.length === 0 ? (
            <Banner>No curriculum documents have been attached to your programme yet.</Banner>
          ) : (
            <DocList rows={shown} />
          )
        }
      </Loaded>
    </div>
  );
}

export function StaffCurriculumDocs() {
  const [scope, setScope] = useState("programme");
  const [scopeId, setScopeId] = useState("");
  const programmes = useGet<unknown>(scope === "programme" ? "/programmes" : null);
  const comps = useGet<unknown>(scope === "competency" ? "/competency-map/competencies" : null);
  const q = useGet<unknown>(
    scopeId ? `${B}/documents?scopeType=${scope}&scopeId=${encodeURIComponent(scopeId)}` : null,
  );
  const act = useAction(q.reload);
  const opts = useMemo(() => {
    const src = scope === "programme" ? programmes.data : comps.data;
    return asArr<Rec>(src, "items", "programmes", "competencies").map((c) => ({
      id: idOf(c),
      label: `${pick(c, "code") ? `${pick(c, "code")} · ` : ""}${pick(c, "name", "title")}`,
    }));
  }, [scope, programmes.data, comps.data]);
  const rows = listIn(q.data);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <Select
          label="Look at documents of"
          value={scope}
          onChange={(v) => {
            setScope(v);
            setScopeId("");
          }}
          options={SCOPES.filter((s) => s.id !== "unit")}
        />
        <div className="min-w-[16rem] flex-1">
          <Pick
            label={scope === "programme" ? "Programme" : "Competency"}
            value={scopeId}
            onChange={setScopeId}
            options={opts}
            none="Choose…"
          />
        </div>
        <Go quiet onClick={q.reload} disabled={!scopeId}>
          Refresh
        </Go>
      </div>
      {!scopeId ? (
        <p className="text-sm text-ink/60">Choose something to see the documents attached to it.</p>
      ) : (
        <Block title={`${rows.length} ${rows.length === 1 ? "document" : "documents"}`}>
          <Loaded q={q}>
            {() => (
              <DocList
                rows={rows}
                canRemove
                busy={act.busy}
                onRemove={(id) =>
                  act.run(
                    `${B}/documents/${encodeURIComponent(id)}`,
                    "DELETE",
                    undefined,
                    "Document removed.",
                  )
                }
              />
            )}
          </Loaded>
          <Notice msg={act.msg} err={act.err} />
          <Hint>
            Removing an attachment does not delete the file itself. Documents are attached from the
            file library.
          </Hint>
        </Block>
      )}
    </div>
  );
}
