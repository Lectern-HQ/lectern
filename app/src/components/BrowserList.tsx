import type { BrowserOption } from "../api/tauri";
import { APP_NAME } from "../job/messages";
import { Icon } from "./Icons";

/** Props of {@link BrowserList}. */
interface Props {
  /** The label above the list. */
  legend: string;
  /** The installed browsers, in the catalog's order. */
  browsers: BrowserOption[];
  /** The selected browser's id, or an empty string for none. */
  picked: string;
  /** Called with a browser's id when the user selects it. */
  onPick: (id: string) => void;
  /** The best guess's id, marked with a chip; none in Settings. */
  guess?: string | null;
  /** A short line under each browser's name, for example whether it has a login. */
  noteFor?: (id: string) => string | undefined;
}

/** The installed browsers as one radio group, for the first run and Settings, or a note
 *  saying how to get one when none is installed. */
export function BrowserList({ legend, browsers, picked, onPick, guess, noteFor }: Props) {
  if (browsers.length === 0) return <NoBrowser />;
  return (
    <fieldset className="plain">
      <legend className="label">{legend}</legend>
      <div className="bl">
        {browsers.map((browser) => (
          <label className={`bi${browser.id === picked ? " on" : ""}`} key={browser.id}>
            <input
              type="radio"
              name="browser"
              value={browser.id}
              checked={browser.id === picked}
              onChange={() => onPick(browser.id)}
            />
            <span className="bi-name">
              {browser.name}
              {noteFor?.(browser.id) && <span className="t-cap bi-note">{noteFor(browser.id)}</span>}
            </span>
            {browser.id === guess && <span className="chip chip-accent">Best guess</span>}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** What the user sees with no supported browser installed: the reason and the way out. */
function NoBrowser() {
  return (
    <div className="card no-browser">
      <Icon name="info" />
      <div>
        <div className="strong">{APP_NAME} found no browser it can read on this computer</div>
        <p className="t-small text2">
          Install a browser such as Safari, Chrome or Firefox and log in to your lectures there. Then open{" "}
          {APP_NAME} again.
        </p>
      </div>
    </div>
  );
}
