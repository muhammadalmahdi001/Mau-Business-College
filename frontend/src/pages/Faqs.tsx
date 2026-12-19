import { PageBanner } from "../components/Photo";

const faqs = [
  {
    q: "Is MAU Business College accredited?",
    a: "Not yet. Our approvals are still pending. The Accreditation page shows each one and where it stands, and we won't call a programme accredited until TVETA confirms it in writing.",
  },
  {
    q: "How do I apply?",
    a: "Create an account on the Admissions page, choose a programme and upload your KCSE or other certificates. It takes about fifteen minutes. You pay fees only after you get an admission letter.",
  },
  {
    q: "How long do the programmes take?",
    a: "The Certificate in Office & Digital Skills takes 6 months and the Certificate in Digital Marketing takes a year. The diplomas take two years.",
  },
  {
    q: "Can I study fully online?",
    a: "Yes. All our programmes are taught online. Diploma programmes also include a supervised attachment, which you do in person with a partner employer.",
  },
  {
    q: "What do I need to study here?",
    a: "A smartphone or a computer and some mobile data. The lessons are light on data, and you can download materials to study offline.",
  },
  {
    q: "How do you stop cheating in online exams?",
    a: "Final assessments are always checked by a person. If we use online invigilation we will tell you in advance. We are still waiting for TVETA to confirm in writing what is acceptable for an online TVET college.",
  },
  {
    q: "Do you offer KUCCPS placement?",
    a: "Not yet. We won't say we do until KUCCPS confirms our listing and placement eligibility in writing. The Accreditation page has the latest.",
  },
  {
    q: "How do I pay fees?",
    a: "By M-Pesa or bank transfer, from your student account once you've been admitted and registered.",
  },
];

export default function Faqs() {
  return (
    <>
      <PageBanner
        slot="banner-support"
        kicker="Questions"
        title="Frequently asked questions"
        intro="Short answers to what people ask us most. Can't find yours? Write to admissions@mau.ac.ke."
      />
      <div className="container-page py-16">
        <div className="max-w-2xl divide-y divide-line border-y border-line">
          {faqs.map((f) => (
            <details key={f.q} className="group py-5">
              <summary className="cursor-pointer list-none font-display text-lg">
                <span className="mr-2 inline-block text-navy transition-transform group-open:rotate-45">
                  +
                </span>
                {f.q}
              </summary>
              <p className="mt-3 pl-6 text-sm leading-relaxed text-ink/75">{f.a}</p>
            </details>
          ))}
        </div>
      </div>
    </>
  );
}
