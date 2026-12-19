import { Link, useParams } from "react-router-dom";
import { getProgrammeBySlug } from "../lib/programmes";
import { PROGRAMME_PHOTO } from "../lib/photos";
import { Photo } from "../components/Photo";
import NotFound from "./NotFound";

export default function ProgrammeDetail() {
  const { slug } = useParams();
  const programme = slug ? getProgrammeBySlug(slug) : undefined;

  if (!programme) return <NotFound />;

  return (
    <>
      <Photo
        slot={PROGRAMME_PHOTO[programme.slug] ?? "group-study"}
        tone="left"
        eager
        className="text-white"
      >
        <div className="container-page py-16 sm:py-24">
          <Link to="/programmes" className="text-sm text-white/85 hover:text-white hover:underline">
            ← All programmes
          </Link>
          <p className="kicker mt-8 text-gold-light">{programme.level}</p>
          <h1 className="mt-3 max-w-[26ch] font-display text-4xl font-medium !text-white sm:text-5xl">
            {programme.name}
          </h1>
          <p className="mt-5 max-w-prose text-lg text-white/85">{programme.summary}</p>
        </div>
      </Photo>

      <div className="container-page py-14">
        <dl className="grid gap-6 rounded-sm border border-line bg-white p-6 text-sm sm:grid-cols-3">
          <div>
            <dt className="text-ink/60">Length</dt>
            <dd className="mt-1 font-semibold">{programme.duration}</dd>
          </div>
          <div>
            <dt className="text-ink/60">How you study</dt>
            <dd className="mt-1 font-semibold">{programme.mode}</dd>
          </div>
          <div>
            <dt className="text-ink/60">Approval status</dt>
            <dd className="mt-1 font-semibold">
              <Link to="/accreditation" className="underline">
                See accreditation
              </Link>
            </dd>
          </div>
        </dl>

        <div className="mt-14 grid gap-12 lg:grid-cols-2">
          <div>
            <h2 className="font-display text-2xl">What you'll study</h2>
            <ul className="mt-5 divide-y divide-line border-y border-line">
              {programme.units.map((u) => (
                <li key={u} className="py-3 text-sm">
                  {u}
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h2 className="font-display text-2xl">By the end, you'll be able to</h2>
            <ul className="mt-5 space-y-4">
              {programme.outcomes.map((o) => (
                <li key={o} className="flex gap-3 text-sm leading-relaxed text-ink/80">
                  <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-gold" aria-hidden />
                  {o}
                </li>
              ))}
            </ul>
            <div className="mt-10 flex flex-wrap gap-4">
              <Link to="/admissions" className="btn-primary">
                Apply for this programme
              </Link>
              <Link to="/faqs" className="btn-secondary">
                Ask a question
              </Link>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
