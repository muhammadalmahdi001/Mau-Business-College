// B2 BRD-002 / BRD-020 — build, publish and withdraw board packs, and see who opened what.
// Routes called: GET /registry-b2-governance/packs, POST /packs, POST /packs/:id/items, POST /pack-items/:id/remove,
//   POST /packs/:id/publish, POST /packs/:id/withdraw, GET /packs/:id/open, GET /packs/:id/access, GET /meeting-options
import { useState } from "react";
import { Loaded, Notice, Tabs, useAction, useGet, day, when } from "../ui51";
import { Card, Field, Check } from "../ui56";
import { Banner, Empty, PageHeader, ToneBadge } from "../ui57";

const BASE = "/registry-b2-governance";
const KINDS: [string, string][] = [
  ["agenda", "Agenda"],
  ["paper", "Board paper"],
  ["report", "Report"],
  ["minutes", "Minutes of last meeting"],
  ["policy", "Policy for approval"],
];
type Pack = {
  id: string;
  title: string;
  version: number;
  status: string;
  publishedAt: string | null;
  meeting: string | null;
  meetingAt: string | null;
  items: number;
  hasAgenda: boolean;
  opens: number;
};
type Meeting = { id: string; title: string; committee: string; scheduledAt: string };
type Open = {
  id: string;
  title: string;
  status: string;
  version: number;
  items: { id: string; position: number; kind: string; title: string; confidential: boolean }[];
};
type Access = {
  notOpened: string[];
  rows: { id: string; who: string; role: string; action: string; document: string; at: string }[];
};

export default function BoardPacksScreen() {
  const [tab, setTab] = useState("packs");
  const [watch, setWatch] = useState<string | null>(null);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Board packs"
        intro="Assemble the papers for a meeting, publish them once, and see who has read them. A published pack is locked: to change it, withdraw it and publish a new version."
      />
      <Tabs
        tabs={[
          { id: "packs", label: "Packs" },
          { id: "new", label: "New pack" },
          { id: "access", label: "Who opened what" },
        ]}
        value={tab}
        onChange={setTab}
        label="Board packs"
      />
      {tab === "packs" && (
        <Packs
          onWatch={(id) => {
            setWatch(id);
            setTab("access");
          }}
        />
      )}
      {tab === "new" && <NewPack onDone={() => setTab("packs")} />}
      {tab === "access" && <AccessLog packId={watch} />}
    </div>
  );
}

