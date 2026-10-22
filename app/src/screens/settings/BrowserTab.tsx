import { siteLogins, type BrowserChoice, type SiteLogins } from "../../api/tauri";
import { BrowserList } from "../../components/BrowserList";
import { useLoaded } from "../../hooks/useLoaded";
import { SavedHere } from "./SavedHere";

/** The one thing this tab loads; any stable value works as the key. */
const SITE_LOGINS = "siteLogins";

/** Props of {@link BrowserTab}. */
interface Props {
  /** The installed browsers and the chosen one, as Rust has them. */
  choice: BrowserChoice | null;
  /** Asks Rust to save `id` as the chosen browser. */
  onChoose: (id: string) => void;
}

/** The browser used for logins, with whether each has a login for the last site. */
export function BrowserTab({ choice, onChoose }: Props) {
  const logins = useLoaded(SITE_LOGINS, siteLogins);
  return (
    <div className="settings-browsers">
      <div>
        <h2 className="settings-h">Browser used for logins</h2>
        {logins?.site && <p className="t-cap">Last site: {logins.site}</p>}
      </div>
      <BrowserList
        legend="Installed browsers"
        browsers={choice?.browsers ?? []}
        picked={choice?.chosen ?? ""}
        onPick={onChoose}
        noteFor={(id) => loginNote(logins, id)}
      />
      <SavedHere />
    </div>
  );
}

/** Whether browser `id` has a login for the last site, once Rust has said; nothing before the first job. */
function loginNote(logins: SiteLogins | null | undefined, id: string): string | undefined {
  if (!logins?.site) return undefined;
  return logins.loggedIn.includes(id) ? `Login found for ${logins.site}` : `No login for ${logins.site}`;
}
