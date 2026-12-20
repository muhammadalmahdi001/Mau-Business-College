import { forwardRef, useEffect, useRef, useState } from "react";
import { cx } from "./cx";
import { Icon, type IconName } from "./icons";
import { useLabels } from "./provider";
import { useStableId } from "./hooks";
import { Popover } from "./popover";
import { Tooltip } from "./tooltip";

export type ButtonVariant =
  | "primary"
  | "secondary"
  | "tertiary"
  | "destructive"
  | "destructive-outline";
export type ButtonSize = "S" | "M" | "L";

export interface ButtonProps {
  /** primary: the ONE filled button per screen. secondary: supporting. tertiary: text. destructive*: removes or cannot be undone. */
  variant?: ButtonVariant;
  /** S = 32 px, M = 40 px (default), L = 48 px. On touch screens the control grows to at least 44 px. */
  size?: ButtonSize;
  /** Label: a verb and an object, sentence case ("Submit portfolio"). */
  children?: any;
  leadingIcon?: IconName;
  trailingIcon?: IconName;
  /** Replaces the label with a spinner. The button keeps its width. */
  loading?: boolean;
  /** Spoken while loading. */
  loadingLabel?: string;
  disabled?: boolean;
  /** Why the button is unavailable. Shown below on focus and announced to screen readers. */
  disabledReason?: string;
  /** Render as a link (navigates) instead of a button. */
  href?: string;
  /** Render a different element/component, e.g. a router link. */
  as?: any;
  fullWidth?: boolean;
  type?: "button" | "submit" | "reset";
  className?: string;
  onClick?: (e: any) => void;
  [key: string]: any;
}

/** The one button. Use `variant="primary"` once per view. */
export const Button = forwardRef<HTMLElement, ButtonProps>(function Button(
  {
    variant = "secondary",
    size = "M",
    children,
    leadingIcon,
    trailingIcon,
    loading,
    loadingLabel,
    disabled,
    disabledReason,
    href,
    as,
    fullWidth,
    type = "button",
    className,
    onClick,
    ...rest
  }: ButtonProps,
  ref: any,
) {
  const labels = useLabels();
  const reasonId = useStableId("why");
  const blocked = disabled || loading;
  const Comp: any = as ?? (href ? "a" : "button");
  const isNative = Comp === "button";
  const cls = cx(
    "poe-btn",
    `poe-btn--${variant}`,
    `poe-btn--${size}`,
    fullWidth && "poe-btn--block",
    loading && "is-loading",
    disabled && "is-disabled",
    className,
  );
  const props: any = {
    ref,
    className: cls,
    ...rest,
    onClick: (e: any) => {
      if (blocked) {
        e.preventDefault();
        return;
      }
      onClick?.(e);
    },
  };
  if (isNative) {
    props.type = type;
    if (disabled && !disabledReason) props.disabled = true;
    props["aria-disabled"] = blocked && (disabledReason || loading) ? true : undefined;
  } else {
    props.href = href;
    if (blocked) {
      props["aria-disabled"] = true;
      props.tabIndex = -1;
    }
  }
  if (disabledReason && disabled)
    props["aria-describedby"] = [rest["aria-describedby"], reasonId].filter(Boolean).join(" ");
  if (loading) props["aria-busy"] = true;
  return (
    <>
      <Comp {...props}>
        <span className="poe-btn__content">
          {leadingIcon ? <Icon name={leadingIcon} size={size === "S" ? 16 : 18} /> : null}
          {children != null ? <span className="poe-btn__label">{children}</span> : null}
          {trailingIcon ? <Icon name={trailingIcon} size={size === "S" ? 16 : 18} /> : null}
        </span>
        {loading ? (
          <span className="poe-btn__spinner" role="status">
            <span className="poe-spinner" aria-hidden="true" />
            <span className="poe-sr-only">{loadingLabel ?? labels.loading}</span>
          </span>
        ) : null}
      </Comp>
      {disabled && disabledReason ? (
        <span id={reasonId} className="poe-btn__reason poe-sr-only">
          {disabledReason}
        </span>
      ) : null}
    </>
  );
});

