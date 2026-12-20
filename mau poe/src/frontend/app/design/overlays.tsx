import { useRef } from "react";
import { createPortal } from "react-dom";
import { cx } from "./cx";
import { Icon } from "./icons";
import { useLabels } from "./provider";
import { useStableId, useFocusTrap, useScrollLock, useEscape } from "./hooks";
import { Button, IconButton } from "./actions";

interface LayerProps {
  open: boolean;
  onClose: () => void;
  /** Visible title. Becomes the accessible name. */
  title: string;
  children?: any;
  footer?: any;
  /** Close when the backdrop is clicked. Off for destructive confirmations. */
  dismissOnBackdrop?: boolean;
  /** Element to focus on open. Default: the first focusable element. */
  initialFocus?: () => HTMLElement | null | undefined;
  className?: string;
}

/* ------------------------------ Dialog ------------------------------ */
export interface DialogProps extends LayerProps {
  description?: string;
  size?: "sm" | "md" | "lg";
  tone?: "default" | "destructive";
}
/** Modal dialog (APG): traps focus, closes on Escape, returns focus to the opener, locks page scroll. Never use window.confirm. */
export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = "md",
  tone = "default",
  dismissOnBackdrop = true,
  initialFocus,
  className,
}: DialogProps) {
  const labels = useLabels();
  const id = useStableId("dlg");
  const ref = useRef<HTMLDivElement | null>(null);
  useFocusTrap(ref, open, { initialFocus });
  useScrollLock(open);
  useEscape(open, (e) => {
    e.stopPropagation();
    onClose();
  });
  if (!open) return null;
  return createPortal(
    <div
      className="poe-overlay"
      onMouseDown={(e: any) => {
        if (dismissOnBackdrop && e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={ref}
        role={tone === "destructive" ? "alertdialog" : "dialog"}
        aria-modal="true"
        aria-labelledby={`${id}-t`}
        aria-describedby={description ? `${id}-d` : undefined}
        tabIndex={-1}
        className={cx(
          "poe-dialog",
          `poe-dialog--${size}`,
          tone === "destructive" && "is-destructive",
          className,
        )}
      >
        <header className="poe-dialog__header">
          {tone === "destructive" ? (
            <span className="poe-dialog__icon">
              <Icon name="warning" size={22} />
            </span>
          ) : null}
          <h2 id={`${id}-t`} className="poe-dialog__title">
            {title}
          </h2>
          <IconButton icon="x" label={labels.close} variant="tertiary" size="S" onClick={onClose} />
        </header>
        <div className="poe-dialog__body">
          {description ? (
            <p id={`${id}-d`} className="poe-dialog__desc">
              {description}
            </p>
          ) : null}
          {children}
        </div>
        {footer ? <footer className="poe-dialog__footer">{footer}</footer> : null}
      </div>
    </div>,
    document.body,
  );
}

export interface ConfirmDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  /** State the consequence first: what will happen and what cannot be undone. */
  consequence: string;
  /** The verb and object on the confirm button ("Withdraw submission"), never "OK". */
  confirmLabel: string;
  cancelLabel?: string;
  destructive?: boolean;
  loading?: boolean;
  children?: any;
}
/** Confirmation that says what will happen. The cancel button receives focus first when the action is destructive. */
export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  consequence,
  confirmLabel,
  cancelLabel,
  destructive,
  loading,
  children,
}: ConfirmDialogProps) {
  const labels = useLabels();
  const cancel = useRef<HTMLElement | null>(null);
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      description={consequence}
      size="sm"
      tone={destructive ? "destructive" : "default"}
      dismissOnBackdrop={!destructive}
      initialFocus={destructive ? () => cancel.current : undefined}
      footer={
        <>
          <Button
            ref={(el: any) => {
              cancel.current = el;
            }}
            variant="secondary"
            onClick={onClose}
          >
            {cancelLabel ?? labels.cancel}
          </Button>
          <Button
            variant={destructive ? "destructive" : "primary"}
            onClick={onConfirm}
            loading={loading}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      {children}
    </Dialog>
  );
}

/* ------------------------------ Side sheet ------------------------------ */
export interface SideSheetProps extends LayerProps {
  description?: string;
  width?: "md" | "lg";
}
/** A panel from the right on desktop and a bottom sheet on phones. Opened from tables so the person keeps their place. */
export function SideSheet({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  width = "md",
  dismissOnBackdrop = true,
  initialFocus,
  className,
}: SideSheetProps) {
  const labels = useLabels();
  const id = useStableId("sheet");
  const ref = useRef<HTMLDivElement | null>(null);
  useFocusTrap(ref, open, { initialFocus });
  useScrollLock(open);
  useEscape(open, (e) => {
    e.stopPropagation();
    onClose();
  });
  if (!open) return null;
  return createPortal(
    <div
      className="poe-overlay poe-overlay--sheet"
      onMouseDown={(e: any) => {
        if (dismissOnBackdrop && e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-t`}
        aria-describedby={description ? `${id}-d` : undefined}
        tabIndex={-1}
        className={cx("poe-sheet", `poe-sheet--${width}`, className)}
      >
        <span className="poe-sheet__grab" aria-hidden="true" />
        <header className="poe-sheet__header">
          <div>
            <h2 id={`${id}-t`} className="poe-sheet__title">
              {title}
            </h2>
            {description ? (
              <p id={`${id}-d`} className="poe-sheet__desc">
                {description}
              </p>
            ) : null}
          </div>
          <IconButton icon="x" label={labels.close} variant="tertiary" size="S" onClick={onClose} />
        </header>
        <div className="poe-sheet__body">{children}</div>
        {footer ? <footer className="poe-sheet__footer">{footer}</footer> : null}
      </div>
    </div>,
    document.body,
  );
}
