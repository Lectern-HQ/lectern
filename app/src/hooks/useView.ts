import { useState } from "react";

import type { Transcript } from "../api/tauri";
import type { ListPlace } from "./useListPlace";

/** The pages of the window once it is set up. */
export type View = "home" | "transcript" | "settings" | "privacy" | "plans";

/** A group of Settings that other pages lead to. */
export type SettingsGroupId = "logins" | "plan" | "app";

/** How the way back to each page is named in the header. */
const LABELS: Readonly<Record<View, string>> = {
  home: "Lectures",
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
  /** Whether Plans opens at its key field, rather than at its top. */
  plansAtKey: boolean;
  /** The transcript the transcript page shows. */
  transcript?: Transcript;
  /** Where the list of lectures was left, if the user comes back from a transcript opened in it. */
  place?: ListPlace;
  /** The page `back` leads to, as the header names it. */
  backLabel: string;
  /** Goes back to the page the user came from. */
  back: () => void;
  /** Shows the home page. */
  home: () => void;
  /** Shows `transcript`, opened in the list of lectures at `place`, or elsewhere without one. */
  openTranscript: (transcript: Transcript, place?: ListPlace) => void;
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
  /** Shows the plans at the key field under them. */
  openKeyEntry: () => void;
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
  const [plansAtKey, setPlansAtKey] = useState(false);
  const [transcript, setTranscript] = useState<Transcript>();
  const [place, setPlace] = useState<ListPlace>();
  const open = (view: View, from?: ListPlace) => {
    if (view !== "home") setPlace(from);
    setTrail((now) => goTo(now, view));
  };
  const settings = (group?: SettingsGroupId) => {
    setSettingsGroup(group);
    open("settings");
  };
  const plans = (atKey: boolean) => {
    setPlansAtKey(atKey);
    // Plans opened from Settings leads back to the group it was opened from.
    setSettingsGroup("plan");
    open("plans");
  };
  return {
    view: trail[trail.length - 1],
    settingsGroup,
    plansAtKey,
    transcript,
    place,
    backLabel: LABELS[trail[trail.length - 2] ?? "home"],
    back: () => setTrail((now) => (now.length > 1 ? now.slice(0, -1) : now)),
    home: () => open("home"),
    openTranscript: (next, from) => {
      setTranscript(next);
      open("transcript", from);
    },
    openSettings: () => settings(),
    openBrowserSettings: () => settings("logins"),
    openLicenceSettings: () => settings("plan"),
    openPrivacy: () => {
      // Back leads to the App group, where its row is.
      setSettingsGroup("app");
      open("privacy");
    },
    openPlans: () => plans(false),
    openKeyEntry: () => plans(true),
  };
}
