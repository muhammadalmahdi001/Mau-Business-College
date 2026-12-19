import { ReactNode, useState } from "react";
import { PHOTO_SLOTS, PhotoSlot } from "../lib/photos";

type Tone = "none" | "left" | "bottom" | "full";
const TONES: Record<Tone, string> = {
  none: "",
  left: "bg-gradient-to-r from-navy-dark/90 via-navy-dark/60 to-navy-dark/10",
  bottom: "bg-gradient-to-t from-navy-dark/85 via-navy-dark/25 to-transparent",
  full: "bg-navy-dark/60",
};

/**
 * A photograph that fills its box (object-cover) with optional text laid over it.
 * Tries the Unsplash photo, then the local copy; if both fail, the brand-colour panel shows instead of a broken-image icon.
 */
export function Photo({
  slot,
  className = "",
  tone = "none",
  children,
  eager = false,
  decorative = false,
}: {
  slot: PhotoSlot;
  className?: string;
  tone?: Tone;
  children?: ReactNode;
  eager?: boolean;
  decorative?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const [useLocal, setUseLocal] = useState(false);
  const p = PHOTO_SLOTS[slot];
  const src = p.remote && !useLocal ? p.remote : p.src;
  return (
    <div
      className={`relative isolate overflow-hidden bg-gradient-to-br from-navy to-forest-dark ${className}`}
    >
      {!failed && (
        <img
          src={src}
          alt={decorative || children ? "" : p.alt}
          loading={eager ? "eager" : "lazy"}
          decoding="async"
          onError={() => (p.remote && !useLocal ? setUseLocal(true) : setFailed(true))}
          style={{ objectPosition: p.position ?? "center" }}
          className="absolute inset-0 -z-10 h-full w-full object-cover"
        />
      )}
      {tone !== "none" && <div className={`absolute inset-0 -z-10 ${TONES[tone]}`} aria-hidden />}
      {children}
    </div>
  );
}

/** Page header used on the inner public pages: a photo band with the page title over it. */
export function PageBanner({
  slot,
  kicker,
  title,
  intro,
}: {
  slot: PhotoSlot;
  kicker?: string;
  title: string;
  intro?: string;
}) {
  return (
    <Photo slot={slot} tone="left" eager className="text-white">
      <div className="container-page py-16 sm:py-24">
        {kicker && <p className="kicker text-gold-light">{kicker}</p>}
        <h1 className="mt-3 max-w-[24ch] font-display text-4xl font-medium !text-white sm:text-5xl">
          {title}
        </h1>
        {intro && <p className="mt-5 max-w-prose text-lg text-white/85">{intro}</p>}
      </div>
    </Photo>
  );
}
