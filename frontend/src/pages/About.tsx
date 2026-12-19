import { Link } from "react-router-dom";
import { Photo, PageBanner } from "../components/Photo";

const leadership = [
  { role: "Principal", note: "Leads the college and is responsible for its academic standards." },
  {
    role: "Deputy Principal, Academics",
    note: "Looks after the curriculum, our trainers and the quality of teaching.",
  },
  { role: "Registrar", note: "Admissions, student records, examinations and graduation." },
  {
    role: "Head of Online Learning & ICT",
    note: "Runs the online campus and makes sure it works on ordinary phones and data.",
  },
  {
    role: "Quality Assurance Officer",
    note: "Carries out internal audits and keeps our accreditation records.",
  },
  {
    role: "Head of Student Affairs",
    note: "Counselling, welfare and support for students with disabilities.",
  },
];

export default function About() {
  return (
    <>
      <PageBanner
        slot="about"
        kicker="About us"
        title="A business college that comes to you"
        intro="We teach business and digital skills online, to people anywhere in Kenya with a phone or a laptop."
      />

      <div className="container-page py-16">
        <div className="grid items-center gap-12 lg:grid-cols-2">
          <div>
            <h2 className="font-display text-3xl font-medium">Why we started</h2>
            <p className="mt-5 max-w-prose leading-relaxed text-ink/75">
              Too many people in Kenya can't get a good business or digital-skills qualification
              because the nearest college is hours away, or the fees and the move are out of reach.
              So we built MAU Business College: qualified trainers, marked assignments and exams,
              and a TVET-aligned curriculum, all online.
            </p>
            <p className="mt-4 max-w-prose leading-relaxed text-ink/75">
              Everything works on a smartphone and mobile data, and we keep fees within reach of
              ordinary households.
            </p>
            <Link to="/programmes" className="btn-primary mt-8">
              See what you can study
            </Link>
          </div>
          <Photo slot="trainer" className="aspect-[4/3] rounded-sm shadow-md" />
        </div>

        <div className="mt-20 grid gap-10 border-t border-line pt-16 sm:grid-cols-2">
          <div>
            <h2 className="font-display text-2xl">Our vision</h2>
            <p className="mt-3 leading-relaxed text-ink/75">
              A Kenya where anyone can earn a respected business or digital-skills qualification,
              wherever they live and however much data they have.
            </p>
          </div>
          <div>
            <h2 className="font-display text-2xl">Our mission</h2>
            <p className="mt-3 leading-relaxed text-ink/75">
              To teach TVET-aligned business and digital programmes online, in a way that works on a
              phone, with real trainers, at a price ordinary Kenyan families can manage.
            </p>
          </div>
        </div>

        <div className="mt-20 border-t border-line pt-16">
          <h2 className="font-display text-2xl">Who runs the college</h2>
          <p className="mt-3 max-w-prose text-sm text-ink/70">
            These are the senior roles at the college. We will add the names here once the
            appointments are confirmed.
          </p>
          <div className="mt-8 grid gap-px overflow-hidden border border-line bg-line sm:grid-cols-2 lg:grid-cols-3">
            {leadership.map((l) => (
              <div key={l.role} className="bg-paper p-6">
                <h3 className="font-display text-lg">{l.role}</h3>
                <p className="mt-2 text-sm text-ink/70">{l.note}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}
