// A52 — my certificates: open or download each one, see requests still waiting for approval, and share a certificate with an employer through a link that expires and counts views.
// Real routes: /student-hub/certificates (STU049) and /registry-certificates (CER015). The link's secret is shown once, so the screen asks the student to copy it straight away.
import { confirmAction } from "../../lib/confirmAction"; // A55 UX003
import { useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { Badge, PortalSection } from "../../components/portal/Primitives";
import { EmptyState } from "../../components/portal/StateViews";
import { Loaded, Notice, Row, useAction, useGet, when, words } from "../../components/portal/ui51";
import { Records, asRows, type Rec } from "../../components/portal/ui52";
import RelatedTools from "../../components/portal/RelatedTools";
import { apiFetch, openOrDownloadBlob, useCurrentUserName } from "../../lib/api";
import { studentLinks as links } from "./studentLinks";

type Cert = {
  certificateId: string;
  course: string;
  grade: string | null;
  code: string | null;
  issuedAt: string;
  state: string;
  accessible: boolean;
  reason: string | null;
};
type Req = {
  requestId: string;
  course: string;
  state: string;
  requestedAt: string;
  accessible: boolean;
  reason: string | null;
};
type Doc = { fileName: string; contentType: string; content: string };
type NewLink = { id: string; token: string; expiresAt: string; maxViews: number };

const DURATIONS = [
  { h: 24, l: "1 day" },
  { h: 72, l: "3 days" },
  { h: 168, l: "7 days" },
  { h: 336, l: "14 days" },
  { h: 720, l: "30 days" },
];
const linkOf = (token: string) => `${window.location.origin}/shared-certificate/${token}`;

function Sharing({ c }: { c: Cert }) {
  const links = useGet<Rec[]>(`/registry-certificates/certificates/${c.certificateId}/share`, [
    c.certificateId,
  ]);
  const act = useAction(links.reload);
  const [ttl, setTtl] = useState(168);
  const [views, setViews] = useState(5);
  const [made, setMade] = useState<NewLink | null>(null);
  const [copied, setCopied] = useState(false);
  const [errText, setErrText] = useState("");
  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    act.clear();
    setMade(null);
    setCopied(false);
    setErrText("");
    try {
      const r = await apiFetch<NewLink>(`/student-hub/certificates/${c.certificateId}/share`, {
        method: "POST",
        body: JSON.stringify({ ttlHours: ttl, maxViews: views }),
      });
      setMade(r);
      links.reload();
    } catch (x) {
      setErrText((x as Error).message || "Could not make the link.");
    }
  };
  const copy = async (t: string) => {
    try {
      await navigator.clipboard.writeText(t);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  return (
    <div className="mt-3 border-t border-line pt-3">
      <h3 className="font-medium">Share this certificate</h3>
      <form
        className="mt-2 flex flex-wrap items-end gap-3"
        onSubmit={create}
        aria-label={`Share ${c.course}`}
      >
        <Row label="Link lasts">
          {(id) => (
            <select
              id={id}
              className="input"
              value={ttl}
              onChange={(e) => setTtl(Number(e.target.value))}
            >
              {DURATIONS.map((d) => (
                <option key={d.h} value={d.h}>
                  {d.l}
                </option>
              ))}
            </select>
          )}
        </Row>
        <Row label="Can be opened (times)">
          {(id) => (
            <input
              id={id}
              type="number"
              min={1}
              max={100}
              className="input w-24"
              value={views}
              onChange={(e) => setViews(Number(e.target.value))}
            />
          )}
        </Row>
        <button
          className="btn-primary disabled:opacity-50"
          disabled={!Number.isInteger(views) || views < 1}
        >
          Make a link
        </button>
      </form>
      {errText && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {errText}
        </p>
      )}
      {made && (
        <div className="mt-3 border border-green-700 p-3 text-sm" role="status">
          <p className="font-medium">Your link is ready. Copy it now: it is shown only once.</p>
          <p className="mt-1 break-all font-mono text-xs">{linkOf(made.token)}</p>
          <button
            type="button"
            className="btn-primary mt-2"
            onClick={() => void copy(linkOf(made.token))}
          >
            {copied ? "Copied" : "Copy link"}
          </button>
          <p className="mt-1 text-xs text-ink/65">
            Expires {when(made.expiresAt)}. Opens up to {made.maxViews} time
            {made.maxViews === 1 ? "" : "s"}. At most five links can be live at once.
          </p>
        </div>
      )}
      <Notice msg={act.msg} err={act.err} />
      <h4 className="mt-4 text-sm font-medium">Links made for this certificate</h4>
      <Loaded q={links}>
        {(l) => (
          <Records
            rows={l}
            skip={["certificateId", "createdAt"]}
            headKeys={[]}
            empty={<p className="text-sm text-ink/70">No links yet.</p>}
            actions={(r) =>
              !r.revokedAt && new Date(String(r.expiresAt)) > new Date() ? (
                <button
                  type="button"
                  className="text-sm text-red-800 underline"
                  disabled={act.busy}
                  onClick={async () =>
                    (await confirmAction(
                      "Switch this link off? Anyone who has it will lose access.",
                    )) &&
                    void act.run(
                      `/registry-certificates/share-links/${String(r.id)}/revoke`,
                      "POST",
                      undefined,
                      "Link switched off.",
                    )
                  }
                >
                  Switch off
                </button>
              ) : (
                <Badge tone="neutral">{r.revokedAt ? "Switched off" : "Expired"}</Badge>
              )
            }
          />
        )}
      </Loaded>
    </div>
  );
}

function Card({ c }: { c: Cert }) {
  const [open, setOpen] = useState(false);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const download = async (format: "html" | "txt") => {
    setBusy(true);
    setErr("");
    try {
      const d = await apiFetch<Doc>(
        `/student-hub/certificates/${c.certificateId}/document?format=${format}`,
      );
      openOrDownloadBlob(new Blob([d.content], { type: d.contentType }), d.fileName);
    } catch (e) {
      setErr((e as Error).message || "Could not open the certificate.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <li className="border border-line p-3 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-display text-lg">{c.course}</p>
          <p className="text-ink/70">
            Issued {when(c.issuedAt)}
            {c.grade ? ` · Grade ${c.grade}` : ""}
            {c.code ? ` · Code ${c.code}` : ""}
          </p>
        </div>
        <Badge tone={c.state === "issued" ? "ok" : "danger"}>{words(c.state)}</Badge>
      </div>
      {!c.accessible ? (
        <p className="mt-2 text-amber-800">{c.reason}</p>
      ) : (
        <>
          <div className="mt-2 flex flex-wrap gap-3">
            <button
              type="button"
              className="btn-primary disabled:opacity-50"
              disabled={busy}
              onClick={() => void download("html")}
            >
              Open certificate
            </button>
            <button
              type="button"
              className="text-navy underline"
              disabled={busy}
              onClick={() => void download("txt")}
            >
              Plain-text copy
            </button>
            <button
              type="button"
              className="text-navy underline"
              aria-expanded={open}
              onClick={() => setOpen(!open)}
            >
              {open ? "Hide sharing" : "Share with an employer"}
            </button>
          </div>
          {err && (
            <p role="alert" className="mt-2 text-red-700">
              {err}
            </p>
          )}
          {open && <Sharing c={c} />}
        </>
      )}
    </li>
  );
}

export default function StudentCertificates() {
  const userName = useCurrentUserName();
  const q = useGet<{ certificates: Cert[]; requests: Req[] }>("/student-hub/certificates");
  return (
    <PortalShell role="Student portal" links={links} userName={userName}>
      <h1 className="font-display text-2xl">My certificates</h1>
      <p className="mt-1 max-w-2xl text-sm text-ink/70">
        Open or download your certificates, and share one with an employer through a link that
        expires. Anyone can confirm a certificate using its code on the verification page.
      </p>
      <PortalSection title="Issued certificates">
        <Loaded q={q}>
          {(d) =>
            d.certificates.length === 0 ? (
              <EmptyState
                title="No certificates yet"
                hint="A certificate appears here when you complete a course and the registry issues it."
              />
            ) : (
              <ul className="space-y-3">
                {d.certificates.map((c) => (
                  <Card key={c.certificateId} c={c} />
                ))}
              </ul>
            )
          }
        </Loaded>
      </PortalSection>
      <Loaded q={q}>
        {(d) =>
          d.requests.length > 0 ? (
            <PortalSection title="Waiting for approval">
              <Records rows={asRows(d.requests)} skip={["accessible"]} headKeys={["course"]} />
            </PortalSection>
          ) : null
        }
      </Loaded>
      <RelatedTools area="certificates" />
    </PortalShell>
  );
}
