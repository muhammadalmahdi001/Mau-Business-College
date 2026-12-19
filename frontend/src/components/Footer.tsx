import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { LogoOnDark } from "./Logo";
import { usePublicSettings } from "../lib/publicSettings";
import { loadPhotoCredits, PhotoCredit } from "../lib/photos";

export default function Footer() {
  const COLLEGE_NAME = usePublicSettings().branding.institutionName;
  const [credits, setCredits] = useState<PhotoCredit[]>([]);
  useEffect(() => {
    loadPhotoCredits().then(setCredits);
  }, []);

  return (
    <footer className="bg-navy-dark text-white/85">
      <div className="container-page grid gap-10 py-14 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <LogoOnDark className="h-16 w-auto" />
          <p className="mt-4 font-display text-base font-semibold text-white">{COLLEGE_NAME}</p>
          <p className="mt-2 max-w-[30ch] text-sm text-white/70">
            Business and digital skills training, online, for learners across Kenya.
          </p>
        </div>

        <div>
          <h3 className="kicker !text-gold-light">Study with us</h3>
          <ul className="mt-4 space-y-2 text-sm">
            <li>
              <Link to="/programmes" className="hover:text-gold-light">
                Programmes
              </Link>
            </li>
            <li>
              <Link to="/admissions" className="hover:text-gold-light">
                How to apply
              </Link>
            </li>
            <li>
              <Link to="/rpl" className="hover:text-gold-light">
                Recognition of prior learning
              </Link>
            </li>
            <li>
              <Link to="/faqs" className="hover:text-gold-light">
                FAQs
              </Link>
            </li>
          </ul>
        </div>

        <div>
          <h3 className="kicker !text-gold-light">The college</h3>
          <ul className="mt-4 space-y-2 text-sm">
            <li>
              <Link to="/about" className="hover:text-gold-light">
                About us
              </Link>
            </li>
            <li>
              <Link to="/accreditation" className="hover:text-gold-light">
                Accreditation
              </Link>
            </li>
            <li>
              <Link to="/verify" className="hover:text-gold-light">
                Verify a certificate
              </Link>
            </li>
            <li>
              <Link to="/verify-student" className="hover:text-gold-light">
                Verify a student
              </Link>
            </li>
            <li>
              <Link to="/complaints" className="hover:text-gold-light">
                Complaints
              </Link>
            </li>
            <li>
              <Link to="/privacy" className="hover:text-gold-light">
                Privacy notice
              </Link>
            </li>
            <li>
              <Link to="/login" className="hover:text-gold-light">
                Student &amp; staff sign in
              </Link>
            </li>
          </ul>
        </div>

        <div>
          <h3 className="kicker !text-gold-light">Get in touch</h3>
          <ul className="mt-4 space-y-2 text-sm text-white/75">
            <li>admissions@mau.ac.ke</li>
            <li>+254 700 000 000</li>
            <li>Nairobi, Kenya</li>
          </ul>
        </div>
      </div>

      <div className="border-t border-white/10">
        <div className="container-page flex flex-col gap-2 py-6 text-xs text-white/55 sm:flex-row sm:items-center sm:justify-between">
          <p>
            © {new Date().getFullYear()} {COLLEGE_NAME}
          </p>
          <p>
            Our accreditation is still pending.{" "}
            <Link to="/accreditation" className="underline hover:text-white">
              See where we are
            </Link>
            .
          </p>
        </div>
        {credits.length > 0 && (
          <details className="container-page pb-6 text-xs text-white/50">
            <summary className="cursor-pointer hover:text-white/80">Photo credits</summary>
            <ul className="mt-2 grid gap-1 sm:grid-cols-2">
              {credits.map((c) => (
                <li key={c.slot}>
                  <a
                    href={c.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline hover:text-white"
                  >
                    {c.title || c.slot}
                  </a>{" "}
                  by {c.author} ({c.licence}, via {c.source})
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </footer>
  );
}
