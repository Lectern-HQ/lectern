import type { Drops } from "../hooks/useDrops";
import { sentence } from "../job/messages";
import { CookiesGuide } from "./CookiesGuide";

/** What the main screen says about dropping a cookies.txt: where to drop while a file is
 *  dragged over the window, why Rust refused a drop, and how to export one. */
export function DropNotes({ drops }: { drops?: Drops }) {
  return (
    <>
      {drops?.hovering && (
        <div className="drop-overlay" aria-live="polite">
          Drop your cookies.txt to log in with it
        </div>
      )}
      {drops?.refused && (
        <p className="t-cap drop-problem" role="alert">
          {sentence(drops.refused)}
        </p>
      )}
      <CookiesGuide />
    </>
  );
}
