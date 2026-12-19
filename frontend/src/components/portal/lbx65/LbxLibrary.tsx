// A65 LBX — Library desk. Real routes: GET /library/federated, GET /library/ (find resources), GET /library/analytics/report, GET /library/analytics/usage,
// POST|DELETE /library/:resourceId/grant-access[/:userId], GET /library/bookmarks/mine, DELETE /library/bookmarks/:resourceId,
// GET|POST|PATCH|DELETE /library/reading-lists[/:id], POST|DELETE /library/reading-lists/:id/items[/:resourceId],
// GET /self-service-2/bookmarks, GET|POST /self-service-2/reading-lists, POST|DELETE /self-service-2/reading-lists/:id/items[/:resourceId].
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, StatusPill, TwoStep, dayOnly } from "../ui56";
import { Banner, Empty, Segmented, asArr, num, rec, str, type Rec } from "../ui57";
import { PersonPicker, useDirectory } from "../ui58";
import { Go, Tally } from "../ui59";
import { FormCard } from "../ui60";
import { AutoTable, nice } from "../ui61";
import { Section } from "../ui62";
import { LBR } from "./libraryRoutes";
import { SS } from "./self-service-2Routes";

const rowsOf = (d: unknown, ...k: string[]): Rec[] =>
  Array.isArray(d) ? (d as Rec[]) : asArr<Rec>(d, ...k);
const Status = ({ act }: { act: { msg: string; err: string } }) => (
  <>
    {act.msg && (
      <p role="status" className="text-sm text-green-800">
        {act.msg}
      </p>
    )}
    {act.err && (
      <p role="alert" className="text-sm text-red-700">
        {act.err}
      </p>
    )}
  </>
);

