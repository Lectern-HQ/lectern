import { useState } from "react";

import type { BrowserChoice } from "../api/tauri";
import { AccessScreen } from "./AccessScreen";
import { BrowserScreen } from "./BrowserScreen";
import { WelcomeScreen } from "./WelcomeScreen";

/** Props of {@link FirstRunScreen}. */
interface Props {
  /** The installed browsers and the best guess. */
  choice: BrowserChoice;
  /** Saves the chosen browser. */
  onChoose: (id: string) => Promise<void>;
  /** Called when the first run is over; the speech model screen follows if it is missing. */
  onDone: () => void;
}

/** The first run before the speech model: welcome, the browser, and what macOS will ask. */
export function FirstRunScreen({ choice, onChoose, onDone }: Props) {
  const [step, setStep] = useState<"welcome" | "browser" | "access">("welcome");
  const [picked, setPicked] = useState<string>();
  const browser = choice.browsers.find((b) => b.id === picked);

  if (step === "welcome") return <WelcomeScreen onStart={() => setStep("browser")} />;
  if (step === "access" && browser) {
    return <AccessScreen browser={browser} onContinue={onDone} onBack={() => setStep("browser")} />;
  }
  return (
    <BrowserScreen
      choice={{ ...choice, chosen: picked ?? choice.chosen }}
      onBack={() => setStep("welcome")}
      onChoose={(id) => {
        setPicked(id);
        const needs = choice.browsers.find((b) => b.id === id)?.needs;
        void onChoose(id).then(() => (needs === "nothing" ? onDone() : setStep("access")));
      }}
    />
  );
}
