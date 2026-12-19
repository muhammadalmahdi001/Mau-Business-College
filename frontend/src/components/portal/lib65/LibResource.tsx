// A65 LIB — One library resource at a time: find it by name, then manage its identifiers and edition, licence, accessible alternatives, earlier versions, the outcomes it supports,
// whether you may download it, how to open it, and sending it for approval.
// Real routes (under /registry-lib): POST /resources/:id/edition, GET|POST /resources/:id/identifiers, GET /identifier-lookup, GET|POST /resources/:id/licence,
// GET|POST /resources/:id/alternatives, POST /alternatives/:id/remove, GET /resources/:id/versions, POST /resources/:id/versions/restore, GET /resources/:id/outcomes,
// GET /resources/:id/download-check, GET /resources/:id/launch, POST /resources/:id/submit.   Also reads GET /library?q= to find resources.
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, StatusPill, TwoStep, stamp, dayOnly } from "../ui56";
import {
  Banner,
  Empty,
  Segmented,
  asArr,
  bool,
  clip,
  num,
  rec,
  str,
  useDebounced,
  type Rec,
} from "../ui57";
import { Go, Panel, Tally } from "../ui59";
import { FormCard, Select } from "../ui60";
import { Choose1 } from "../ui61";
import { Section } from "../ui62";
import { L } from "./libRoutes";

const rowsOf = (d: unknown, ...k: string[]): Rec[] =>
  Array.isArray(d) ? (d as Rec[]) : asArr<Rec>(d, ...k);
export type Found = { id: string; title: string; type: string };

