import type { ReactNode } from "react";

import { Icon } from "./Icons";

/** The window's frame: the sidebar and the main area. History and Settings are added to
 *  the sidebar when those screens exist. */
export function AppShell({ children }: { children: ReactNode }) {
  return (
    <div className="app">
      <nav className="side" aria-label="Main">
        <button className="nav" type="button" aria-current="page">
          <Icon name="transcribe" />
          Transcribe
        </button>
      </nav>
      <main className="main">{children}</main>
    </div>
  );
}
