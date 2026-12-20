import { cloneElement, isValidElement, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useStableId } from "./hooks";

export interface TooltipProps {
  /** Short text shown on hover and keyboard focus. Also gives the child its description. */
  text: string;
  /** A single focusable element. It receives aria-describedby and the hover/focus handlers. */
  children: any;
  placement?: "top" | "bottom";
  delay?: number;
}

/** APG tooltip: appears on hover and on focus, dismisses with Escape, never holds focus. */
export function Tooltip({ text, children, placement = "top", delay = 400 }: TooltipProps) {
  const id = useStableId("tip");
  const wrap = useRef<HTMLSpanElement | null>(null);
  const [show, setShow] = useState(false);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const timer = useRef<number | undefined>(undefined);

  const open = (immediate: boolean) => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setShow(true), immediate ? 0 : delay);
  };
  const close = () => {
    window.clearTimeout(timer.current);
    setShow(false);
  };

  useEffect(() => {
    if (!show) return;
    const r = wrap.current?.getBoundingClientRect();
    if (!r) return;
    setPos({ x: r.left + r.width / 2, y: placement === "top" ? r.top : r.bottom });
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [show, placement]);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  return (
    <span
      className="poe-tooltip-wrap"
      ref={wrap}
      onMouseEnter={() => open(false)}
      onMouseLeave={close}
      onFocusCapture={() => open(true)}
      onBlurCapture={close}
    >
      {cloneWithDescribedBy(children, show ? id : undefined)}
      {show && pos
        ? createPortal(
            <span
              role="tooltip"
              id={id}
              className={`poe-tooltip poe-tooltip--${placement}`}
              style={{ left: pos.x, top: pos.y }}
            >
              {text}
            </span>,
            document.body,
          )
        : null}
    </span>
  );
}
function cloneWithDescribedBy(child: any, id?: string) {
  if (!isValidElement(child)) return child;
  const existing = (child as any).props["aria-describedby"];
  return cloneElement(child, {
    "aria-describedby": [existing, id].filter(Boolean).join(" ") || undefined,
  });
}
