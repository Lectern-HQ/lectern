import { useEffect, useRef, type ReactNode } from "react";

import { Button } from "./Button";
import { Icon } from "./Icons";

/** The way back at the left of a page's header. */
export interface Back {
  /** The page it leads to, for example "Lectures". */
  label: string;
  /** Goes there. */
  onBack: () => void;
}

/** Props of {@link AppShell}. */
interface Props {
  /** The page under the header. */
  children: ReactNode;
  /** `page` (the default), `reading` for the wider transcript, or `first` for the first run,
   *  centred and without a header. */
  layout?: "page" | "reading" | "first";
  /** The way back; the home page has none. */
  back?: Back;
  /** The header's buttons at the right. */
  actions?: ReactNode;
}

/** The frame of every page: a header with the way back at the left and the page's actions at
 *  the right, over one column. The whole page scrolls in it, never the window. */
export function AppShell({ children, layout = "page", back, actions }: Props) {
  const main = useRef<HTMLElement>(null);
  // The button that led here is gone, so the keyboard goes on from the new page.
  useEffect(() => {
    if (document.activeElement === document.body) main.current?.focus({ preventScroll: true });
  }, []);
  return (
    <div className="app">
      {layout !== "first" && (
        <header className="head">
          <div className="head-actions">
            {back && (
              <Button tone="quiet" className="head-back" onClick={back.onBack}>
                <Icon name="back" />
                {back.label}
              </Button>
            )}
          </div>
          <div className="head-actions">{actions}</div>
        </header>
      )}
      <main className={layout === "page" ? "main" : `main main-${layout}`} ref={main} tabIndex={-1}>
        {children}
      </main>
    </div>
  );
}
