import { useState } from "react";

import { BrowserTab } from "./settings/BrowserTab";
import { GeneralTab } from "./settings/GeneralTab";
import { LicenceTab } from "./settings/LicenceTab";
import { PrivacyTab } from "./settings/PrivacyTab";
import type { SettingsProps, SettingsTab } from "./settings/props";

/** The tabs, in order. */
const TABS: readonly { id: SettingsTab; label: string }[] = [
  { id: "general", label: "General" },
  { id: "browser", label: "Browser" },
  { id: "licence", label: "Licence" },
  { id: "privacy", label: "Privacy" },
];

/** Settings, in tabs. It shows what Rust sends and sends every change to Rust. */
export function SettingsScreen(props: SettingsProps) {
  const [tab, setTab] = useState<SettingsTab>(props.initialTab ?? "general");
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
        {tab === "licence" && <LicenceTab licence={props.licence} onSeePlans={props.onSeePlans} />}
        {tab === "privacy" && <PrivacyTab choice={props.choice} logInInside={props.general?.logInInside === true} />}
      </div>
    </section>
  );
}
