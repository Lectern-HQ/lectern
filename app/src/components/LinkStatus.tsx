import type { LinkCheck, LinkProblem, LoginCase, LoginStatus } from "../api/tauri";
import { APP_NAME, sentence } from "../job/messages";
import { Icon } from "./Icons";
import { Loading } from "./Loading";

/** Props of {@link LinkStatus}. */
interface Props {
  /** The link as typed, trimmed. */
  link: string;
  /** Rust's check of the link: `undefined` while checking, `null` when it failed. */
  check: LinkCheck | null | undefined;
  /** Forgets the logins made inside the app. */
  onSignOut: () => void;
}

/** The line under the link: that it is being checked, that it is fine and which login the job
 *  will use, or what is wrong with it. */
export function LinkStatus({ link, check, onSignOut }: Props) {
  if (!link) return null;
  return <div className="link-status">{words(check, onSignOut)}</div>;
}

/** The line for `check`. */
function words(check: Props["check"], onSignOut: () => void) {
  if (check === undefined) return <Loading>Checking the link…</Loading>;
  if (check === null) return <p>{APP_NAME} could not check this link. You can still try it.</p>;
  if (check.kind === "unusable") {
    return (
      <p className="problem" role="alert">
        {problemWords(check.problem)} Paste the address from the top bar of your browser.
      </p>
    );
  }
  return (
    <p className="link-good" role="status">
      <Icon name="check" />
      <span>
        Link looks fine. {loginWords(check)}
        {check.login.kind === "signedIn" && (
          <>
            {" "}
            <button className="lnk link-sign-out" type="button" onClick={onSignOut}>
              Sign out
            </button>
          </>
        )}
      </span>
    </p>
  );
}

/** What the window says for each kind of link problem, the first sentence of the line. */
function problemWords(problem: LinkProblem): string {
  return problem.kind === "notALink" ? "This is not a link." : sentence(problem.reason);
}

/** Which login the job will use for the site, in a sentence. */
function loginWords({ host, login }: LoginStatus): string {
  const says: { [Kind in LoginCase["kind"]]: (login: Extract<LoginCase, { kind: Kind }>) => string } = {
    willLogIn: () => `You will log in to your lecture site inside ${APP_NAME}.`,
    signedIn: () => `You are signed in to ${host} inside ${APP_NAME}.`,
    browserFound: ({ browser }) => `${APP_NAME} will use your login in ${browser}.`,
    browserNotFound: ({ browser }) => `${browser} has no login for ${host} yet.`,
    browserNotChecked: ({ browser, needsAccess }) =>
      needsAccess
        ? `${APP_NAME} needs Full Disk Access to read your login in ${browser}.`
        : `${APP_NAME} will look for your login in ${browser}.`,
  };
  return (says[login.kind] as (login: LoginCase) => string)(login);
}
