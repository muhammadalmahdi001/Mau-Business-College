// A56 — the learner's reading desk: course reading lists with how much is done, a shelf of what they are reading (with page/percent progress),
// a citation maker (APA, MLA, Harvard), "tell me when it is back" alerts, and reporting a broken link.
// Real routes (under /registry-lib): GET /course-lists/mine, GET /course-lists/:id/completion/mine, GET|POST /progress, POST /progress/:id, POST /progress/:id/clear,
// GET /resources/:id/cite?style=, GET|POST /subscriptions, POST /subscriptions/:id/remove, GET /access-expiry/mine, POST /resources/:id/report-broken. Search uses GET /library?q=.
// Replaces generated forms for LIB021 reading lists, LIB023 progress, LIB015 citation, LIB033 availability alerts, LIB028 broken reports, LIB026 access expiry, LIB044 completion.
import { useMemo, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { Badge, PortalSection } from "../../components/portal/Primitives";
import { EmptyState } from "../../components/portal/StateViews";
import RelatedTools from "../../components/portal/RelatedTools";
import { Loaded, Notice, TabPanel, Tabs, useAction, useGet } from "../../components/portal/ui51";
import {
  Card,
  Field,
  Figure,
  FigureRow,
  Meter,
  SearchBox,
  StatusPill,
  SubHead,
  dayOnly,
  plural,
  useCall,
  useFilter,
} from "../../components/portal/ui56";
import { Pick } from "../../components/portal/ui52";
import { useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

const B = "/registry-lib";
type Item = {
  resourceId: string;
  priority: string;
  weekNo: number | null;
  note: string | null;
  resource: { id: string; title: string; author?: string | null; type?: string } | null;
};
type ListWith = { list: { id: string; title: string; courseId: string }; items: Item[] };
type Completion = {
  listId: string;
  title: string;
  total: number;
  done: number;
  required: number;
  requiredDone: number;
  percent: number;
  requiredPercent: number;
};
type ShelfRow = {
  resourceId: string;
  title?: string;
  percent: number;
  lastPage?: number | null;
  status: string;
  updatedAt?: string;
};
type Shelf = { reading: ShelfRow[]; done: ShelfRow[] };
type Found = { id: string; title: string; author?: string | null; type?: string };
type Sub = { id: string; kind: string; resourceId: string | null; subject: string | null };
type Expiry = { id: string; resourceId: string; expiresAt: string; reason?: string | null };
type Cite = { style: string; citation: string };

const TABS = [
  { id: "lists", label: "Reading lists" },
  { id: "shelf", label: "My shelf" },
  { id: "cite", label: "Cite a source" },
  { id: "alerts", label: "Alerts and problems" },
];
const PRIORITY_NOTE: Record<string, string> = {
  required: "Must read",
  recommended: "Recommended",
  further: "Further reading",
};

/* ---------- progress control used by lists and shelf ---------- */
function ProgressControl({
  resourceId,
  percent,
  onSaved,
}: {
  resourceId: string;
  percent: number;
  onSaved: () => void;
}) {
  const [v, setV] = useState(String(percent));
  const act = useAction(onSaved);
  const n = Number(v);
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <label className="sr-only" htmlFor={`pg-${resourceId}`}>
        Percent read
      </label>
      <input
        id={`pg-${resourceId}`}
        type="number"
        min={0}
        max={100}
        className="input w-20"
        value={v}
        onChange={(e) => setV(e.target.value)}
      />
      <button
        type="button"
        className="btn-secondary disabled:opacity-50"
        disabled={act.busy || v === "" || n < 0 || n > 100 || Number.isNaN(n)}
        onClick={() => act.run(`${B}/progress/${resourceId}`, "POST", { percent: n }, "Saved.")}
      >
        Save
      </button>
      {percent < 100 && (
        <button
          type="button"
          className="text-sm text-navy underline"
          disabled={act.busy}
          onClick={() =>
            act.run(`${B}/progress/${resourceId}`, "POST", { done: true }, "Marked as finished.")
          }
        >
          Finished
        </button>
      )}
      <Notice msg={act.msg} err={act.err} />
    </span>
  );
}

/* ---------- reading lists ---------- */
function ListCard({
  l,
  shelf,
  reload,
}: {
  l: ListWith;
  shelf: Map<string, number>;
  reload: () => void;
}) {
  const comp = useGet<Completion>(`${B}/course-lists/${l.list.id}/completion/mine`, [
    l.list.id,
    shelf.size,
  ]);
  const [only, setOnly] = useState("all");
  const items = l.items.filter((i) => only === "all" || i.priority === only);
  return (
    <Card title={l.list.title}>
      <Loaded q={comp}>
        {(c) => (
          <div className="mb-3 space-y-1">
            <p className="text-sm">
              {c.done} of {plural(c.total, "item")} finished · {c.requiredDone} of {c.required}{" "}
              required
            </p>
            <Meter value={c.percent} label={`${l.list.title}: ${c.percent}% finished`} />
            {c.required > 0 && c.requiredPercent < 100 && (
              <p className="text-xs text-ink/60">Finish the required readings first.</p>
            )}
          </div>
        )}
      </Loaded>
      <div className="mb-2 max-w-xs">
        <Pick
          label="Show"
          value={only}
          onChange={(v) => setOnly(v || "all")}
          options={[
            { id: "all", label: "Everything" },
            { id: "required", label: "Must read" },
            { id: "recommended", label: "Recommended" },
            { id: "further", label: "Further reading" },
          ]}
          none="Choose…"
        />
      </div>
      <ul className="divide-y divide-line">
        {items.map((i) => {
          const pctNow = shelf.get(i.resourceId) ?? 0;
          return (
            <li key={i.resourceId} className="py-2 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{i.resource?.title ?? "Removed resource"}</span>
                <Badge tone={i.priority === "required" ? "danger" : "neutral"}>
                  {PRIORITY_NOTE[i.priority] ?? i.priority}
                </Badge>
                {i.weekNo ? <span className="text-xs text-ink/60">Week {i.weekNo}</span> : null}
                {pctNow >= 100 && <Badge tone="ok">Finished</Badge>}
              </div>
              {i.resource?.author && <p className="text-xs text-ink/60">{i.resource.author}</p>}
              {i.note && <p className="mt-0.5 text-xs italic text-ink/70">{i.note}</p>}
              {i.resource && (
                <div className="mt-1">
                  <ProgressControl resourceId={i.resourceId} percent={pctNow} onSaved={reload} />
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

function Lists({ shelf, reload }: { shelf: Map<string, number>; reload: () => void }) {
  const q = useGet<ListWith[]>(`${B}/course-lists/mine`);
  return (
    <Loaded q={q}>
      {(rows) =>
        rows.length === 0 ? (
          <EmptyState
            title="No reading lists yet"
            hint="Your trainers publish reading lists for each course."
          />
        ) : (
          <div className="space-y-4">
            {rows.map((l) => (
              <ListCard key={l.list.id} l={l} shelf={shelf} reload={reload} />
            ))}
          </div>
        )
      }
    </Loaded>
  );
}

/* ---------- shelf ---------- */
function ShelfTab({ q }: { q: ReturnType<typeof useGet<Shelf>> }) {
  const act = useAction(q.reload);
  const [which, setWhich] = useState("reading");
  return (
    <Loaded q={q}>
      {(s) => {
        const rows = which === "reading" ? s.reading : s.done;
        return (
          <div className="space-y-3">
            <FigureRow>
              <Figure label="Reading now" value={s.reading.length} />
              <Figure label="Finished" value={s.done.length} tone="ok" />
            </FigureRow>
            <div className="max-w-xs">
              <Pick
                label="Show"
                value={which}
                onChange={(v) => setWhich(v || "reading")}
                options={[
                  { id: "reading", label: "Reading now" },
                  { id: "done", label: "Finished" },
                ]}
                none="Choose…"
              />
            </div>
            {rows.length === 0 ? (
              <EmptyState
                title={which === "reading" ? "Nothing in progress" : "Nothing finished yet"}
              />
            ) : (
              <ul className="space-y-2">
                {rows.map((r) => (
                  <li key={r.resourceId} className="border border-line bg-white p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium">{r.title ?? "Resource"}</span>
                      <StatusPill status={r.status === "done" ? "ok finished" : r.status} />
                    </div>
                    <div className="my-1 max-w-sm">
                      <Meter value={r.percent} label={`${r.title ?? "Resource"}: ${r.percent}%`} />
                    </div>
                    <p className="text-xs text-ink/60">
                      {r.percent}%{r.lastPage ? ` · page ${r.lastPage}` : ""}
                      {r.updatedAt ? ` · last read ${dayOnly(r.updatedAt)}` : ""}
                    </p>
                    <div className="mt-1 flex flex-wrap items-center gap-3">
                      <ProgressControl
                        resourceId={r.resourceId}
                        percent={r.percent}
                        onSaved={q.reload}
                      />
                      <button
                        type="button"
                        className="text-sm text-navy underline"
                        onClick={() =>
                          act.run(
                            `${B}/progress/${r.resourceId}/clear`,
                            "POST",
                            {},
                            "Removed from your shelf.",
                          )
                        }
                      >
                        Remove from shelf
                      </button>
                    </div>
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

/* ---------- search helper ---------- */
function ResourceSearch({ onPick, picked }: { onPick: (r: Found) => void; picked?: Found | null }) {
  const [text, setText] = useState("");
  const call = useCall<Found[]>();
  return (
    <div className="space-y-2">
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim()) void call.call(`/library?q=${encodeURIComponent(text.trim())}`, "GET");
        }}
      >
        <div className="min-w-[14rem] flex-1">
          <Field label="Find a book or article" value={text} onChange={setText} max={200} />
        </div>
        <button className="btn-secondary disabled:opacity-50" disabled={call.busy || !text.trim()}>
          Search
        </button>
      </form>
      <Notice err={call.err} />
      {picked && (
        <p className="text-sm">
          Chosen: <strong>{picked.title}</strong>
        </p>
      )}
      {call.data &&
        (call.data.length === 0 ? (
          <p className="text-sm text-ink/70">Nothing found.</p>
        ) : (
          <ul className="max-h-56 divide-y divide-line overflow-y-auto border border-line bg-white text-sm">
            {call.data.slice(0, 30).map((r) => (
              <li key={r.id}>
                <button
                  type="button"
                  className="w-full px-3 py-1.5 text-left hover:bg-cream"
                  onClick={() => onPick(r)}
                >
                  {r.title}
                  {r.author ? <span className="text-xs text-ink/60"> · {r.author}</span> : null}
                </button>
              </li>
            ))}
          </ul>
        ))}
    </div>
  );
}

/* ---------- citation ---------- */
function CiteTab({ shelfRows }: { shelfRows: ShelfRow[] }) {
  const [res, setRes] = useState<Found | null>(null);
  const [style, setStyle] = useState("apa");
  const [saved, setSaved] = useState<{ title: string; style: string; text: string }[]>([]);
  const call = useCall<Cite>();
  const [copied, setCopied] = useState("");
  const make = async (r: Found) => {
    setRes(r);
    const out = await call.call(`${B}/resources/${r.id}/cite?style=${style}`, "GET");
    if (out)
      setSaved((p) =>
        [
          { title: r.title, style, text: out.citation },
          ...p.filter((x) => !(x.title === r.title && x.style === style)),
        ].slice(0, 20),
      );
  };
  const copy = async (t: string) => {
    try {
      await navigator.clipboard.writeText(t);
      setCopied(t);
    } catch {
      setCopied("");
    }
  };
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title="Choose a source">
        <div className="mb-3 max-w-xs">
          <Pick
            label="Citation style"
            value={style}
            onChange={(v) => setStyle(v || "apa")}
            options={[
              { id: "apa", label: "APA" },
              { id: "mla", label: "MLA" },
              { id: "harvard", label: "Harvard" },
            ]}
            none="Choose…"
          />
        </div>
        <ResourceSearch picked={res} onPick={(r) => void make(r)} />
        {shelfRows.length > 0 && (
          <div className="mt-3 border-t border-line pt-2">
            <p className="text-sm font-medium">Or pick from your shelf</p>
            <ul className="mt-1 flex flex-wrap gap-2">
              {shelfRows.slice(0, 12).map((r) => (
                <li key={r.resourceId}>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => void make({ id: r.resourceId, title: r.title ?? "Resource" })}
                  >
                    {r.title ?? "Resource"}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        <Notice err={call.err} />
      </Card>
      <Card title="Your citations">
        {saved.length === 0 ? (
          <p className="text-sm text-ink/70">
            Choose a source to make a citation. They stay here until you leave the page.
          </p>
        ) : (
          <ul className="space-y-2">
            {saved.map((c) => (
              <li key={c.title + c.style} className="border border-line bg-white p-2 text-sm">
                <p className="text-xs uppercase tracking-wide text-ink/60">{c.style}</p>
                <p>{c.text}</p>
                <button
                  type="button"
                  className="mt-1 text-navy underline"
                  onClick={() => void copy(c.text)}
                >
                  {copied === c.text ? "Copied" : "Copy"}
                </button>
              </li>
            ))}
          </ul>
        )}
        {saved.length > 1 && (
          <button
            type="button"
            className="btn-secondary mt-3"
            onClick={() =>
              void copy(
                [...saved]
                  .map((s) => s.text)
                  .sort((a, b) => a.localeCompare(b))
                  .join("\n\n"),
              )
            }
          >
            Copy all as a reference list (A to Z)
          </button>
        )}
      </Card>
    </div>
  );
}

/* ---------- alerts and problems ---------- */
function Alerts() {
  const subs = useGet<Sub[]>(`${B}/subscriptions`);
  const ends = useGet<Expiry[]>(`${B}/access-expiry/mine`);
  const [kind, setKind] = useState("available_again");
  const [subject, setSubject] = useState("");
  const [res, setRes] = useState<Found | null>(null);
  const [broken, setBroken] = useState<Found | null>(null);
  const [detail, setDetail] = useState("");
  const act = useAction(() => {
    subs.reload();
  });
  const rep = useAction();
  const filt = useFilter(subs.data ?? [], (s) => `${s.kind} ${s.subject ?? ""}`);
  const bad = kind === "available_again" ? !res : subject.trim().length < 2;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title="Tell me when…">
        <form
          className="space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (
              await act.run(
                `${B}/subscriptions`,
                "POST",
                kind === "available_again"
                  ? { kind, resourceId: res?.id }
                  : { kind, subject: subject.trim() },
                "You will be told.",
              )
            ) {
              setSubject("");
              setRes(null);
            }
          }}
        >
          <Pick
            label="What for"
            value={kind}
            onChange={(v) => setKind(v || "available_again")}
            options={[
              { id: "available_again", label: "A book comes back and I can borrow it" },
              { id: "new_in_subject", label: "Something new is added on a subject" },
            ]}
            none="Choose…"
          />
          {kind === "available_again" ? (
            <ResourceSearch picked={res} onPick={setRes} />
          ) : (
            <Field
              label="Subject"
              value={subject}
              onChange={setSubject}
              max={80}
              placeholder="e.g. accounting"
            />
          )}
          <button className="btn-primary disabled:opacity-50" disabled={act.busy || bad}>
            Follow
          </button>
          <Notice msg={act.msg} err={act.err} />
        </form>
        <div className="mt-4 border-t border-line pt-3">
          <SubHead title="What you follow" />
          <Loaded q={subs}>
            {() =>
              filt.shown.length === 0 ? (
                <p className="text-sm text-ink/70">You are not following anything.</p>
              ) : (
                <>
                  {(subs.data?.length ?? 0) > 6 && (
                    <SearchBox value={filt.query} onChange={filt.setQuery} />
                  )}
                  <ul className="divide-y divide-line text-sm">
                    {filt.shown.map((s) => (
                      <li key={s.id} className="flex items-center justify-between py-1.5">
                        <span>
                          {s.kind === "available_again"
                            ? "A book coming back"
                            : `New in "${s.subject}"`}
                        </span>
                        <button
                          type="button"
                          className="text-navy underline"
                          onClick={() =>
                            act.run(`${B}/subscriptions/${s.id}/remove`, "POST", {}, "Stopped.")
                          }
                        >
                          Stop
                        </button>
                      </li>
                    ))}
                  </ul>
                </>
              )
            }
          </Loaded>
        </div>
      </Card>
      <div className="space-y-4">
        <Card title="Report a broken link or file">
          <form
            className="space-y-3"
            onSubmit={async (e) => {
              e.preventDefault();
              if (
                broken &&
                (await rep.run(
                  `${B}/resources/${broken.id}/report-broken`,
                  "POST",
                  { detail: detail.trim() || undefined },
                  "Thank you. The librarian has been told.",
                ))
              ) {
                setBroken(null);
                setDetail("");
              }
            }}
          >
            <ResourceSearch picked={broken} onPick={setBroken} />
            <Field
              label="What went wrong?"
              value={detail}
              onChange={setDetail}
              area
              rows={2}
              max={500}
              hint="Optional. For example: the page says not found."
            />
            <button className="btn-primary disabled:opacity-50" disabled={rep.busy || !broken}>
              Send report
            </button>
            <Notice msg={rep.msg} err={rep.err} />
          </form>
        </Card>
        <Card title="Access that will end">
          <Loaded q={ends}>
            {(rows) =>
              rows.length === 0 ? (
                <p className="text-sm text-ink/70">None of your library access has an end date.</p>
              ) : (
                <ul className="divide-y divide-line text-sm">
                  {rows.map((r) => (
                    <li key={r.id} className="py-1.5">
                      Ends {dayOnly(r.expiresAt)}
                      {r.reason ? <span className="text-xs text-ink/60"> · {r.reason}</span> : null}
                    </li>
                  ))}
                </ul>
              )
            }
          </Loaded>
        </Card>
      </div>
    </div>
  );
}

export default function StudentReadingShelf() {
  const userName = useCurrentUserName();
  const shelf = useGet<Shelf>(`${B}/progress`);
  const [tab, setTab] = useState("lists");
  const pctMap = useMemo(
    () =>
      new Map(
        [...(shelf.data?.reading ?? []), ...(shelf.data?.done ?? [])].map((r) => [
          r.resourceId,
          r.percent,
        ]),
      ),
    [shelf.data],
  );
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <h1 className="font-display text-2xl">My reading</h1>
      <p className="mt-1 max-w-2xl text-sm text-ink/70">
        Your course reading lists, where you have got to, and quick citations for your assignments.
      </p>
      <div className="mt-4">
        <PortalSection title="Reading">
          <Tabs tabs={TABS} value={tab} onChange={setTab} label="Reading sections" />
          <TabPanel id={tab}>
            {tab === "lists" && <Lists shelf={pctMap} reload={shelf.reload} />}
            {tab === "shelf" && <ShelfTab q={shelf} />}
            {tab === "cite" && (
              <CiteTab shelfRows={[...(shelf.data?.reading ?? []), ...(shelf.data?.done ?? [])]} />
            )}
            {tab === "alerts" && <Alerts />}
          </TabPanel>
        </PortalSection>
      </div>
      <RelatedTools area="studentReadingShelf" />
    </PortalShell>
  );
}
