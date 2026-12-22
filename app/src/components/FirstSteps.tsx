import type { LicenceView } from "../api/tauri";
import { freeWelcome } from "../job/licence";

/** How a first transcript is made. */
const STEPS = [
  "Open the lecture in your browser.",
  "Copy its address from the bar at the top.",
  "Paste it above and press Transcribe.",
];

/** Under the empty link field before the first transcript: what to do, and what it costs. */
export function FirstSteps({ licence }: { licence?: LicenceView | null }) {
  return (
    <>
      <ol className="first-steps">
        {STEPS.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      <p className="first-note">{[licence && freeWelcome(licence), "Finished transcripts will appear here."].filter(Boolean).join(" ")}</p>
    </>
  );
}
