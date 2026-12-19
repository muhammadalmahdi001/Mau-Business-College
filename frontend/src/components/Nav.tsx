import { useState } from "react";
import { NavLink, Link } from "react-router-dom";
import { Logo } from "./Logo";
import { useBrand } from "../lib/publicSettings";

const links = [
  { to: "/programmes", label: "Programmes" },
  { to: "/admissions", label: "How to apply" },
  { to: "/about", label: "About us" },
  { to: "/accreditation", label: "Accreditation" },
  { to: "/faqs", label: "FAQs" },
];

export default function Nav() {
  const [open, setOpen] = useState(false);
  const { name: COLLEGE_NAME } = useBrand();

  return (
    <header className="sticky top-0 z-40 bg-paper/95 shadow-[0_1px_0_rgb(var(--c-line))] backdrop-blur">
      {/* Small strip for people who already study here, or who need to check a certificate */}
      <div className="hidden bg-navy-dark text-xs text-white/80 md:block">
        <div className="container-page flex h-8 items-center justify-between">
          <p>Admissions: admissions@mau.ac.ke · +254 700 000 000</p>
          <div className="flex gap-6">
            <Link to="/verify" className="hover:text-white">
              Verify a certificate
            </Link>
            <Link to="/login" className="hover:text-white">
              Student &amp; staff sign in
            </Link>
          </div>
        </div>
      </div>

      <div className="container-page flex h-16 items-center justify-between">
        <Link to="/" className="flex items-center gap-3">
          <Logo className="h-11 w-auto" />
          <span className="hidden font-display text-base font-semibold leading-tight text-navy-dark sm:block">
            {COLLEGE_NAME}
          </span>
        </Link>

        <nav className="hidden items-center gap-7 lg:flex" aria-label="Main">
          {links.map((l) => (
            <NavLink
              key={l.to}
              to={l.to}
              className={({ isActive }) =>
                `border-b-2 py-1 text-sm font-medium transition-colors ${
                  isActive
                    ? "border-gold text-navy-dark"
                    : "border-transparent text-ink/70 hover:text-ink"
                }`
              }
            >
              {l.label}
            </NavLink>
          ))}
        </nav>

        <div className="hidden items-center gap-3 lg:flex">
          <Link to="/login" className="text-sm font-medium text-ink/70 hover:text-ink">
            Sign in
          </Link>
          <Link to="/admissions" className="btn-primary">
            Apply now
          </Link>
        </div>

        <button
          className="flex h-10 w-10 items-center justify-center rounded-sm border border-line lg:hidden"
          onClick={() => setOpen((v) => !v)}
          aria-label="Toggle menu"
          aria-expanded={open}
        >
          <span className="sr-only">Menu</span>
          <div className="flex flex-col gap-1.5">
            <span className="h-0.5 w-5 bg-ink" />
            <span className="h-0.5 w-5 bg-ink" />
            <span className="h-0.5 w-5 bg-ink" />
          </div>
        </button>
      </div>

      {open && (
        <nav className="border-t border-line bg-paper lg:hidden" aria-label="Mobile">
          <div className="container-page flex flex-col gap-1 py-4">
            {links.map((l) => (
              <NavLink
                key={l.to}
                to={l.to}
                onClick={() => setOpen(false)}
                className="rounded-sm px-2 py-3 text-base font-medium text-ink/85 hover:bg-navy/5"
              >
                {l.label}
              </NavLink>
            ))}
            <NavLink
              to="/verify"
              onClick={() => setOpen(false)}
              className="rounded-sm px-2 py-3 text-base font-medium text-ink/85 hover:bg-navy/5"
            >
              Verify a certificate
            </NavLink>
            <div className="flex gap-3 pt-3">
              <Link
                to="/login"
                onClick={() => setOpen(false)}
                className="btn-secondary flex-1 justify-center"
              >
                Sign in
              </Link>
              <Link
                to="/admissions"
                onClick={() => setOpen(false)}
                className="btn-primary flex-1 justify-center"
              >
                Apply now
              </Link>
            </div>
          </div>
        </nav>
      )}
    </header>
  );
}
