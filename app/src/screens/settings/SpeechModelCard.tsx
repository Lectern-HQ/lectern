import { Icon } from "../../components/Icons";
import { modelLanguages } from "../../job/languages";
import { computerName } from "../../job/platform";
import { formatBytes } from "../../job/units";

/** The installed speech model: its languages, and its size once Rust has said. */
export function SpeechModelCard({ bytes }: { bytes?: number }) {
  const size = bytes ? ` ${formatBytes(bytes)},` : "";
  return (
    <section className="card settings-card" aria-label="Speech model">
      <div className="between">
        <h2 className="settings-h">Speech model</h2>
        <span className="chip chip-accent">
          <Icon name="check" small />
          Installed
        </span>
      </div>
      <p className="t-cap">
        {modelLanguages().join(", ")}.{size} saved on this {computerName()} only.
      </p>
    </section>
  );
}