export interface IconButtonProps {
  icon: IconName;
  /** Required accessible name. Also shown as the tooltip. */
  label: string;
  variant?: "secondary" | "tertiary" | "destructive-outline" | "primary";
  size?: "S" | "M";
  disabled?: boolean;
  loading?: boolean;
  href?: string;
  as?: any;
  pressed?: boolean;
  className?: string;
  onClick?: (e: any) => void;
  /** Hide the tooltip (when a visible label sits next to the icon). */
  noTooltip?: boolean;
  [key: string]: any;
}
/** A 40-px square icon button. The label is mandatory: it is the accessible name and the tooltip. */
export const IconButton = forwardRef<HTMLElement, IconButtonProps>(function IconButton(
  {
    icon,
    label,
    variant = "secondary",
    size = "M",
    disabled,
    loading,
    href,
    as,
    pressed,
    className,
    onClick,
    noTooltip,
    ...rest
  }: IconButtonProps,
  ref: any,
) {
  const Comp: any = as ?? (href ? "a" : "button");
  const btn = (
    <Comp
      ref={ref}
      className={cx(
        "poe-btn",
        "poe-btn--icon",
        `poe-btn--${variant}`,
        `poe-btn--${size}`,
        loading && "is-loading",
        className,
      )}
      {...(Comp === "button" ? { type: "button", disabled } : { href })}
      aria-label={label}
      aria-pressed={pressed}
      aria-busy={loading || undefined}
      onClick={(e: any) => {
        if (disabled || loading) {
          e.preventDefault();
          return;
        }
        onClick?.(e);
      }}
      {...rest}
    >
      {loading ? (
        <span className="poe-spinner" aria-hidden="true" />
      ) : (
        <Icon name={icon} size={size === "S" ? 16 : 20} />
      )}
    </Comp>
  );
  return noTooltip ? btn : <Tooltip text={label}>{btn}</Tooltip>;
});

