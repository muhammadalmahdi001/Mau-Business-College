import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { LoadingState } from "../components/portal/StateViews"; // A25 (UX005)
import { PageBanner } from "../components/Photo";

// A24 (PRV001) — the published privacy notice, readable without signing in. The text comes from the `privacy.notice`
// setting that administrators edit under Settings; signed-in users acknowledge the same version from their record page.
type Notice = { version: string; summary: string; url?: string };

export default function Privacy() {
  const [notice, setNotice] = useState<Notice | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    fetch("/api/settings/public")
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d) => setNotice(d["privacy.notice"] ?? null))
      .catch(() => setFailed(true));
  }, []);
  const published = !!notice && notice.version !== "0";
  return (
    <>
      <PageBanner slot="banner-support" kicker="Your data" title="Privacy notice" />
      <div className="container-page max-w-2xl py-14">
        {!notice && !failed && <LoadingState label="Loading…" />}
        {failed && (
          <p className="mt-6 text-sm text-navy-dark" role="alert">
            The notice could not be loaded. Please try again shortly.
          </p>
        )}
        {notice && !published && (
          <p className="mt-6 text-sm text-ink/70">
            The college has not yet published its privacy notice. Contact the registrar&apos;s
            office for how your data is handled.
          </p>
        )}
        {notice && published && (
          <div className="mt-6 space-y-4 text-sm leading-relaxed text-ink/80">
            <p className="font-mono text-xs text-ink/50">Version {notice.version}</p>
            <p className="whitespace-pre-line">{notice.summary}</p>
            {notice.url && /^https?:\/\//i.test(notice.url) && (
              <p>
                <a
                  href={notice.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-navy underline"
                >
                  Read the full notice
                </a>
              </p>
            )}
            <p className="text-ink/60">
              Signed-in students and staff confirm they have read this version from their record
              page, and can see and change their consents there.
            </p>
          </div>
        )}
        <p className="mt-10 text-sm">
          <Link to="/" className="text-navy underline">
            Back to the home page
          </Link>
        </p>
      </div>
    </>
  );
}
