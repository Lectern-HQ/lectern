import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";

/** One line of a {@link Menu}. */
export interface MenuItem {
  /** The words on it. */
  label: string;
  /** A short word at the right, such as a file's extension. */
  hint?: string;
  /** Whether it deletes something, so it is red. */
  danger?: boolean;
  /** Called when the user picks it, once the menu has closed. */
  onSelect: () => void;
}

/** What the button that opens a menu must be given. */
export interface MenuButtonProps {
  /** Says a menu opens. */
  "aria-haspopup": "menu";
  /** Says whether it is open. */
  "aria-expanded": boolean;
  /** Opens or closes it. */
  onClick: () => void;
}

/** Props of {@link Menu}. */
interface Props {
  /** The menu's name for screen readers. */
  label: string;
  /** Its lines, in order. */
  items: readonly MenuItem[];
  /** Draws the button that opens it: spread the props on a `Button` or an `IconButton`. */
  button: (props: MenuButtonProps) => ReactNode;
}

/** A button and the menu it opens. The arrows, Home and End move in the menu; Escape, Tab, a
 *  click elsewhere or the button close it. */
export function Menu({ label, items, button }: Props) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  useOpenMenu(open, anchor, list, setOpen);
  const close = () => {
    setOpen(false);
    anchor.current?.querySelector<HTMLElement>("[aria-haspopup]")?.focus();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Tab") return setOpen(false);
    if (event.key === "Escape") return close();
    moveFocus(event, [...(list.current?.querySelectorAll("button") ?? [])]);
  };
  return (
    <div className="menu-anchor" ref={anchor}>
      {button({ "aria-haspopup": "menu", "aria-expanded": open, onClick: () => setOpen((was) => !was) })}
      {open && (
        <div
          className={items.some((item) => item.hint) ? "menu menu-hinted" : "menu"}
          role="menu"
          aria-label={label}
          ref={list}
          onKeyDown={onKeyDown}
        >
          {items.map((item) => (
            <button
              className={item.danger ? "menu-item menu-bad" : "menu-item"}
              type="button"
              role="menuitem"
              tabIndex={-1}
              key={item.label}
              onClick={() => {
                close();
                item.onSelect();
              }}
            >
              <span>{item.label}</span>
              {item.hint && <span className="menu-hint">{item.hint}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** While the menu is open: shows it whole, focuses its first line, and closes it on a press
 *  outside `anchor`. */
function useOpenMenu(
  open: boolean,
  anchor: RefObject<HTMLElement | null>,
  list: RefObject<HTMLElement | null>,
  setOpen: (open: boolean) => void,
) {
  useEffect(() => {
    if (!open) return;
    // jsdom has no scrollIntoView.
    list.current?.scrollIntoView?.({ block: "nearest" });
    list.current?.querySelector("button")?.focus({ preventScroll: true });
    const onPress = (event: PointerEvent) => {
      if (!anchor.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPress);
    return () => document.removeEventListener("pointerdown", onPress);
  }, [open, anchor, list, setOpen]);
}

/** Moves the focus among `lines` for an arrow, Home or End, going round at the ends. */
function moveFocus(event: KeyboardEvent, lines: HTMLElement[]) {
  const at = lines.findIndex((line) => line === document.activeElement);
  const to: Partial<Record<string, number>> = {
    ArrowDown: (at + 1) % lines.length,
    ArrowUp: (at <= 0 ? lines.length : at) - 1,
    Home: 0,
    End: lines.length - 1,
  };
  const next = to[event.key];
  if (next === undefined) return;
  event.preventDefault();
  lines[next].focus();
}