export interface TextLinkProps {
  href?: string;
  as?: any;
  children?: any;
  external?: boolean;
  className?: string;
  onClick?: (e: any) => void;
  [key: string]: any;
}
/** An in-line link with an underline. For actions with a verb use Button variant="tertiary". */
export function TextLink({ href, as, children, external, className, ...rest }: TextLinkProps) {
  const Comp: any = as ?? (href || external ? "a" : "button");
  return (
    <Comp
      className={cx("poe-link", className)}
      {...(Comp === "button" ? { type: "button" } : { href })}
      {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
      {...rest}
    >
      {children}
      {external ? <Icon name="external" size={14} /> : null}
    </Comp>
  );
}
/** Alias kept for readability where a link looks like a button label. */
export const LinkButton = TextLink;

/* ------------------------------ Menu (APG menu button) ------------------------------ */
export interface MenuItem {
  id: string;
  label: string;
  icon?: IconName;
  onSelect?: () => void;
  href?: string;
  /** Red text. Use together with a confirm Dialog. */
  destructive?: boolean;
  disabled?: boolean;
  /** Draw a divider above this item. */
  separated?: boolean;
}
export interface MenuProps {
  items: MenuItem[];
  /** Accessible name of the menu and of the default icon trigger. */
  label?: string;
  /** Custom trigger content. When given the trigger is a text button with a caret. */
  children?: any;
  triggerVariant?: ButtonVariant;
  triggerSize?: ButtonSize;
  triggerIcon?: IconName;
  align?: "start" | "end";
  disabled?: boolean;
  className?: string;
}
export function Menu({
  items,
  label,
  children,
  triggerVariant = "secondary",
  triggerSize = "M",
  triggerIcon = "more-horizontal",
  align = "end",
  disabled,
  className,
}: MenuProps) {
  const labels = useLabels();
  const name = label ?? labels.moreActions;
  const [open, setOpen] = useState(false);
  const [focusAt, setFocusAt] = useState<"first" | "last">("first");
  const anchor = useRef<HTMLElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const id = useStableId("menu");
  const typed = useRef({ s: "", t: 0 });
  const enabled = items.filter((i) => !i.disabled);

  useEffect(() => {
    if (!open) return;
    const t = window.setTimeout(() => {
      const els = listRef.current?.querySelectorAll<HTMLElement>(
        '[role="menuitem"]:not([aria-disabled="true"])',
      );
      if (!els?.length) return;
      (focusAt === "last" ? els[els.length - 1] : els[0]).focus();
    }, 0);
    return () => window.clearTimeout(t);
  }, [open, focusAt]);

  const close = (restore = true) => {
    setOpen(false);
    if (restore) window.setTimeout(() => anchor.current?.focus(), 0);
  };
  const openWith = (at: "first" | "last") => {
    setFocusAt(at);
    setOpen(true);
  };
  const onTriggerKey = (e: KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      openWith("first");
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      openWith("last");
    }
  };
  const onListKey = (e: KeyboardEvent) => {
    const els = Array.from(
      listRef.current?.querySelectorAll<HTMLElement>(
        '[role="menuitem"]:not([aria-disabled="true"])',
      ) ?? [],
    );
    const i = els.indexOf(document.activeElement as HTMLElement);
    if (e.key === "ArrowDown") {
      e.preventDefault();
      els[(i + 1) % els.length]?.focus();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      els[(i - 1 + els.length) % els.length]?.focus();
    } else if (e.key === "Home") {
      e.preventDefault();
      els[0]?.focus();
    } else if (e.key === "End") {
      e.preventDefault();
      els[els.length - 1]?.focus();
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (e.key === "Tab") {
      close(false);
    } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) {
      const now = Date.now();
      typed.current.s =
        now - typed.current.t > 700 ? e.key.toLowerCase() : typed.current.s + e.key.toLowerCase();
      typed.current.t = now;
      const hit = els.find((el) =>
        el.textContent?.trim().toLowerCase().startsWith(typed.current.s),
      );
      hit?.focus();
    }
  };
  const select = (it: MenuItem) => {
    if (it.disabled) return;
    close();
    it.onSelect?.();
  };
  const trigProps = {
    "aria-haspopup": "menu" as const,
    "aria-expanded": open,
    "aria-controls": open ? id : undefined,
    onKeyDown: onTriggerKey,
    disabled,
  };

  return (
    <span className={cx("poe-menu", className)}>
      {children != null ? (
        <Button
          ref={(el: any) => {
            anchor.current = el;
          }}
          variant={triggerVariant}
          size={triggerSize}
          trailingIcon="chevron-down"
          onClick={() => (open ? close(false) : openWith("first"))}
          {...trigProps}
        >
          {children}
        </Button>
      ) : (
        <IconButton
          ref={(el: any) => {
            anchor.current = el;
          }}
          icon={triggerIcon}
          label={name}
          variant={triggerVariant === "primary" ? "primary" : "tertiary"}
          size={triggerSize === "S" ? "S" : "M"}
          onClick={() => (open ? close(false) : openWith("first"))}
          {...trigProps}
        />
      )}
      <Popover
        anchor={anchor}
        open={open}
        onClose={() => close(false)}
        align={align}
        className="poe-menu__popover"
      >
        <div
          ref={listRef}
          id={id}
          role="menu"
          aria-label={name}
          className="poe-menu__list"
          onKeyDown={onListKey as any}
        >
          {items.map((it) => {
            const Comp: any = it.href ? "a" : "button";
            return (
              <div role="none" key={it.id} className={cx(it.separated && "poe-menu__sep")}>
                <Comp
                  role="menuitem"
                  tabIndex={-1}
                  {...(it.href ? { href: it.href } : { type: "button" })}
                  aria-disabled={it.disabled || undefined}
                  className={cx("poe-menu__item", it.destructive && "is-destructive")}
                  onClick={() => select(it)}
                >
                  {it.icon ? (
                    <Icon name={it.icon} size={18} />
                  ) : (
                    <span className="poe-menu__noicon" />
                  )}
                  <span>{it.label}</span>
                </Comp>
              </div>
            );
          })}
          {!enabled.length && !items.length ? (
            <div className="poe-menu__empty">{labels.noOptions}</div>
          ) : null}
        </div>
      </Popover>
    </span>
  );
}

