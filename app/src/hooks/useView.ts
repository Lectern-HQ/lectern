import { useState } from "react";

import type { View } from "../components/AppShell";
import type { SettingsTab } from "../screens/settings/props";

/** Which screen the window shows, and the Settings tab shown first. */
export interface ViewState {
  /** The screen shown. */
  view: View;
  /** The tab Settings opens on. */
  settingsTab: SettingsTab;
  /** Shows `view`; Settings opens on its first tab. */
  navigate: (view: View) => void;
  /** Shows Settings on its Browser tab, to choose another browser. */
  openBrowserSettings: () => void;
  /** Shows Settings on its Licence tab, to enter a key. */
  openLicenceSettings: () => void;
  /** Shows the Plans screen; Back returns to the screen shown now. */
  openPlans: () => void;
  /** Leaves the Plans screen for the screen it was opened from. */
  back: () => void;
}

/** The screen shown, from the sidebar or from a screen that sends the user to a setting. */
export function useView(): ViewState {
  const [view, setView] = useState<View>("transcribe");
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("general");
  const [from, setFrom] = useState<View>("transcribe");
  const settings = (tab: SettingsTab) => {
    setSettingsTab(tab);
    setView("settings");
  };
  return {
    view,
    settingsTab,
    navigate: (next) => {
      setSettingsTab("general");
      setView(next);
    },
    openBrowserSettings: () => settings("browser"),
    openLicenceSettings: () => settings("licence"),
    openPlans: () => {
      setFrom(view);
      setView("plans");
    },
    back: () => setView(from),
  };
}
