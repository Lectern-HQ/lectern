import { siteLogins, type BrowserChoice, type SiteLogins } from "../../api/tauri";
import { BrowserList } from "../../components/BrowserList";
import { useLoaded } from "../../hooks/useLoaded";
import { APP_NAME } from "../../job/messages";

/** The one thing this section loads; any stable value works as the key. */
const SITE_LOGINS = "siteLogins";

/** Props of {@link BrowserSection}. */
interface Props {
  /** The installed browsers and the chosen one, as Rust has them. */
  choice: BrowserChoice | null;
  /** Asks Rust to save `id` as the chosen browser. */
  onChoose: (id: string) => void;
}

/** The browser used for logins, with whether each has a login for the last site. */
export function BrowserSection({ choice, onChoose }: Props) {
  const logins = useLoaded(SITE_LOGINS, siteLogins);
  return (
    <section className="card settings-browsers">
      <h2 className="settings-h">Browser used for logins</h2>
      <p className="t-cap">
        {APP_NAME} reads the login for a lecture's site from this browser first.
        {logins?.site && ` Last site: ${logins.site}.`}
      </p>
      <BrowserList
        legend="Installed browsers"
        browsers={choice?.browsers ?? []}
        picked={choice?.chosen ?? ""}
        onPick={onChoose}
        noteFor={(id) => loginNote(logins, id)}
      />
    </section>
  );
}

/** Whether browser `id` has a login for the last site, once Rust has said; nothing before the first job. */
function loginNote(logins: SiteLogins | null | undefined, id: string): string | undefined {
  if (!logins?.site) return undefined;
  return logins.loggedIn.includes(id) ? `Login found for ${logins.site}` : `No login for ${logins.site}`;
}
