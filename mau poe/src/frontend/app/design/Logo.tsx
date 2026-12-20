import { LOGO_SRC } from "./brand-logo";
/** The MAU Business College mark. Replace the artwork with: node tools/set-logo.mjs <file> */
export type MarkVariant = "icon" | "on-green" | "one-colour" | "on-light";

export interface MarkProps {
  variant?: MarkVariant;
  size?: number;
  title?: string;
  className?: string;
}
/** size is the height of the drawn mark in px (minimum 24). The icon variant is a square of that size. */
export function Mark({ variant = "icon", size = 40, title, className }: MarkProps) {
  const s = Math.max(24, size);
  void variant;
  return (
    <img
      className={className}
      src={LOGO_SRC}
      height={s}
      style={{ height: s, width: "auto" }}
      alt={title ?? ""}
    />
  );
}

export interface LogoProps {
  /** lockup: mark + wordmark in Fraunces with optional institution line. compact: app-bar version in the UI font. */
  variant?: "lockup" | "compact";
  /** Product name. */
  name?: string;
  /** Institution line under the lockup, e.g. the college name. Shown in small caps tracking. */
  institution?: string;
  /** Show the compact name on two lines ("Portfolio / of Evidence") as in the app bar. */
  stacked?: boolean;
  size?: number;
  className?: string;
}
export function Logo({
  variant = "compact",
  name = "Portfolio of Evidence",
  institution,
  stacked = true,
  size,
  className,
}: LogoProps) {
  if (variant === "lockup") {
    return (
      <span className={`poe-logo poe-logo--lockup ${className ?? ""}`}>
        <Mark variant="icon" size={size ?? 56} />
        <span className="poe-logo__text">
          <span className="poe-logo__name poe-display">{name}</span>
          {institution ? <span className="poe-logo__inst">[ {institution} ]</span> : null}
        </span>
      </span>
    );
  }
  const words = name.split(" ");
  const half = Math.ceil(words.length / 2);
  return (
    <span className={`poe-logo poe-logo--compact ${className ?? ""}`}>
      <Mark variant="icon" size={size ?? 40} />
      <span className="poe-logo__name">
        {stacked ? (
          <>
            <span>{words.slice(0, half).join(" ")}</span>
            <span>{words.slice(half).join(" ")}</span>
          </>
        ) : (
          name
        )}
      </span>
    </span>
  );
}
