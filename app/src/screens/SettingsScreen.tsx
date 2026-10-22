import { useState } from "react";

import { BrowserTab } from "./settings/BrowserTab";
import { GeneralTab } from "./settings/GeneralTab";
import { PrivacyTab } from "./settings/PrivacyTab";
import type { SettingsProps } from "./settings/props";

/** The Settings tabs. Word lists come with #18, Licence with #179. */
type Tab = "general" | "browser" | "privacy";

/** The tabs, in order. */
const TABS: readonly { id: Tab; label: string }[] = [
  { id: "general", label: "General" },
  { id: "browser", label: "Browser" },
  { id: "privacy", label: "Privacy" },
];

/** Settings, in tabs. It shows what Rust sends and sends every change to Rust. */
export function SettingsScreen(props: SettingsProps) {
  const [tab, setTab] = useState<Tab>("general");
  return (
    <section className="settings">
      <h1 className="t-title">Settings</h1>
      <div className="tabs" role="tablist" aria-label="Settings sections">
        {TABS.map((t) => (
          <button
            className="tab"
            type="button"
            role="tab"
            key={t.id}
            aria-selected={t.id === tab}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" aria-label={TABS.find((t) => t.id === tab)?.label}>
        {tab === "general" && <GeneralTab {...props} />}
        {tab === "browser" && <BrowserTab choice={props.choice} onChoose={props.onChooseBrowser} />}
        {tab === "privacy" && <PrivacyTab choice={props.choice} />}
      </div>
    </section>
  );
}
