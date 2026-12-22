import { useState } from "react";

import type { Transcript } from "../api/tauri";
import type { SettingsTab } from "../screens/settings/props";

/** The pages of the window once it is set up. */
export type View = "home" | "history" | "transcript" | "settings" | "privacy" | "plans";

/** How the way back to each page is named in the header. */
const LABELS: Readonly<Record<View, string>> = {
  home: "Lectures",
  history: "History",
  transcript: "Transcript",
  settings: "Settings",
  privacy: "Privacy",
  plans: "Plans",
};

/** Which page the window shows, and the ways to the others. */
export interface ViewState {
  /** The page shown. */
  view: View;
  /** The tab Settings shows, kept while the user is on a page opened from it. */
  settingsTab: SettingsTab;
  /** Shows another tab of Settings. */
  showSettingsTab: (tab: SettingsTab) => void;
  /** The transcript the transcript page shows. */
  transcript?: Transcript;
  /** The page `back` leads to, as the header names it. */
  backLabel: string;
  /** Goes back to the page the user came from. */
  back: () => void;
  /** Shows the home page. */
  home: () => void;
  /** Shows the History page. */
  openHistory: () => void;
  /** Shows `transcript`. */
  openTranscript: (transcript: Transcript) => void;
  /** Shows Settings on its first tab. */
  openSettings: () => void;
  /** Shows Settings on its Browser tab, to choose another browser. */
  openBrowserSettings: () => void;
  /** Shows Settings on its Licence tab, to enter a key. */
  openLicenceSettings: () => void;
  /** Shows what Lectern reads and sends. */
  openPrivacy: () => void;
  /** Shows the plans. */
  openPlans: () => void;
}

/** `trail` once `view` shows: cut back to it if the user came through it, so two pages that
 *  lead to each other never pile up, else with it at the end. */
function goTo(trail: readonly View[], view: View): readonly View[] {
  const at = trail.indexOf(view);
  return at < 0 ? [...trail, view] : trail.slice(0, at + 1);
}

/** The page shown and the pages the user came through, from the home page on. */
export function useView(): ViewState {
  const [trail, setTrail] = useState<readonly View[]>(["home"]);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("general");
  const [transcript, setTranscript] = useState<Transcript>();
  const open = (view: View) => setTrail((now) => goTo(now, view));
  const settings = (tab: SettingsTab) => {
    setSettingsTab(tab);
    open("settings");
  };
  return {
    view: trail[trail.length - 1],
    settingsTab,
    showSettingsTab: setSettingsTab,
    transcript,
    backLabel: LABELS[trail[trail.length - 2] ?? "home"],
    back: () => setTrail((now) => (now.length > 1 ? now.slice(0, -1) : now)),
    home: () => open("home"),
    openHistory: () => open("history"),
    openTranscript: (next) => {
      setTranscript(next);
      open("transcript");
    },
    openSettings: () => settings("general"),
    openBrowserSettings: () => settings("browser"),
    openLicenceSettings: () => settings("licence"),
    openPrivacy: () => open("privacy"),
    openPlans: () => open("plans"),
  };
}
