import { FormEvent, useState } from "react";
import { programmes } from "../lib/programmes";
import { PageBanner } from "../components/Photo";

export default function Rpl() {
  const [applicantName, setApplicantName] = useState("");
  const [applicantEmail, setApplicantEmail] = useState("");
  const [programmeSlug, setProgrammeSlug] = useState(programmes[0].slug);
  const [experienceSummary, setExperienceSummary] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const res = await fetch("/api/rpl/apply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ applicantName, applicantEmail, programmeSlug, experienceSummary }),
      });
      if (!res.ok) throw new Error((await res.json()).message ?? "Could not submit.");
      setSubmitted(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    }
  }

  if (submitted) {
    return (
      <div className="container-page flex min-h-[50vh] flex-col items-start justify-center py-20">
        <h1 className="font-display text-3xl">Thank you, we've got it.</h1>
        <p className="mt-4 max-w-prose text-ink/70">
          We'll be in touch to ask for evidence of your experience, such as letters, certificates or
          samples of your work. A named assessor decides every RPL request.
        </p>
      </div>
    );
  }

  return (
    <>
      <PageBanner
        slot="banner-support"
        kicker="Recognition of prior learning"
        title="Already working in the field? Your experience can count."
        intro="If you've done the job for years you may not need to start a programme from the beginning. Tell us what you've done and we'll help you put together your evidence."
      />
      <div className="container-page py-14">
        <form onSubmit={handleSubmit} className="max-w-xl space-y-5">
          <label className="block">
            <span className="text-sm font-medium text-ink/80">Full name</span>
            <input
              required
              value={applicantName}
              onChange={(e) => setApplicantName(e.target.value)}
              className="input mt-1.5"
            />
          </label>
          <label className="block">
            <span className="text-sm font-medium text-ink/80">Email</span>
            <input
              required
              type="email"
              autoComplete="email"
              value={applicantEmail}
              onChange={(e) => setApplicantEmail(e.target.value)}
              className="input mt-1.5"
            />
          </label>
          <label className="block">
            <span className="text-sm font-medium text-ink/80">
              Programme you're seeking credit toward
            </span>
            <select
              value={programmeSlug}
              onChange={(e) => setProgrammeSlug(e.target.value)}
              className="input mt-1.5"
            >
              {programmes.map((p) => (
                <option key={p.slug} value={p.slug}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="text-sm font-medium text-ink/80">
              Describe your relevant experience
            </span>
            <textarea
              required
              rows={5}
              value={experienceSummary}
              onChange={(e) => setExperienceSummary(e.target.value)}
              className="input mt-1.5"
            />
          </label>
          {error && <p className="text-sm text-navy-dark">{error}</p>}
          <button type="submit" className="btn-primary">
            Send my RPL request
          </button>
        </form>
      </div>
    </>
  );
}