function NewPack({ onDone }: { onDone: () => void }) {
  const meetings = useGet<Meeting[]>(`${BASE}/meeting-options`);
  const [title, setTitle] = useState("");
  const [meetingId, setMeetingId] = useState("");
  const act = useAction(onDone);
  return (
    <Card title="Start a pack">
      <div className="space-y-2">
        <Field label="Pack title" value={title} onChange={setTitle} max={160} required />
        <label className="block text-sm font-medium">
          Meeting it is for
          <select
            className="input mt-1 block"
            value={meetingId}
            onChange={(e) => setMeetingId(e.target.value)}
          >
            <option value="">Not tied to a meeting</option>
            {meetings.data?.map((m) => (
              <option key={m.id} value={m.id}>
                {m.title} · {m.committee} · {day(m.scheduledAt)}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          disabled={act.busy || !title.trim()}
          className="min-h-[44px] bg-navy px-4 text-white disabled:opacity-50"
          onClick={() =>
            void act.run(
              `${BASE}/packs`,
              "POST",
              { title, meetingId: meetingId || null },
              "Pack started. Add its documents next.",
            )
          }
        >
          Create pack
        </button>
        <Notice msg={act.msg} err={act.err} />
      </div>
    </Card>
  );
}

function Packs({ onWatch }: { onWatch: (id: string) => void }) {
  const q = useGet<Pack[]>(`${BASE}/packs`);
  const [openId, setOpenId] = useState<string | null>(null);
  const act = useAction(q.reload);
  const [reason, setReason] = useState<Record<string, string>>({});
  return (
    <>
      <Notice msg={act.msg} err={act.err} />
      <Loaded q={q}>
        {(rows) =>
          rows.length === 0 ? (
            <Empty>No packs yet. Use “New pack” to start one.</Empty>
          ) : (
            <ul className="space-y-3">
              {rows.map((p) => (
                <li key={p.id} className="border border-line bg-white p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-medium">
                      {p.title} <span className="text-xs text-ink/60">v{p.version}</span>{" "}
                      <ToneBadge
                        text={p.status}
                        tone={
                          p.status === "published"
                            ? "ok"
                            : p.status === "withdrawn"
                              ? "danger"
                              : "warn"
                        }
                      />
                    </p>
                    <p className="text-xs text-ink/70">
                      {p.meeting ? `${p.meeting} · ${day(p.meetingAt)}` : "No meeting"} · {p.items}{" "}
                      document{p.items === 1 ? "" : "s"}
                      {p.status === "published"
                        ? ` · opened ${p.opens} time${p.opens === 1 ? "" : "s"}`
                        : ""}
                    </p>
                  </div>
                  {p.status === "draft" && !p.hasAgenda && (
                    <p className="mt-1 text-xs text-amber-800">
                      This pack has no agenda yet, so it cannot be published.
                    </p>
                  )}
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button
                      type="button"
                      className="min-h-[44px] border border-line px-3"
                      onClick={() => setOpenId(openId === p.id ? null : p.id)}
                    >
                      {openId === p.id ? "Hide documents" : "Documents"}
                    </button>
                    {p.status === "draft" && (
                      <button
                        type="button"
                        disabled={act.busy}
                        className="min-h-[44px] bg-navy px-3 text-white disabled:opacity-50"
                        onClick={() =>
                          void act.run(
                            `${BASE}/packs/${p.id}/publish`,
                            "POST",
                            undefined,
                            "Published. Board members have been told.",
                          )
                        }
                      >
                        Publish to the board
                      </button>
                    )}
                    {p.status === "published" && (
                      <button
                        type="button"
                        className="min-h-[44px] border border-line px-3"
                        onClick={() => onWatch(p.id)}
                      >
                        Who has opened it
                      </button>
                    )}
                  </div>
                  {p.status === "published" && (
                    <div className="mt-2 flex flex-wrap items-end gap-2">
                      <label className="text-xs font-medium">
                        Reason for withdrawing
                        <input
                          className="input mt-1 block w-72"
                          maxLength={400}
                          value={reason[p.id] ?? ""}
                          onChange={(e) => setReason({ ...reason, [p.id]: e.target.value })}
                        />
                      </label>
                      <button
                        type="button"
                        disabled={act.busy || !(reason[p.id] ?? "").trim()}
                        className="min-h-[44px] border border-red-300 px-3 text-red-800 disabled:opacity-50"
                        onClick={() =>
                          void act.run(
                            `${BASE}/packs/${p.id}/withdraw`,
                            "POST",
                            { reason: reason[p.id] },
                            "Withdrawn. Members who open it will see it is no longer current.",
                          )
                        }
                      >
                        Withdraw
                      </button>
                    </div>
                  )}
                  {openId === p.id && (
                    <PackItems packId={p.id} editable={p.status === "draft"} onChanged={q.reload} />
                  )}
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </>
  );
}

function PackItems({
  packId,
  editable,
  onChanged,
}: {
  packId: string;
  editable: boolean;
  onChanged: () => void;
}) {
  const q = useGet<Open>(`${BASE}/packs/${packId}/open`);
  const [kind, setKind] = useState("agenda");
  const [title, setTitle] = useState("");
  const [url, setUrl] = useState("");
  const [conf, setConf] = useState(false);
  const act = useAction(() => {
    setTitle("");
    setUrl("");
    setConf(false);
    q.reload();
    onChanged();
  });
  return (
    <div className="mt-3 space-y-2 border-t border-line pt-3">
      <Loaded q={q}>
        {(d) =>
          d.items.length === 0 ? (
            <Empty>No documents in this pack yet.</Empty>
          ) : (
            <ol className="space-y-1">
              {d.items.map((i) => (
                <li key={i.id} className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    {i.position}. {i.title}{" "}
                    <ToneBadge
                      text={KINDS.find((k) => k[0] === i.kind)?.[1] ?? i.kind}
                      tone="neutral"
                    />
                    {i.confidential && <ToneBadge text="confidential" tone="warn" />}
                  </span>
                  {editable && (
                    <button
                      type="button"
                      className="min-h-[44px] px-2 text-red-800 underline"
                      disabled={act.busy}
                      onClick={() =>
                        void act.run(
                          `${BASE}/pack-items/${i.id}/remove`,
                          "POST",
                          undefined,
                          "Removed.",
                        )
                      }
                    >
                      Remove
                    </button>
                  )}
                </li>
              ))}
            </ol>
          )
        }
      </Loaded>
      {editable && (
        <div className="space-y-2 bg-cream/50 p-3">
          <label className="block text-sm font-medium">
            Kind of document
            <select
              className="input mt-1 block"
              value={kind}
              onChange={(e) => setKind(e.target.value)}
            >
              {KINDS.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <Field label="Document title" value={title} onChange={setTitle} max={160} />
          <Field
            label="Where the file is (link from the document store)"
            value={url}
            onChange={setUrl}
            max={500}
            hint="Upload the file to the document store first, then paste its link here."
          />
          <Check
            label="Confidential — members must open it in the library, not forward it"
            checked={conf}
            onChange={setConf}
          />
          <button
            type="button"
            disabled={act.busy || !title.trim() || !url.trim()}
            className="min-h-[44px] bg-navy px-4 text-white disabled:opacity-50"
            onClick={() =>
              void act.run(
                `${BASE}/packs/${packId}/items`,
                "POST",
                { kind, title, fileUrl: url, confidential: conf },
                "Added to the pack.",
              )
            }
          >
            Add to pack
          </button>
          <Notice msg={act.msg} err={act.err} />
        </div>
      )}
    </div>
  );
}

function AccessLog({ packId }: { packId: string | null }) {
  const packs = useGet<Pack[]>(`${BASE}/packs`);
  const [sel, setSel] = useState(packId ?? "");
  return (
    <div className="space-y-3">
      <label className="block text-sm font-medium">
        Pack
        <select className="input mt-1 block" value={sel} onChange={(e) => setSel(e.target.value)}>
          <option value="">Choose a published pack</option>
          {packs.data
            ?.filter((p) => p.status !== "draft")
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.title} (v{p.version})
              </option>
            ))}
        </select>
      </label>
      {sel ? (
        <AccessTable packId={sel} />
      ) : (
        <Empty>Choose a pack to see who opened or downloaded it.</Empty>
      )}
    </div>
  );
}

function AccessTable({ packId }: { packId: string }) {
  const q = useGet<Access>(`${BASE}/packs/${packId}/access`);
  return (
    <Loaded q={q}>
      {(d) => (
        <div className="space-y-3">
          {d.notOpened.length > 0 ? (
            <Banner
              tone="warn"
              title={`${d.notOpened.length} board member${d.notOpened.length === 1 ? " has" : "s have"} not opened this pack`}
            >
              {d.notOpened.join(", ")}
            </Banner>
          ) : (
            <Banner tone="ok" title="Every board member has opened this pack" />
          )}
          {d.rows.length === 0 ? (
            <Empty>Nothing has been opened or downloaded yet.</Empty>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-line">
                    <th className="p-2">Who</th>
                    <th className="p-2">What they did</th>
                    <th className="p-2">Document</th>
                    <th className="p-2">When</th>
                  </tr>
                </thead>
                <tbody>
                  {d.rows.map((r) => (
                    <tr key={r.id} className="border-b border-line/60">
                      <td className="p-2">
                        {r.who}
                        <span className="block text-xs text-ink/60">{r.role}</span>
                      </td>
                      <td className="p-2">{r.action === "download" ? "Downloaded" : "Opened"}</td>
                      <td className="p-2">{r.document}</td>
                      <td className="p-2">{when(r.at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </Loaded>
  );
}