/** Finds library resources by words; the caller decides what to do with the one chosen. */
export function ResourceFinder({
  onPick,
  actionLabel,
}: {
  onPick: (r: Rec) => void;
  actionLabel: string;
}) {
  const [q, setQ] = useState("");
  const term = q.trim();
  const res = useGet<unknown>(
    term.length >= 2 ? `${LBR.getRoot}?q=${encodeURIComponent(term)}` : null,
    [term],
  );
  const rows = rowsOf(res.data, "resources", "items").slice(0, 12);
  return (
    <div className="space-y-2">
      <Field
        label="Find a resource"
        value={q}
        onChange={setQ}
        hint="Type at least 2 letters of the title or author."
      />
      {term.length >= 2 && (
        <Loaded q={res}>
          {() =>
            rows.length === 0 ? (
              <Empty>No resource matches “{term}”.</Empty>
            ) : (
              <ul className="space-y-1">
                {rows.map((r) => (
                  <li
                    key={str(r.id)}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-2 text-sm"
                  >
                    <span>
                      {str(r.title)}{" "}
                      <span className="text-xs text-ink/60">
                        {str(r.author)} · {nice(str(r.type))}
                      </span>
                    </span>
                    <Go quiet onClick={() => onPick(r)}>
                      {actionLabel}
                    </Go>
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      )}
    </div>
  );
}

export function FederatedSearchPanel() {
  const [q, setQ] = useState("");
  const [term, setTerm] = useState("");
  const res = useGet<unknown>(term ? `${LBR.getFederated}?q=${encodeURIComponent(term)}` : null, [
    term,
  ]);
  const d = rec(res.data);
  const results = rowsOf(d.results);
  const statuses = rowsOf(d.statuses);
  const bad = q.trim().length < 2 ? "Type at least 2 characters to search." : "";
  return (
    <div className="space-y-3">
      <Banner>
        This searches our own catalogue and the outside collections we are connected to, in one go.
      </Banner>
      <FormCard
        title="Search every collection"
        submit="Search"
        disabled={!!bad}
        onSubmit={() => setTerm(q.trim())}
      >
        {bad && q && <p className="text-xs text-ink/60">Searching is off because: {bad}</p>}
        <Field label="Words to look for" value={q} onChange={setQ} />
      </FormCard>
      {term && (
        <Loaded q={res}>
          {() => (
            <div className="space-y-3">
              {statuses.length > 0 && (
                <ul className="flex flex-wrap gap-2 text-xs">
                  {statuses.map((s, i) => (
                    <li key={i} className="flex items-center gap-1 rounded bg-cream px-2 py-1">
                      {str(s.source ?? s.name)}{" "}
                      <StatusPill status={str(s.status) || (s.ok === false ? "Failed" : "Ok")} />
                    </li>
                  ))}
                </ul>
              )}
              {results.length === 0 ? (
                <Empty>Nothing found for “{term}”.</Empty>
              ) : (
                <ul className="space-y-2 text-sm">
                  {results.map((r, i) => (
                    <li key={str(r.id) || i} className="rounded border border-line bg-white p-3">
                      <div className="font-medium">{str(r.title)}</div>
                      <p className="text-xs text-ink/60">
                        {str(r.author)} {str(r.source) && `· ${str(r.source)}`}
                      </p>
                      {str(r.url ?? r.link).startsWith("http") && (
                        <a
                          className="text-xs text-brand underline"
                          href={str(r.url ?? r.link)}
                          target="_blank"
                          rel="noreferrer"
                        >
                          Open
                        </a>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </Loaded>
      )}
    </div>
  );
}

export function LibraryUsagePanel() {
  const [days, setDays] = useState("30");
  const q = useGet<unknown>(`${LBR.getAnalyticsReport}${days ? `?days=${days}` : ""}`, [days]);
  const usage = useGet<unknown>(`${LBR.getAnalyticsUsage}${days ? `?days=${days}` : ""}`, [days]);
  const d = rec(q.data);
  const rows = rowsOf(usage.data, "rows");
  const totals = rec(d.totals);
  return (
    <div className="space-y-3">
      <Segmented
        name="lbx-days"
        value={days}
        onChange={setDays}
        options={[
          { id: "7", label: "Last week" },
          { id: "30", label: "Last 30 days" },
          { id: "90", label: "Last 90 days" },
          { id: "", label: "All time" },
        ]}
      />
      <Loaded q={q}>
        {() => (
          <div className="space-y-3">
            {Object.keys(totals).length > 0 && (
              <Tally
                items={Object.entries(totals)
                  .filter(([, v]) => typeof v === "number")
                  .map(([k, v]) => ({ k: nice(k), v: num(v) }))}
              />
            )}
            {rows.length === 0 ? (
              <Empty>No library use in this period.</Empty>
            ) : (
              <AutoTable rows={rows} caption="Use of each resource" skip={["resourceId", "id"]} />
            )}
          </div>
        )}
      </Loaded>
    </div>
  );
}

export function GrantAccessPanel() {
  const dir = useDirectory();
  const [res, setRes] = useState<Rec | null>(null);
  const [user, setUser] = useState("");
  const [n, setN] = useState(0);
  const act = useAction(() => setN((x) => x + 1));
  const detail = useGet<unknown>(
    res ? `${LBR.getRoot}?q=${encodeURIComponent(str(res.title))}` : null,
    [res?.id, n],
  );
  const found = rowsOf(detail.data, "resources", "items").find((r) => str(r.id) === str(res?.id));
  const grants = rowsOf(found?.grants ?? found?.accessGrants);
  const who = (id: string) => dir.people.find((p) => p.id === id)?.label ?? "A person";
  const problem = !res ? "Choose the resource." : !user ? "Choose who should get access." : "";
  return (
    <div className="space-y-3">
      <Banner>
        Only restricted resources need a grant. People with a grant can open the links and excerpt
        that are otherwise hidden.
      </Banner>
      <Status act={act} />
      {res ? (
        <div className="flex items-center gap-2 text-sm">
          <strong>{str(res.title)}</strong>
          <Go
            quiet
            onClick={() => {
              setRes(null);
              setUser("");
            }}
          >
            Change
          </Go>
        </div>
      ) : (
        <ResourceFinder onPick={setRes} actionLabel="Choose" />
      )}
      {res && (
        <>
          <PersonPicker
            labelText="Give access to"
            value={user}
            onChange={setUser}
            people={dir.people}
            ok={dir.ok}
          />
          {problem && <p className="text-xs text-ink/60">Granting is off because: {problem}</p>}
          <Go
            busy={act.busy}
            disabled={!!problem}
            onClick={async () => {
              if (
                await act.run(
                  LBR.postGrantAccess(str(res.id)),
                  "POST",
                  { userId: user },
                  "Access granted.",
                )
              )
                setUser("");
            }}
          >
            Grant access
          </Go>
          <Section title="Who has access now">
            {grants.length === 0 ? (
              <p className="text-sm text-ink/60">
                The catalogue does not list any grants for this resource.
              </p>
            ) : (
              <ul className="space-y-1 text-sm">
                {grants.map((g) => {
                  const uid = str(g.userId);
                  return (
                    <li
                      key={uid}
                      className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-2"
                    >
                      <span>
                        {who(uid)}{" "}
                        <span className="text-xs text-ink/60">
                          since {dayOnly(str(g.createdAt ?? g.grantedAt))}
                        </span>
                      </span>
                      <TwoStep
                        label="Take access away"
                        sure="Yes, remove"
                        danger
                        onYes={() =>
                          void act.run(
                            LBR.deleteGrantAccess(str(res.id), uid),
                            "DELETE",
                            undefined,
                            "Access removed.",
                          )
                        }
                      />
                    </li>
                  );
                })}
              </ul>
            )}
          </Section>
          <Section title="Take access away from someone not listed above">
            <RevokeAnyone
              onRevoke={(uid) =>
                act.run(
                  LBR.deleteGrantAccess(str(res.id), uid),
                  "DELETE",
                  undefined,
                  "Access removed.",
                )
              }
            />
          </Section>
        </>
      )}
    </div>
  );
}
function RevokeAnyone({ onRevoke }: { onRevoke: (uid: string) => Promise<boolean> }) {
  const dir = useDirectory();
  const [u, setU] = useState("");
  return (
    <div className="space-y-2">
      <PersonPicker labelText="Person" value={u} onChange={setU} people={dir.people} ok={dir.ok} />
      {!u && <p className="text-xs text-ink/60">Choose a person first.</p>}
      <TwoStep
        label="Take access away"
        sure="Yes, remove"
        danger
        disabled={!u}
        onYes={async () => {
          if (await onRevoke(u)) setU("");
        }}
      />
    </div>
  );
}

/** Personal reading lists and saved items — for any signed-in person. */
export function MyReadingListsPanel() {
  const [n, setN] = useState(0);
  const lists = useGet<unknown>(SS.getReadingLists, [n]);
  const marks = useGet<unknown>(SS.getBookmarks, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const [title, setTitle] = useState("");
  const [adding, setAdding] = useState("");
  const [rename, setRename] = useState<{ id: string; title: string } | null>(null);
  const ls = rowsOf(lists.data);
  const bm = rowsOf(marks.data);
  const tBad =
    title.trim().length < 2
      ? "A list needs a title of at least 2 characters."
      : title.trim().length > 120
        ? "Keep the title under 120 characters."
        : "";
  const rBad =
    rename && rename.title.trim().length < 2
      ? "A list needs a title of at least 2 characters."
      : "";
  return (
    <div className="space-y-4">
      <Status act={act} />
      <Loaded q={lists}>
        {() =>
          ls.length === 0 ? (
            <Empty>You have no reading list yet. Start one below.</Empty>
          ) : (
            <ul className="space-y-3">
              {ls.map((l) => (
                <li key={str(l.id)} className="rounded border border-line bg-white p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">
                      {str(l.title)}{" "}
                      <span className="text-xs font-normal text-ink/60">
                        ({rowsOf(l.items).length})
                      </span>
                    </span>
                    <span className="flex gap-2">
                      <Go quiet onClick={() => setRename({ id: str(l.id), title: str(l.title) })}>
                        Rename
                      </Go>
                      <Go quiet onClick={() => setAdding(adding === str(l.id) ? "" : str(l.id))}>
                        {adding === str(l.id) ? "Done adding" : "Add a resource"}
                      </Go>
                      <TwoStep
                        label="Delete list"
                        sure="Yes, delete it"
                        danger
                        onYes={() =>
                          void act.run(
                            LBR.deleteReadingLists(str(l.id)),
                            "DELETE",
                            undefined,
                            "List deleted.",
                          )
                        }
                      />
                    </span>
                  </div>
                  {rename?.id === str(l.id) && (
                    <div className="mt-2 space-y-2">
                      <Field
                        label="New title"
                        value={rename.title}
                        onChange={(v) => setRename({ id: rename.id, title: v })}
                        max={120}
                      />
                      {rBad && <p className="text-xs text-ink/60">Saving is off because: {rBad}</p>}
                      <div className="flex gap-2">
                        <Go
                          busy={act.busy}
                          disabled={!!rBad}
                          onClick={async () => {
                            if (
                              await act.run(
                                LBR.patchReadingLists(rename.id),
                                "PATCH",
                                { title: rename.title.trim() },
                                "List renamed.",
                              )
                            )
                              setRename(null);
                          }}
                        >
                          Save
                        </Go>
                        <Go quiet onClick={() => setRename(null)}>
                          Cancel
                        </Go>
                      </div>
                    </div>
                  )}
                  <ul className="mt-2 space-y-1">
                    {rowsOf(l.items).map((i) => (
                      <li
                        key={str(i.id)}
                        className="flex items-center justify-between gap-2 rounded bg-cream p-2"
                      >
                        <span>
                          {str(i.title)}{" "}
                          <span className="text-xs text-ink/60">{str(i.author)}</span>
                        </span>
                        <TwoStep
                          label="Remove"
                          sure="Yes"
                          danger
                          onYes={() =>
                            void act.run(
                              SS.deleteReadingListsItems(str(l.id), str(i.id)),
                              "DELETE",
                              undefined,
                              "Removed.",
                            )
                          }
                        />
                      </li>
                    ))}
                  </ul>
                  {adding === str(l.id) && (
                    <div className="mt-2">
                      <ResourceFinder
                        actionLabel="Add to this list"
                        onPick={(r) =>
                          void act.run(
                            SS.postReadingListsItems(str(l.id)),
                            "POST",
                            { resourceId: str(r.id) },
                            "Added.",
                          )
                        }
                      />
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
      <FormCard
        title="Start a reading list"
        submit="Create list"
        busy={act.busy}
        disabled={!!tBad}
        onSubmit={async () => {
          if (await act.run(SS.postReadingLists, "POST", { title: title.trim() }, "List created."))
            setTitle("");
        }}
      >
        {tBad && title && <p className="text-xs text-ink/60">Creating is off because: {tBad}</p>}
        <Field label="Title" value={title} onChange={setTitle} max={120} />
      </FormCard>
      <Section title="Saved resources">
        <Loaded q={marks}>
          {() =>
            bm.length === 0 ? (
              <Empty>You have not saved a resource.</Empty>
            ) : (
              <ul className="space-y-1 text-sm">
                {bm.map((b) => (
                  <li
                    key={str(rec(b.resource).id)}
                    className="flex items-center justify-between gap-2 rounded border border-line bg-white p-2"
                  >
                    <span>
                      {str(rec(b.resource).title)}{" "}
                      {str(b.note) && <em className="text-xs text-ink/60">— {str(b.note)}</em>}
                    </span>
                    <TwoStep
                      label="Un-save"
                      sure="Yes"
                      danger
                      onYes={() =>
                        void act.run(
                          LBR.deleteBookmarks(str(rec(b.resource).id)),
                          "DELETE",
                          undefined,
                          "Removed from saved.",
                        )
                      }
                    />
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Section>
      <Section title="Save a resource for later">
        <ResourceFinder
          actionLabel="Save"
          onPick={(r) => void act.run(LBR.postBookmarks(str(r.id)), "POST", {}, "Saved.")}
        />
      </Section>
    </div>
  );
}
