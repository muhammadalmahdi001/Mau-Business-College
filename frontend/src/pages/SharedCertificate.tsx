// A52 — what a person sees when a student shares a certificate link. Public: no sign-in. Each open counts as one view; links expire, run out of views, or are switched off.
import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { Logo } from "../components/Logo";

type Shared = {
  holder: string;
  course: string;
  grade: string | null;
  code: string;
  issuedAt: string;
  viewsLeft: number;
};

export default function SharedCertificate() {
  const { token = "" } = useParams();
  const [data, setData] = useState<Shared | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(true);
  useEffect(() => {
    let live = true;
    fetch(`/api/registry-certificates/share/${encodeURIComponent(token)}`)
      .then(async (r) => {
        const b = await r.json().catch(() => ({}));
        if (!live) return;
        if (r.ok) setData(b as Shared);
        else setErr((b as { message?: string }).message ?? "This link is not valid.");
      })
      .catch(
        () => live && setErr("Could not reach the college. Check your connection and try again."),
      )
      .finally(() => live && setBusy(false));
    return () => {
      live = false;
    };
  }, [token]);
  return (
    <div className="container-page flex min-h-[70vh] flex-col items-center justify-center py-20">
      <div className="w-full max-w-lg">
        <div className="mb-5 flex justify-center">
          <Logo className="h-20 w-auto" />
        </div>
        <p className="eyebrow text-center">Shared certificate</p>
        {busy && (
          <p className="mt-6 text-center text-sm" role="status">
            Checking this link…
          </p>
        )}
        {err && (
          <div className="mt-6 border border-line p-6" role="alert">
            <p className="font-medium">This certificate cannot be shown.</p>
            <p className="mt-1 text-sm text-ink/70">{err}</p>
          </div>
        )}
        {data && (
          <div className="mt-6 border border-line p-6">
            <p className="font-mono text-xs uppercase tracking-wide text-forest">
              Valid certificate
            </p>
            <dl className="mt-4 space-y-2 text-sm">
              <div className="flex justify-between gap-4">
                <dt className="text-ink/50">Awarded to</dt>
                <dd>{data.holder}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-ink/50">Course</dt>
                <dd>{data.course}</dd>
              </div>
              {data.grade && (
                <div className="flex justify-between gap-4">
                  <dt className="text-ink/50">Grade</dt>
                  <dd>{data.grade}</dd>
                </div>
              )}
              <div className="flex justify-between gap-4">
                <dt className="text-ink/50">Issued</dt>
                <dd>
                  {new Date(data.issuedAt).toLocaleDateString(undefined, { dateStyle: "long" })}
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-ink/50">Certificate code</dt>
                <dd className="font-mono">{data.code}</dd>
              </div>
            </dl>
            <p className="mt-4 text-xs text-ink/55">
              This link can be opened {data.viewsLeft} more time{data.viewsLeft === 1 ? "" : "s"}.
              To confirm a certificate independently, use the college's verification page with the
              certificate code.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
