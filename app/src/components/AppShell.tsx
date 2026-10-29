import type { ReactNode } from "react";

import { Icon, type IconName } from "./Icons";

/** The screens the sidebar leads to. Plans is also reached from the licence lines. */
export type View = "transcribe" | "history" | "plans" | "settings";

/** The sidebar's entries, in order. */
const ENTRIES: readonly { view: View; label: string; icon: IconName }[] = [
  { view: "transcribe", label: "Transcribe", icon: "transcribe" },
  { view: "history", label: "History", icon: "clock" },
  { view: "plans", label: "Plans", icon: "plans" },
  { view: "settings", label: "Settings", icon: "settings" },
];

/** Props of {@link AppShell}. */
interface Props {
  /** The main area. */
  children: ReactNode;
  /** The screen shown; Transcribe if not given. */
  view?: View;
  /** Called with the screen the user picks; without it, only Transcribe is listed. */
  onNavigate?: (view: View) => void;
  /** Leaves Plans out, for a Lifetime licence that has nothing left to buy. */
  withoutPlans?: boolean;
}

/** The window's frame: the sidebar and the main area. */
export function AppShell({ children, view = "transcribe", onNavigate, withoutPlans }: Props) {
  const listed = withoutPlans ? ENTRIES.filter((e) => e.view !== "plans") : ENTRIES;
  const entries = onNavigate ? listed : listed.filter((e) => e.view === "transcribe");
  return (
    <div className="app">
      <nav className="side" aria-label="Main">
        {entries.map((entry) => (
          <button
            className="nav"
            type="button"
            key={entry.view}
            aria-current={entry.view === view ? "page" : undefined}
            onClick={() => onNavigate?.(entry.view)}
          >
            <Icon name={entry.icon} />
            {entry.label}
          </button>
        ))}
      </nav>
      <main className="main">{children}</main>
    </div>
  );
}
