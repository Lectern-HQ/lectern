import { useState } from "react";

import { signOutInside, siteLogins, type BrowserChoice, type BrowserOption, type SiteLogins } from "../../api/tauri";
import { Button } from "../../components/Button";
import { OpenAccessSettings } from "../../components/OpenAccessSettings";
import { Select } from "../../components/Select";
import { BadNote, SettingGroup, SettingRow } from "../../components/SettingRow";
import { Switch } from "../../components/Switch";
import { useLoaded } from "../../hooks/useLoaded";
import { useLoginBrowser } from "../../hooks/useLoginBrowser";
import { APP_NAME } from "../../job/messages";

/** The name of the setting that has Lectern read a browser's login. */
const USE_BROWSER = "Use a browser's login instead";

/** The one thing the browser's line loads; any stable value works as the key. */
const SITE_LOGINS = "siteLogins";

/** Signing out of the logins made inside Lectern, and reading a browser's login instead. While
 *  that is off, nothing here looks at a browser. `arrive` as in `SettingGroup`. */
export function LoginsGroup({ arrive }: { arrive: boolean }) {
  const { login, turn, choose } = useLoginBrowser();
  const [refused, setRefused] = useState(false);
  const show = (saving: Promise<string | undefined>) => {
    setRefused(false);
    void saving.then((reason) => setRefused(reason !== undefined));
  };
  return (
    <SettingGroup title="Logins" arrive={arrive}>
      <SignOutRow />
      {login !== null && (
        <SettingRow label={USE_BROWSER} note={`Only for sites where ${APP_NAME}'s login window does not work.`}>
          {login && <Switch on={login.on} onChange={(on) => show(turn(on))} label={USE_BROWSER} />}
        </SettingRow>
      )}
      {refused && (
        <p className="problem setting-problem" role="alert">
          {APP_NAME} could not save this change. Try again.
        </p>
      )}
      {login?.on && login.choice && <BrowserRow choice={login.choice} onChoose={(id) => show(choose(id))} />}
    </SettingGroup>
  );
}

/** Signs out of the lecture sites logged in to inside Lectern, by clearing its own store. */
function SignOutRow() {
  const [result, setResult] = useState<{ words: string; bad: boolean }>();
  const signOut = () => {
    signOutInside().then(
      () => setResult({ words: "Signed out. The next lecture asks you to log in again.", bad: false }),
      (error: unknown) => setResult({ words: `Could not sign out: ${String(error)}`, bad: true }),
    );
  };
  return (
    <SettingRow
      label={`Logins made inside ${APP_NAME}`}
      note={
        result?.bad ? <BadNote>{result.words}</BadNote> : <span role="status">{result?.words ?? "Kept on this computer only"}</span>
      }
    >
      <Button onClick={signOut}>Sign out</Button>
    </SettingRow>
  );
}

/** Props of {@link BrowserRow}. */
interface BrowserRowProps {
  /** The browsers Lectern can read here, and the chosen one. */
  choice: BrowserChoice;
  /** Saves the browser with this id as the one to read. */
  onChoose: (id: string) => void;
}

/** Which browser's login is read, whether it has one for the last site, and the way to Full Disk
 *  Access for a browser that needs it. */
function BrowserRow({ choice, onChoose }: BrowserRowProps) {
  const logins = useLoaded(SITE_LOGINS, siteLogins);
  const { browsers } = choice;
  if (browsers.length === 0) {
    return <SettingRow label="Browser" note={`${APP_NAME} found no browser it can read, so you log in inside ${APP_NAME}.`} />;
  }
  const chosen = browsers.find((browser) => browser.id === choice.chosen);
  const options = browsers.map(({ id, name }) => ({ value: id, label: name }));
  return (
    <>
      <SettingRow label="Browser" note={chosen && loginNote(logins, chosen)}>
        <Select
          label="Browser"
          options={chosen ? options : [{ value: "", label: "Choose one" }, ...options]}
          value={chosen?.id ?? ""}
          onChange={(id) => id && onChoose(id)}
        />
      </SettingRow>
      {chosen?.fullDiskAccess && <AccessRow browser={chosen.name} />}
    </>
  );
}

/** Whether `browser` has a login for the last site, once Rust has said. Nothing before the first
 *  job, or when Rust cannot tell because the browser needs Full Disk Access. */
function loginNote(logins: SiteLogins | null | undefined, browser: BrowserOption): string | undefined {
  if (!logins?.site) return undefined;
  if (logins.loggedIn.includes(browser.id)) return `Login found for ${logins.site}`;
  return browser.fullDiskAccess ? undefined : `No login found for ${logins.site}`;
}

/** What reading `browser` needs from macOS, and the way there. Rust cannot tell whether it was
 *  already given, so it says only that it is needed. */
function AccessRow({ browser }: { browser: string }) {
  return (
    <SettingRow
      label="Full Disk Access"
      note={`${APP_NAME} can read ${browser} only with it. It lets an app read all your files, Mail and Messages included. Turn it on in System Settings, then quit and reopen ${APP_NAME}.`}
    >
      <div className="actions setting-actions">
        <OpenAccessSettings />
      </div>
    </SettingRow>
  );
}
