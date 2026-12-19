// Official MAU Business College branding. The logo is a transparent PNG in /public/logo.png (a full-resolution
// master is kept in /public/logo-hires.png) so it is served by nginx, cached by the service worker, and can be
// swapped by replacing a single file.

import { useBrand, DEFAULT_LOGO_SRC } from "../lib/publicSettings";

/** Defaults only (first paint / tests). Components below read the configured name and logo via useBrand(). */
export const COLLEGE_NAME = "MAU Business College";
export const LOGO_SRC = DEFAULT_LOGO_SRC;

/**
 * The logo on the page background. The artwork is transparent, so in light mode it sits directly on the cream
 * page colour (no box); in dark mode index.css puts it on a soft cream chip so the green lettering stays legible.
 */
export function Logo({ className = "h-10 w-auto" }: { className?: string }) {
  const { name, logoSrc } = useBrand();
  return <img src={logoSrc} alt={`${name} logo`} className={`brand-logo ${className}`} />;
}

/** The logo on a dark (navy) surface — placed on a soft cream chip so the green lettering stays legible. */
export function LogoOnDark({ className = "h-14 w-auto" }: { className?: string }) {
  const { name, logoSrc } = useBrand();
  return (
    <span className="inline-flex rounded-lg bg-[#faf7f0] p-2 shadow-sm ring-1 ring-black/5">
      <img src={logoSrc} alt={`${name} logo`} className={className} />
    </span>
  );
}

/** Page-level letterhead that only appears when a portal page is printed / saved as PDF (the portal
 * sidebar and header are hidden in print, so this is what carries the college identity on paper). */
export function PrintLetterhead() {
  const { name, logoSrc } = useBrand();
  return (
    <div className="mb-6 hidden items-center gap-4 border-b-2 border-navy pb-4 print:flex">
      <img src={logoSrc} alt={`${name} logo`} className="h-16 w-auto" />
      <p className="font-display text-lg font-semibold uppercase tracking-wide text-navy-dark">
        {name}
      </p>
    </div>
  );
}

/** Letterhead for on-screen official documents (letters, receipts, transcripts, admit cards). It is
 * also what prints, so a saved-as-PDF copy carries the college's identity. */
export function DocLetterhead({ title }: { title?: string }) {
  const { name, logoSrc } = useBrand();
  return (
    <div className="mb-3 flex items-center gap-3 border-b-2 border-navy pb-3 print:hidden">
      <img src={logoSrc} alt={`${name} logo`} className="h-12 w-auto" />
      <div>
        <p className="font-display text-sm font-semibold uppercase tracking-wide text-navy-dark">
          {name}
        </p>
        {title && <p className="text-xs text-ink/55">{title}</p>}
      </div>
    </div>
  );
}
