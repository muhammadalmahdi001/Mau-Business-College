import { Link } from "react-router-dom";
import { programmes } from "../lib/programmes";
import { PROGRAMME_PHOTO } from "../lib/photos";
import { Photo, PageBanner } from "../components/Photo";

export default function Programmes() {
  return (
    <>
      <PageBanner
        slot="group-study"
        kicker="Programmes"
        title="Find the right programme for you"
        intro="All of our programmes are taught online. Some include a supervised attachment with an employer."
      />
      <div className="container-page py-16">
        <div className="grid gap-8 md:grid-cols-2">
          {programmes.map((p) => (
            <Link
              key={p.slug}
              to={`/programmes/${p.slug}`}
              className="group grid overflow-hidden rounded-sm border border-line bg-white shadow-sm transition-shadow hover:shadow-md sm:grid-cols-[180px_1fr]"
            >
              <Photo
                slot={PROGRAMME_PHOTO[p.slug] ?? "group-study"}
                decorative
                className="aspect-[16/9] sm:aspect-auto sm:min-h-[220px]"
              />
              <div className="p-6">
                <p className="kicker">{p.level}</p>
                <h2 className="mt-2 font-display text-2xl leading-snug group-hover:underline">
                  {p.name}
                </h2>
                <p className="mt-3 text-sm leading-relaxed text-ink/70">{p.summary}</p>
                <p className="mt-4 text-xs text-ink/60">
                  {p.duration} · {p.mode}
                </p>
              </div>
            </Link>
          ))}
        </div>
        <p className="mt-12 text-sm text-ink/70">
          Not sure which one fits?{" "}
          <Link to="/faqs" className="font-semibold text-navy underline">
            Read the FAQs
          </Link>{" "}
          or{" "}
          <Link to="/admissions" className="font-semibold text-navy underline">
            start an application
          </Link>{" "}
          and Admissions will help you choose.
        </p>
      </div>
    </>
  );
}
