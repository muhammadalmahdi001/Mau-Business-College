// B3 ADS-017 — one application's full history in time order: steps, messages, documents, offers, appeals, results, staff actions.
// Routes called: GET /registry-b3-applicant/staff/audit-trail/find, /staff/audit-trail/:id, /staff/audit-trail/:id/export
import { useState } from "react";
import { Loaded, Notice, useGet, when, words } from "../ui51";
import { Card, Check, Chip, Field, SearchBox } from "../ui56";
import { Banner, Empty, Hint, PageHeader, ToneBadge, useDebounced } from "../ui57";
import { ActionButton } from "../b3shared";
import { apiFetch } from "../../../lib/api";

const BASE = "/registry-b3-applicant";
const SOURCES = [
  { id: "event", label: "Journey steps" },
  { id: "message", label: "Messages" },
  { id: "document", label: "Documents" },
  { id: "offer", label: "Offers" },
  { id: "appeal", label: "Appeals" },
  { id: "eligibility", label: "Eligibility" },
  { id: "audit", label: "Staff actions" },
];
type Found = {
  id: string;
  refNumber: string;
  name: string;
  email: string;
  programme: string;
  status: string;
};
type Entry = {
  at: string;
  source: string;
  title: string;
  detail: string;
  by: string;
  visibleToApplicant: boolean;
};
type Trail = {
  header: { refNumber: string; name: string; programme: string; status: string };
  total: number;
  entries: Entry[];
};

export default function AuditTrailScreen() {
  const [text, setText] = useState("");
  const typed = useDebounced(text, 350);
  const [pick, setPick] = useState<Found | null>(null);
  const found = useGet<Found[]>(
    typed.trim().length >= 3
      ? `${BASE}/staff/audit-trail/find?q=${encodeURIComponent(typed.trim())}`
      : null,
    [typed],
  );
  return (
    <div className="space-y-4">
      <PageHeader
        title="Application audit trail"
        intro="Everything that happened to one application, oldest first. Use it to answer a complaint or an audit question. Opening a trail is itself recorded."
      />
      <Card title="Find the application">
        <SearchBox label="Name, reference or e-mail" value={text} onChange={setText} />
        {typed.trim().length < 3 ? (
          <Hint>Type at least 3 characters.</Hint>
        ) : (
          <Loaded q={found} empty={<Empty>No application matches.</Empty>}>
            {(rows) =>
              rows.length === 0 ? (
                <Empty>No application matches.</Empty>
              ) : (
                <ul className="mt-2 space-y-2">
                  {rows.map((a) => (
                    <li key={a.id}>
                      <button
                        type="button"
                        aria-pressed={pick?.id === a.id}
                        onClick={() => setPick(a)}
                        className={`min-h-[44px] w-full border p-3 text-left text-sm ${pick?.id === a.id ? "border-navy bg-navy/5" : "border-line bg-white"}`}
                      >
                        <span className="block font-medium">{a.name}</span>
                        <span className="block text-xs text-ink/65">
                          {a.refNumber} · {a.programme} · {a.email}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )
            }
          </Loaded>
        )}
      </Card>
      {pick && <TrailView key={pick.id} id={pick.id} />}
    </div>
  );
}

function TrailView({ id }: { id: string }) {
  const [sources, setSources] = useState<string[]>([]);
  const [staffOnly, setStaffOnly] = useState(false);
  const [q, setQ] = useState("");
  const typed = useDebounced(q, 300);
  const qs = new URLSearchParams({
    ...(sources.length ? { sources: sources.join(",") } : {}),
    ...(staffOnly ? { staffOnly: "1" } : {}),
    ...(typed.trim() ? { q: typed.trim() } : {}),
  }).toString();
  const t = useGet<Trail>(`${BASE}/staff/audit-trail/${id}${qs ? `?${qs}` : ""}`, [id, qs]);
  const [err, setErr] = useState("");
  const download = async () => {
    setErr("");
    try {
      const out = await apiFetch<{ filename: string; csv: string }>(
        `${BASE}/staff/audit-trail/${id}/export`,
      );
      const url = URL.createObjectURL(new Blob([out.csv], { type: "text/csv" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = out.filename;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setErr((e as Error).message || "Could not prepare the export.");
    }
  };
  const toggle = (s: string) =>
    setSources((a) => (a.includes(s) ? a.filter((x) => x !== s) : [...a, s]));
  return (
    <Loaded q={t}>
      {(d) => (
        <div className="space-y-3">
          <Banner tone="neutral" title={`${d.header.name} · ${d.header.refNumber}`}>
            {d.header.programme} · {words(d.header.status.toLowerCase())} · {d.total} entries
          </Banner>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Show only">
            {SOURCES.map((s) => (
              <Chip key={s.id} on={sources.includes(s.id)} onClick={() => toggle(s.id)}>
                {s.label}
              </Chip>
            ))}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Search within the trail" value={q} onChange={setQ} max={80} />
            <div className="self-end">
              <Check
                label="Hide what the applicant can also see"
                checked={staffOnly}
                onChange={setStaffOnly}
              />
            </div>
          </div>
          <ActionButton kind="plain" onClick={() => void download()}>
            Download full trail (CSV)
          </ActionButton>
          <Notice err={err} />
          {d.entries.length === 0 ? (
            <Empty>Nothing matches these filters.</Empty>
          ) : (
            <ol className="space-y-2">
              {d.entries.map((e, i) => (
                <li key={i} className="border-l-4 border-navy/40 bg-white p-3 text-sm">
                  <p>
                    <strong>{e.title}</strong>{" "}
                    <ToneBadge
                      text={SOURCES.find((s) => s.id === e.source)?.label ?? e.source}
                      tone="neutral"
                    />{" "}
                    {!e.visibleToApplicant && <ToneBadge text="Staff only" tone="warn" />}
                  </p>
                  {e.detail && <p className="text-ink/80">{e.detail}</p>}
                  <p className="text-xs text-ink/60">
                    {when(e.at)} · {e.by}
                  </p>
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
    </Loaded>
  );
}
