import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { cx } from "./cx";

export interface PopoverProps {
  /** Element the popover hangs from. */
  anchor: { current: HTMLElement | null };
  open: boolean;
  onClose?: () => void;
  align?: "start" | "end";
  /** Make the popover at least as wide as the anchor. */
  matchWidth?: boolean;
  gap?: number;
  className?: string;
  id?: string;
  role?: string;
  "aria-label"?: string;
  "aria-labelledby"?: string;
  onKeyDown?: (e: KeyboardEvent) => void;
  children?: any;
  /** Elements that should not count as an outside click (default: the anchor). */
  innerRef?: { current: HTMLElement | null };
}

/** A positioned layer rendered in a portal: it flips above the anchor when there is no room below and follows scroll and resize. */
export function Popover({
  anchor,
  open,
  onClose,
  align = "start",
  matchWidth,
  gap = 6,
  className,
  id,
  role,
  children,
  onKeyDown,
  innerRef,
  ...aria
}: PopoverProps) {
  const own = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{
    top: number;
    left: number;
    minWidth?: number;
    up: boolean;
  } | null>(null);

  useLayoutEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }
    const place = () => {
      const a = anchor.current;
      const p = own.current;
      if (!a || !p) return;
      const r = a.getBoundingClientRect();
      const ph = p.offsetHeight;
      const pw = p.offsetWidth;
      const below = window.innerHeight - r.bottom;
      const up = below < ph + gap + 8 && r.top > below;
      let left = align === "end" ? r.right - pw : r.left;
      left = Math.max(8, Math.min(left, window.innerWidth - pw - 8));
      const top = up ? Math.max(8, r.top - ph - gap) : r.bottom + gap;
      setPos({ top, left, minWidth: matchWidth ? r.width : undefined, up });
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open, align, matchWidth, gap]);

  useEffect(() => {
    if (!open || !onClose) return;
    const down = (e: MouseEvent | TouchEvent) => {
      const t = e.target as Node;
      if (own.current?.contains(t) || anchor.current?.contains(t) || innerRef?.current?.contains(t))
        return;
      onClose();
    };
    document.addEventListener("mousedown", down);
    document.addEventListener("touchstart", down);
    return () => {
      document.removeEventListener("mousedown", down);
      document.removeEventListener("touchstart", down);
    };
  }, [open, onClose]);

  if (!open) return null;
  return createPortal(
    <div
      ref={own}
      id={id}
      role={role}
      className={cx("poe-popover", className, pos?.up && "is-up")}
      onKeyDown={onKeyDown as any}
      style={{
        position: "fixed",
        top: pos?.top ?? 0,
        left: pos?.left ?? 0,
        minWidth: pos?.minWidth,
        visibility: pos ? "visible" : "hidden",
      }}
      {...aria}
    >
      {children}
    </div>,
    document.body,
  );
}
