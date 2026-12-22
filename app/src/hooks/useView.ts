import { useState } from "react";

import type { Transcript } from "../api/tauri";

/** The pages of the window once it is set up. */
export type View = "home" | "history" | "transcript" | "settings" | "privacy" | "plans";

/** A group of Settings that other pages lead to. */
export type SettingsGroupId = "logins" | "plan";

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
  /** The group Settings opens at; none for its top. */
  settingsGroup?: SettingsGroupId;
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
  /** Shows Settings from its top. */
  openSettings: () => void;
  /** Shows Settings at its logins, to choose another browser. */
  openBrowserSettings: () => void;
  /** Shows Settings at the plan and its key. */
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
  const [settingsGroup, setSettingsGroup] = useState<SettingsGroupId>();
  const [transcript, setTranscript] = useState<Transcript>();
  const open = (view: View) => setTrail((now) => goTo(now, view));
  const settings = (group?: SettingsGroupId) => {
    setSettingsGroup(group);
    open("settings");
  };
  return {
    view: trail[trail.length - 1],
    settingsGroup,
    transcript,
    backLabel: LABELS[trail[trail.length - 2] ?? "home"],
    back: () => setTrail((now) => (now.length > 1 ? now.slice(0, -1) : now)),
    home: () => open("home"),
    openHistory: () => open("history"),
    openTranscript: (next) => {
      setTranscript(next);
      open("transcript");
    },
    openSettings: () => settings(),
    openBrowserSettings: () => settings("logins"),
    openLicenceSettings: () => settings("plan"),
    openPrivacy: () => open("privacy"),
    openPlans: () => open("plans"),
  };
}