/* ------------------------------ Split button ------------------------------ */
export interface SplitButtonProps {
  /** Label of the main action. */
  children: any;
  onClick: (e: any) => void;
  /** Related variants, shown in the caret menu. */
  items: MenuItem[];
  /** Accessible name of the caret button ("More ways to approve"). */
  menuLabel?: string;
  variant?: "primary" | "secondary";
  size?: ButtonSize;
  disabled?: boolean;
  loading?: boolean;
  leadingIcon?: IconName;
}
/** A main action with related variants: "Approve ▾". */
export function SplitButton({
  children,
  onClick,
  items,
  menuLabel,
  variant = "primary",
  size = "M",
  disabled,
  loading,
  leadingIcon,
}: SplitButtonProps) {
  const labels = useLabels();
  return (
    <span className={cx("poe-split", `poe-split--${variant}`)}>
      <Button
        variant={variant}
        size={size}
        onClick={onClick}
        disabled={disabled}
        loading={loading}
        leadingIcon={leadingIcon}
        className="poe-split__main"
      >
        {children}
      </Button>
      <Menu
        items={items}
        label={menuLabel ?? labels.moreActions}
        triggerIcon="chevron-down"
        triggerVariant={variant === "primary" ? "primary" : "secondary"}
        triggerSize={size === "S" ? "S" : "M"}
        disabled={disabled || loading}
        className="poe-split__menu"
      />
    </span>
  );
}

/* ------------------------------ Toolbar (roving tabindex) ------------------------------ */
export interface ToolbarProps {
  label: string;
  children?: any;
  className?: string;
  orientation?: "horizontal" | "vertical";
}
/** Groups related tools. Arrow keys move between the tools; Tab leaves the group. */
export function Toolbar({ label, children, className, orientation = "horizontal" }: ToolbarProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const items = () =>
    Array.from(
      ref.current?.querySelectorAll<HTMLElement>(
        'button:not([disabled]),a[href],[role="button"]',
      ) ?? [],
    );
  useEffect(() => {
    const els = items();
    els.forEach((el, i) => el.setAttribute("tabindex", i === 0 ? "0" : "-1"));
  });
  const onKey = (e: KeyboardEvent) => {
    const next = orientation === "vertical" ? "ArrowDown" : "ArrowRight";
    const prev = orientation === "vertical" ? "ArrowUp" : "ArrowLeft";
    const els = items();
    const i = els.indexOf(document.activeElement as HTMLElement);
    if (i < 0) return;
    let to = -1;
    if (e.key === next) to = (i + 1) % els.length;
    else if (e.key === prev) to = (i - 1 + els.length) % els.length;
    else if (e.key === "Home") to = 0;
    else if (e.key === "End") to = els.length - 1;
    if (to < 0) return;
    e.preventDefault();
    els.forEach((el, k) => el.setAttribute("tabindex", k === to ? "0" : "-1"));
    els[to].focus();
  };
  return (
    <div
      ref={ref}
      role="toolbar"
      aria-label={label}
      aria-orientation={orientation}
      className={cx("poe-toolbar", `poe-toolbar--${orientation}`, className)}
      onKeyDown={onKey as any}
    >
      {children}
    </div>
  );
}

/* ------------------------------ Floating capture button ------------------------------ */
export interface FloatingCaptureButtonProps {
  label?: string;
  href?: string;
  onClick?: (e: any) => void;
  as?: any;
  className?: string;
}
/** The large round camera button shown at bottom-right on phones. Hidden from 840 px up (the page header carries the action). */
export function FloatingCaptureButton({
  label,
  href,
  onClick,
  as,
  className,
}: FloatingCaptureButtonProps) {
  const labels = useLabels();
  const Comp: any = as ?? (href ? "a" : "button");
  return (
    <Comp
      className={cx("poe-fab", className)}
      {...(Comp === "button" ? { type: "button" } : { href })}
      onClick={onClick}
      aria-label={label ?? labels.addEvidence}
    >
      <Icon name="camera" size={26} />
    </Comp>
  );
}
