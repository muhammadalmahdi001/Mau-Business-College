import { FormEvent, useState } from "react";
import { PageBanner } from "../components/Photo";

export default function Complaints() {
  const [category, setCategory] = useState("academic");
  const [description, setDescription] = useState("");
  const [email, setEmail] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const res = await fetch("/api/complaints", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category, description, email }),
      });
      if (!res.ok) throw new Error((await res.json()).message ?? "Could not submit.");
      setSubmitted(true);
    } catch (err) {
      setError(
        err instanceof Error
          ? `${err.message} (Is the backend running at /api?)`
          : "Something went wrong.",
      );
    }
  }

  if (submitted) {
    return (
      <div className="container-page flex min-h-[50vh] flex-col items-start justify-center py-20">
        <h1 className="font-display text-3xl">Thank you. We've received it.</h1>
        <p className="mt-4 max-w-prose text-ink/70">
          Your complaint has gone to the right office. If you gave us an email address, we'll reply
          there.
        </p>
      </div>
    );
  }

  return (
    <>
      <PageBanner
        slot="banner-support"
        kicker="Complaints and appeals"
        title="Something not right? Tell us."
        intro="Your message goes straight to the right office: academic issues to the Registrar, fees to Finance, conduct and welfare to Student Affairs. You don't need to sign in."
      />
      <div className="container-page py-14">
        <form onSubmit={handleSubmit} className="max-w-xl space-y-5">
          <label className="block">
            <span className="text-sm font-medium text-ink/80">Category</span>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="input mt-1.5"
            >
              <option value="academic">Academic (grades, trainer conduct, course content)</option>
              <option value="financial">Financial (fees, payments, refunds)</option>
              <option value="conduct">Student conduct / welfare</option>
              <option value="platform">Platform / technical issue</option>
              <option value="other">Other</option>
            </select>
          </label>

          <label className="block">
            <span className="text-sm font-medium text-ink/80">Describe what happened</span>
            <textarea
              required
              rows={5}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="input mt-1.5"
            />
          </label>

          <label className="block">
            <span className="text-sm font-medium text-ink/80">
              Your email (optional, for follow-up)
            </span>
            <input
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="input mt-1.5"
            />
          </label>

          {error && <p className="text-sm text-navy-dark">{error}</p>}

          <button type="submit" className="btn-primary">
            Send complaint
          </button>
        </form>
      </div>
    </>
  );
}
