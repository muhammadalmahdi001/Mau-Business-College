// B2 BRD-003 — board members read published packs; every open and download is recorded.
// Routes called: GET /registry-b2-governance/library, GET /packs/:id/open, POST /pack-items/:id/download
import { useState } from "react";
import { Loaded, Notice, useAction, useGet, day } from "../ui51";
import { Banner, Empty, PageHeader, ToneBadge } from "../ui57";

const BASE = "/registry-b2-governance";
type Lib = {
  id: string;
  title: string;
  version: number;
  publishedAt: string | null;
  meeting: string | null;
  meetingAt: string | null;
}[];
type Open = {
  id: string;
  title: string;
  status: string;
  version: number;
  yourConflicts: string[];
  items: { id: string; position: number; kind: string; title: string; confidential: boolean }[];
};

export default function BoardLibraryScreen() {
  const q = useGet<Lib>(`${BASE}/library`);
  const [sel, setSel] = useState<string | null>(null);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Board library"
        intro="Papers for your meetings. Opening a pack or downloading a document is recorded so the Secretary can see the board has been briefed."
      />
      {sel ? (
        <Reader id={sel} onBack={() => setSel(null)} />
      ) : (
        <Loaded q={q}>
          {(rows) =>
            rows.length === 0 ? (
              <Empty>Nothing has been published for you yet.</Empty>
            ) : (
              <ul className="space-y-2">
                {rows.map((p) => (
                  <li
                    key={p.id}
                    className="flex flex-wrap items-center justify-between gap-2 border border-line bg-white p-3 text-sm"
                  >
                    <div>
                      <p className="font-medium">
                        {p.title} <span className="text-xs text-ink/60">v{p.version}</span>
                      </p>
                      <p className="text-xs text-ink/70">
                        {p.meeting ? `${p.meeting} · ${day(p.meetingAt)}` : "General"} · published{" "}
                        {day(p.publishedAt)}
                      </p>
                    </div>
                    <button
                      type="button"
                      className="min-h-[44px] bg-navy px-4 text-white"
                      onClick={() => setSel(p.id)}
                    >
                      Read
                    </button>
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

function Reader({ id, onBack }: { id: string; onBack: () => void }) {
  const q = useGet<Open>(`${BASE}/packs/${id}/open`);
  const act = useAction();
  async function get(itemId: string) {
    const ok = await act.run(
      `${BASE}/pack-items/${itemId}/download`,
      "POST",
      undefined,
      "Download recorded.",
    );
    if (ok) return;
  }
  return (
    <div className="space-y-3">
      <button type="button" className="min-h-[44px] underline" onClick={onBack}>
        ← Back to the library
      </button>
      <Loaded q={q}>
        {(d) => (
          <>
            <h2 className="text-lg font-semibold">
              {d.title} <span className="text-xs text-ink/60">v{d.version}</span>
            </h2>
            {d.status !== "published" && (
              <Banner tone="danger" title="This pack has been withdrawn">
                Do not rely on it. A replacement version will be published if one is needed.
              </Banner>
            )}
            {d.yourConflicts.length > 0 && (
              <Banner tone="warn" title="You have declared a conflict on this meeting">
                {d.yourConflicts.join("; ")}. You should leave the room for those items.
              </Banner>
            )}
            <ol className="space-y-2">
              {d.items.map((i) => (
                <li
                  key={i.id}
                  className="flex flex-wrap items-center justify-between gap-2 border border-line bg-white p-3 text-sm"
                >
                  <span>
                    {i.position}. {i.title}{" "}
                    {i.confidential && <ToneBadge text="confidential" tone="warn" />}
                  </span>
                  <button
                    type="button"
                    disabled={act.busy}
                    className="min-h-[44px] border border-line px-3"
                    onClick={() => void get(i.id)}
                  >
                    Download
                  </button>
                </li>
              ))}
            </ol>
            <Notice msg={act.msg} err={act.err} />
          </>
        )}
      </Loaded>
    </div>
  );
}
