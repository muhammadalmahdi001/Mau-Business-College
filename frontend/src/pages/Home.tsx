import { FormEvent, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { programmes } from "../lib/programmes";
import { PROGRAMME_PHOTO } from "../lib/photos";
import { Photo } from "../components/Photo";

const steps = [
  {
    title: "Apply online",
    body: "Create an account, pick a programme and upload your KCSE or other certificates.",
  },
  {
    title: "Hear from us",
    body: "Admissions looks through your documents and sends you a decision and an admission letter.",
  },
  {
    title: "Register and pay",
    body: "Confirm your place and pay fees by M-Pesa or bank. You choose how you want to study.",
  },
  { title: "Start class", body: "Meet your trainer, join orientation and open your first course." },
];

const reasons = [
  {
    title: "Study from where you are",
    body: "Everything runs on a phone or a laptop. Lessons can be downloaded, so a patchy connection doesn't stop you.",
  },
  {
    title: "A trainer who knows your name",
    body: "Real trainers set your work, mark it and answer your questions. Exams and results are signed off by people.",
  },
  {
    title: "Practical from week one",
    body: "Cases from Kenyan businesses, live projects and, for diplomas, a supervised attachment with an employer.",
  },
  {
    title: "Fees you can plan for",
    body: "Pay by M-Pesa or bank transfer from your student account once you've been admitted.",
  },
];

export default function Home() {
  const navigate = useNavigate();
  const [slug, setSlug] = useState("");
  function find(e: FormEvent) {
    e.preventDefault();
    navigate(slug ? `/programmes/${slug}` : "/programmes");
  }

  return (
    <>
      {/* Hero: photograph with the headline over it, and a way to start straight away */}
      <Photo slot="hero" tone="left" eager className="text-white">
        <div className="container-page flex min-h-[560px] flex-col justify-center py-20 lg:min-h-[680px]">
          <p className="kicker text-gold-light">Diplomas and certificates · Online · Kenya</p>
          <h1 className="mt-4 max-w-[17ch] font-display text-5xl font-medium leading-[1.05] !text-white sm:text-6xl lg:text-7xl">
            Learn business and digital skills, wherever you are.
          </h1>
          <p className="mt-6 max-w-xl text-lg text-white/90">
            Earn a diploma or certificate online. Real trainers teach you, mark your work and reply
            when you get stuck.
          </p>

          <form onSubmit={find} className="mt-9 flex max-w-xl flex-col gap-3 sm:flex-row">
            <label className="sr-only" htmlFor="find-programme">
              Choose a programme
            </label>
            <select
              id="find-programme"
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
              className="h-12 flex-1 rounded-sm border-0 bg-white px-4 text-sm text-ink"
            >
              <option value="">What would you like to study?</option>
              {programmes.map((p) => (
                <option key={p.slug} value={p.slug}>
                  {p.name}
                </option>
              ))}
            </select>
            <button type="submit" className="btn-gold h-12 justify-center">
              Find out more
            </button>
          </form>
          <p className="mt-4 text-sm text-white/80">
            Ready now?{" "}
            <Link to="/admissions" className="font-semibold underline">
              Start your application
            </Link>
          </p>
        </div>
      </Photo>

      {/* Why study here */}
      <section className="py-20">
        <div className="container-page">
          <p className="kicker">Why study here</p>
          <h2 className="mt-3 max-w-[22ch] font-display text-3xl font-medium sm:text-4xl">
            Study around your life, not the other way round
          </h2>
          <div className="mt-12 grid gap-x-10 gap-y-10 sm:grid-cols-2 lg:grid-cols-4">
            {reasons.map((r) => (
              <div key={r.title} className="border-t-2 border-gold pt-5">
                <h3 className="font-display text-xl">{r.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-ink/70">{r.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Programmes */}
      <section className="bg-navy/[0.045] py-20">
        <div className="container-page">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="kicker">Programmes</p>
              <h2 className="mt-3 font-display text-3xl font-medium sm:text-4xl">
                What you can study
              </h2>
            </div>
            <Link
              to="/programmes"
              className="text-sm font-semibold text-navy underline-offset-4 hover:underline"
            >
              See all programmes →
            </Link>
          </div>

          <div className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {programmes.map((p) => (
              <Link
                key={p.slug}
                to={`/programmes/${p.slug}`}
                className="group flex flex-col overflow-hidden rounded-sm border border-line bg-white shadow-sm transition-shadow hover:shadow-md"
              >
                <Photo
                  slot={PROGRAMME_PHOTO[p.slug] ?? "group-study"}
                  decorative
                  className="aspect-[4/3]"
                >
                  <span className="absolute left-3 top-3 rounded-sm bg-white/95 px-2 py-1 text-[11px] font-semibold text-navy-dark">
                    {p.level.replace(/ \(.*\)/, "")}
                  </span>
                </Photo>
                <div className="flex flex-1 flex-col p-5">
                  <h3 className="font-display text-lg leading-snug group-hover:underline">
                    {p.name}
                  </h3>
                  <p className="mt-2 text-sm text-ink/60">{p.duration}</p>
                  <span className="mt-auto pt-4 text-sm font-semibold text-navy">Read more →</span>
                </div>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* Studying online, with people */}
      <section className="py-20">
        <div className="container-page grid items-center gap-12 lg:grid-cols-2">
          <Photo slot="study-phone" className="aspect-[4/3] rounded-sm shadow-md" />
          <div>
            <p className="kicker">Studying online</p>
            <h2 className="mt-3 font-display text-3xl font-medium sm:text-4xl">
              You study at home. You're not on your own.
            </h2>
            <p className="mt-5 max-w-prose leading-relaxed text-ink/75">
              Lessons, quizzes and discussions are all in your student account. Your trainer sets
              the work, marks it and is the person you message when something is wrong. If you want
              extra practice before a test, you can use the AI revision tool in your account. It works
              from your course notes and never marks your work.
            </p>
            <p className="mt-4 max-w-prose leading-relaxed text-ink/75">
              Diploma students finish with an attachment at a partner employer, so you leave with
              work experience as well as a certificate.
            </p>
            <div className="mt-7 flex flex-wrap gap-4">
              <Link to="/about" className="btn-secondary">
                About the college
              </Link>
              <Link to="/faqs" className="btn-secondary">
                Common questions
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* How to join */}
      <section className="border-y border-line bg-white py-20 dark:bg-transparent">
        <div className="container-page">
          <p className="kicker">How to join</p>
          <h2 className="mt-3 max-w-[24ch] font-display text-3xl font-medium sm:text-4xl">
            Four steps from applying to your first class
          </h2>
          <ol className="mt-12 grid gap-10 sm:grid-cols-2 lg:grid-cols-4">
            {steps.map((s, i) => (
              <li key={s.title}>
                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-navy font-display text-lg text-white">
                  {i + 1}
                </span>
                <h3 className="mt-4 font-display text-xl">{s.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-ink/70">{s.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* Closing call to action over a photo */}
      <Photo slot="cta" tone="full" className="text-white">
        <div className="container-page flex flex-col items-start gap-6 py-20 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="max-w-[22ch] font-display text-3xl font-medium !text-white sm:text-4xl">
              Applications for the next intake are open.
            </h2>
            <p className="mt-3 text-white/85">It takes about fifteen minutes to apply.</p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link to="/admissions" className="btn-gold">
              Apply now
            </Link>
            <Link to="/programmes" className="btn-outline-light">
              Browse programmes
            </Link>
          </div>
        </div>
      </Photo>
    </>
  );
}