export function ResourceFinder({
  value,
  onChange,
}: {
  value: Found | null;
  onChange: (r: Found | null) => void;
}) {
  const [q, setQ] = useState("");
  const dq = useDebounced(q, 350);
  const res = useGet<unknown>(
    dq.trim().length >= 2 ? `/library?q=${encodeURIComponent(dq.trim())}` : null,
    [dq],
  );
  const rows = rowsOf(res.data, "items", "results", "resources").slice(0, 12);
  return (
    <div className="space-y-2">
      {value ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-sand/50 p-3 text-sm">
          <span>
            <b>{value.title}</b> <span className="text-xs text-ink/60">{value.type}</span>
          </span>
          <Go quiet onClick={() => onChange(null)}>
            Choose another
          </Go>
        </div>
      ) : (
        <>
          <Field
            label="Find a resource by title or author"
            value={q}
            onChange={setQ}
            placeholder="At least 2 letters"
          />
          {res.err && (
            <p role="alert" className="text-sm text-red-700">
              {res.err}
            </p>
          )}
          {dq.trim().length >= 2 && !res.busy && rows.length === 0 && !res.err && (
            <Empty>No resources match “{dq}”.</Empty>
          )}
          <ul className="space-y-1">
            {rows.map((r) => (
              <li key={str(r.id)}>
                <button
                  type="button"
                  className="min-h-[44px] w-full rounded border border-line bg-white px-3 py-2 text-left text-sm hover:bg-sand"
                  onClick={() =>
                    onChange({
                      id: str(r.id),
                      title: str(r.title),
                      type: str(r.type) || str(r.resourceType),
                    })
                  }
                >
                  <span className="font-medium">{clip(str(r.title), 100)}</span>{" "}
                  <span className="text-xs text-ink/60">
                    {str(r.author)} {str(r.type)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function IdentifiersTab({ id }: { id: string }) {
  const ids = useGet<Rec>(L.getResourcesIdentifiers(id), [id]);
  const act = useAction(ids.reload);
  const [isbn, setIsbn] = useState<string | null>(null);
  const [doi, setDoi] = useState<string | null>(null);
  const [handle, setHandle] = useState<string | null>(null);
  const [edition, setEdition] = useState("");
  const [published, setPublished] = useState("");
  const [kind, setKind] = useState("isbn");
  const [value, setValue] = useState("");
  const [asked, setAsked] = useState("");
  const found = useGet<unknown>(
    asked ? `${L.getIdentifierLookup}?kind=${kind}&value=${encodeURIComponent(asked)}` : null,
    [asked, kind],
  );
  const links = asArr<Rec>(ids.data?.links);
  return (
    <div className="space-y-4">
      <Loaded q={ids}>
        {(d) => (
          <FormCard
            title="Identifiers"
            submit="Save identifiers"
            busy={act.busy}
            msg={act.msg}
            err={act.err}
            onSubmit={() =>
              act.run(
                L.postResourcesIdentifiers(id),
                "POST",
                {
                  isbn: (isbn ?? str(d.isbn)).trim() || null,
                  doi: (doi ?? str(d.doi)).trim() || null,
                  handle: (handle ?? str(d.handle)).trim() || null,
                },
                "Identifiers saved.",
              )
            }
          >
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="ISBN" value={isbn ?? str(d.isbn)} onChange={setIsbn} />
              <Field
                label="DOI"
                value={doi ?? str(d.doi)}
                onChange={setDoi}
                placeholder="10.1000/xyz123"
              />
              <Field label="Handle" value={handle ?? str(d.handle)} onChange={setHandle} />
            </div>
            {links.length > 0 && (
              <ul className="flex flex-wrap gap-3 text-sm">
                {links.map((l, i) => (
                  <li key={i}>
                    <a className="underline" href={str(l.url)} target="_blank" rel="noreferrer">
                      {str(l.label) || str(l.kind)}
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </FormCard>
        )}
      </Loaded>
      <FormCard
        title="Edition and publication date"
        submit="Save"
        busy={act.busy}
        disabled={!edition.trim() && !published}
        onSubmit={() =>
          act.run(
            L.postResourcesEdition(id),
            "POST",
            { edition: edition.trim() || null, publicationDate: published || null },
            "Edition saved.",
          )
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            label="Edition"
            value={edition}
            onChange={setEdition}
            placeholder="3rd edition"
            max={60}
          />
          <Field label="Publication date" type="date" value={published} onChange={setPublished} />
        </div>
      </FormCard>
      <Panel
        title="Is another resource using this number?"
        note="Look a number up before cataloguing a duplicate."
      >
        <div className="grid items-end gap-3 sm:grid-cols-[10rem_1fr_auto]">
          <Select
            label="Kind"
            value={kind}
            onChange={setKind}
            options={[
              { id: "isbn", label: "ISBN" },
              { id: "doi", label: "DOI" },
              { id: "handle", label: "Handle" },
            ]}
          />
          <Field label="Number" value={value} onChange={setValue} />
          <Go disabled={value.trim().length < 3} onClick={() => setAsked(value.trim())}>
            Look it up
          </Go>
        </div>
        {asked &&
          (found.err ? (
            <Banner tone="danger">{found.err}</Banner>
          ) : (
            found.data !== null &&
            (() => {
              const rows = Array.isArray(found.data)
                ? (found.data as Rec[])
                : found.data && typeof found.data === "object" && (found.data as Rec).id
                  ? [found.data as Rec]
                  : asArr<Rec>(found.data, "items", "resources");
              return rows.length === 0 ? (
                <Banner tone="ok">Nothing uses {asked}.</Banner>
              ) : (
                <Banner tone="warn" title="Already catalogued">
                  {rows.map((r) => str(r.title)).join(", ")}
                </Banner>
              );
            })()
          ))}
      </Panel>
    </div>
  );
}

function LicenceTab({ id }: { id: string }) {
  const lic = useGet<Rec>(L.getResourcesLicence(id), [id]);
  const act = useAction(lic.reload);
  const [holder, setHolder] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [expires, setExpires] = useState<string | null>(null);
  const dl = useGet<Rec>(L.getResourcesDownloadCheck(id), [id]);
  return (
    <div className="space-y-4">
      <Loaded q={lic}>
        {(d) => (
          <FormCard
            title="Licence"
            submit="Save licence"
            busy={act.busy}
            msg={act.msg}
            err={act.err}
            onSubmit={() =>
              act.run(
                L.postResourcesLicence(id),
                "POST",
                {
                  holder: (holder ?? str(d.holder)).trim() || null,
                  notice: (notice ?? str(d.notice)).trim() || null,
                  expiresAt:
                    (expires ?? str(d.expiresAt).slice(0, 10))
                      ? new Date(
                          `${expires ?? str(d.expiresAt).slice(0, 10)}T00:00:00`,
                        ).toISOString()
                      : null,
                },
                "Licence saved.",
              )
            }
          >
            <Tally
              items={[
                {
                  k: "State",
                  v: <StatusPill status={str(d.state) || "none"} />,
                  tone:
                    str(d.state) === "expired"
                      ? "danger"
                      : str(d.state) === "expiring"
                        ? "warn"
                        : "ok",
                },
                { k: "Ends", v: str(d.expiresAt) ? dayOnly(str(d.expiresAt)) : "No end date" },
              ]}
            />
            <Field label="Licence holder" value={holder ?? str(d.holder)} onChange={setHolder} />
            <Field
              label="Notice shown to readers"
              value={notice ?? str(d.notice)}
              onChange={setNotice}
              area
              rows={3}
              max={1000}
            />
            <Field
              label="Licence ends on"
              type="date"
              value={expires ?? str(d.expiresAt).slice(0, 10)}
              onChange={setExpires}
            />
          </FormCard>
        )}
      </Loaded>
      <Panel title="Can I download it?">
        <Loaded q={dl}>
          {(d) => (
            <Banner tone={bool(d.allowed) || bool(d.ok) ? "ok" : "warn"}>
              {bool(d.allowed) || bool(d.ok)
                ? "Yes, you may download this resource."
                : str(d.message) ||
                  `Not for your role. Policy: ${str(d.policy).replace(/_/g, " ")}.`}
            </Banner>
          )}
        </Loaded>
      </Panel>
    </div>
  );
}

const ALT_KIND = [
  { id: "transcript", label: "Transcript" },
  { id: "captions", label: "Captions" },
  { id: "audio", label: "Audio version" },
  { id: "large_print", label: "Large print" },
  { id: "braille", label: "Braille" },
  { id: "plain_text", label: "Plain text" },
  { id: "sign_language", label: "Sign language video" },
];
function AlternativesTab({ id }: { id: string }) {
  const list = useGet<unknown>(L.getResourcesAlternatives(id), [id]);
  const act = useAction(list.reload);
  const [kind, setKind] = useState("transcript");
  const [url, setUrl] = useState("");
  const [lang, setLang] = useState("");
  const [note, setNote] = useState("");
  const rows = rowsOf(list.data, "items", "alternatives");
  const bad = !/^https?:\/\/\S+$/.test(url.trim())
    ? "Paste a web link starting with http:// or https://."
    : "";
  return (
    <div className="space-y-4">
      <Section title="Alternatives on offer">
        <Loaded q={list}>
          {() =>
            rows.length === 0 ? (
              <Banner tone="warn">
                No accessible alternative yet. Learners who use a screen reader, captions or large
                print cannot use this resource as it stands.
              </Banner>
            ) : (
              <ul className="space-y-2">
                {rows.map((a) => (
                  <li
                    key={str(a.id)}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-3 text-sm"
                  >
                    <span>
                      <b>{ALT_KIND.find((k) => k.id === str(a.kind))?.label ?? str(a.kind)}</b>
                      {str(a.language) && ` · ${str(a.language)}`}
                      {str(a.url) && (
                        <>
                          {" "}
                          ·{" "}
                          <a
                            className="underline"
                            href={str(a.url)}
                            target="_blank"
                            rel="noreferrer"
                          >
                            open
                          </a>
                        </>
                      )}
                      {str(a.note) && (
                        <span className="block text-xs text-ink/65">{str(a.note)}</span>
                      )}
                    </span>
                    <TwoStep
                      label="Remove"
                      sure="Yes, remove"
                      danger
                      onYes={() =>
                        void act.run(
                          L.postAlternativesRemove(str(a.id)),
                          "POST",
                          {},
                          "Alternative removed.",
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
      <FormCard
        title="Add an alternative"
        submit="Add it"
        busy={act.busy}
        msg={act.msg}
        err={act.err}
        disabled={!!bad}
        onSubmit={async () => {
          if (
            await act.run(
              L.postResourcesAlternatives(id),
              "POST",
              { kind, url: url.trim(), language: lang.trim() || null, note: note.trim() || null },
              "Alternative added.",
            )
          ) {
            setUrl("");
            setNote("");
          }
        }}
      >
        {bad && <p className="text-xs text-ink/60">Adding is off because: {bad}</p>}
        <Select label="Kind" value={kind} onChange={setKind} options={ALT_KIND} />
        <Field label="Link to it" value={url} onChange={setUrl} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Language (optional)" value={lang} onChange={setLang} />
          <Field label="Note (optional)" value={note} onChange={setNote} max={300} />
        </div>
      </FormCard>
    </div>
  );
}

function VersionsTab({ id }: { id: string }) {
  const v = useGet<unknown>(L.getResourcesVersions(id), [id]);
  const act = useAction(v.reload);
  const rows = rowsOf(v.data, "versions", "items");
  return (
    <Loaded q={v}>
      {() =>
        rows.length === 0 ? (
          <Empty>No earlier versions have been saved.</Empty>
        ) : (
          <div className="space-y-2">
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
            <ul className="space-y-2">
              {rows.map((r) => {
                const snap = rec(r.snapshot);
                return (
                  <li
                    key={num(r.versionNo)}
                    className="rounded border border-line bg-white p-3 text-sm"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium">Version {num(r.versionNo)}</span>
                      <span className="text-xs text-ink/60">{stamp(str(r.createdAt))}</span>
                    </div>
                    <p className="mt-1">
                      {str(snap.title)}{" "}
                      {str(snap.author) && (
                        <span className="text-ink/65">· {str(snap.author)}</span>
                      )}
                    </p>
                    {str(r.note) && <p className="text-xs text-ink/65">{str(r.note)}</p>}
                    <div className="mt-2">
                      <TwoStep
                        label="Go back to this version"
                        sure="Yes, restore it"
                        onYes={() =>
                          void act.run(
                            L.postResourcesVersionsRestore(id),
                            "POST",
                            { versionNo: num(r.versionNo) },
                            `Restored version ${num(r.versionNo)}.`,
                          )
                        }
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        )
      }
    </Loaded>
  );
}

function OutcomesTab({ id }: { id: string }) {
  const o = useGet<unknown>(L.getResourcesOutcomes(id), [id]);
  const rows = rowsOf(o.data, "items", "outcomes");
  return (
    <Loaded q={o}>
      {() =>
        rows.length === 0 ? (
          <Empty>
            This resource is not linked to any learning outcome. Use the outcome coverage tab to
            link it.
          </Empty>
        ) : (
          <ul className="space-y-2">
            {rows.map((r) => (
              <li key={str(r.id)} className="rounded border border-line bg-white p-3 text-sm">
                <b>{str(r.code)}</b> {str(r.description)}
              </li>
            ))}
          </ul>
        )
      }
    </Loaded>
  );
}

function OpenTab({ id }: { id: string }) {
  const [go, setGo] = useState(0);
  const launch = useGet<Rec>(go ? L.getResourcesLaunch(id) : null, [go]);
  const sub = useAction();
  return (
    <div className="space-y-4">
      <Panel
        title="Open a licensed database"
        note="Opens through the library’s proxy when one is set up, and counts as one use."
      >
        <Go busy={launch.busy} onClick={() => setGo((x) => x + 1)}>
          Get the link
        </Go>
        {launch.err && <Banner tone="warn">{launch.err}</Banner>}
        {launch.data && (
          <>
            <a
              className="block text-sm underline"
              href={str(launch.data.url)}
              target="_blank"
              rel="noreferrer"
            >
              Open now
            </a>
            {bool(launch.data.viaProxy) && (
              <p className="text-xs text-ink/60">Opens through the college proxy.</p>
            )}
            {str(launch.data.notice) && <Banner>{str(launch.data.notice)}</Banner>}
          </>
        )}
      </Panel>
      <Panel
        title="Send for approval"
        note="Only needed when the library requires approval before a resource is shown to learners."
      >
        {sub.msg && (
          <p role="status" className="text-sm text-green-800">
            {sub.msg}
          </p>
        )}
        {sub.err && (
          <p role="alert" className="text-sm text-red-700">
            {sub.err}
          </p>
        )}
        <Go
          busy={sub.busy}
          onClick={() => void sub.run(L.postResourcesSubmit(id), "POST", {}, "Sent for approval.")}
        >
          Send for approval
        </Go>
      </Panel>
    </div>
  );
}

const TABS = [
  { id: "ids", label: "Numbers and edition" },
  { id: "licence", label: "Licence and download" },
  { id: "alt", label: "Accessible alternatives" },
  { id: "versions", label: "Earlier versions" },
  { id: "outcomes", label: "Outcomes it supports" },
  { id: "open", label: "Open and approve" },
] as const;
export function ResourceWorkbench() {
  const [res, setRes] = useState<Found | null>(null);
  const [tab, setTab] = useState<(typeof TABS)[number]["id"]>("ids");
  return (
    <div className="space-y-4">
      <ResourceFinder value={res} onChange={setRes} />
      {!res ? (
        <Empty>Find a resource to work on it.</Empty>
      ) : (
        <>
          <Segmented
            name="lib-res-tab"
            value={tab}
            onChange={setTab}
            options={TABS.map((t) => ({ id: t.id, label: t.label }))}
          />
          <div className="space-y-4" key={`${res.id}-${tab}`}>
            {tab === "ids" && <IdentifiersTab id={res.id} />}
            {tab === "licence" && <LicenceTab id={res.id} />}
            {tab === "alt" && <AlternativesTab id={res.id} />}
            {tab === "versions" && <VersionsTab id={res.id} />}
            {tab === "outcomes" && <OutcomesTab id={res.id} />}
            {tab === "open" && <OpenTab id={res.id} />}
          </div>
        </>
      )}
    </div>
  );
}

export { Choose1 };
