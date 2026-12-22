import { useState, type FormEvent, type ReactNode } from "react";

import type { LicenceView } from "../api/tauri";
import { Button } from "../components/Button";
import { LanguagePicker } from "../components/LanguagePicker";
import { LinkField } from "../components/LinkField";
import { LinkStatus } from "../components/LinkStatus";
import { NeedsPlan } from "../components/NeedsPlan";
import { useFocusOnAccess } from "../hooks/useFocusOnAccess";
import { useLinkCheck, type LinkCheckState } from "../hooks/useLinkCheck";
import { DEFAULT_LANGUAGE, type LanguageCode } from "../job/languages";
import { freeLine } from "../job/licence";
import { LoginArea } from "./LinkLogin";
import { NotAllowedNotice, TeacherQuestion } from "./TeacherQuestion";

/** Props of {@link TranscribeScreen}. */
interface Props {
  /** Called with the link and language when the user presses Transcribe. */
  onTranscribe: (link: string, language: LanguageCode) => void;
  /** The language selected at first: the one chosen in Settings, else the app's default. */
  defaultLanguage?: LanguageCode;
  /** The chosen browser's name, for the login line. */
  browser?: string;
  /** Goes to Settings to change the browser. */
  onChangeBrowser?: () => void;
  /** Whether nothing was transcribed yet, so an example link is shown. */
  firstVisit?: boolean;
  /** Shown above the link, such as the update notice. */
  notices?: ReactNode;
  /** Shown under the controls, such as the Recent list. */
  children?: ReactNode;
  /** The licence as Rust has it: the free lectures line, and whether Transcribe may start a job. */
  licence?: LicenceView;
  /** Shows the Plans screen. */
  onSeePlans?: () => void;
  /** Goes to Settings' Licence tab, to enter a key. */
  onEnterKey?: () => void;
  /** Has Rust read the licence again, after the Keychain could not be read. */
  onReloadLicence?: () => void;
  /** Whether Rust is reading the licence again. */
  reloadingLicence?: boolean;
}

/** The main screen: paste a lecture link, pick the language, transcribe. Before each
 *  download it asks whether the teacher allows it ({@link TeacherQuestion}); a link the
 *  user said may not be downloaded stays refused until it changes. Without a plan and with
 *  the free lectures used, Transcribe shows the way to a plan instead, as Rust would refuse. */
export function TranscribeScreen(props: Props) {
  const { onTranscribe, defaultLanguage = DEFAULT_LANGUAGE, licence } = props;
  const [text, setText] = useState("");
  const [language, setLanguage] = useState<LanguageCode>(defaultLanguage);
  const [asking, setAsking] = useState(false);
  const [refused, setRefused] = useState<string>();
  const [needsPlanFor, setNeedsPlanFor] = useState<string>();
  const link = text.trim();
  const linkCheck = useLinkCheck(link || undefined);
  const { check } = linkCheck;
  const unusable = check?.kind === "unusable";
  const blocked = !link || unusable || refused === link;
  const needsPlan = licence && needsPlanFor === link && !licence.mayTranscribe ? licence : undefined;
  const linkRef = useFocusOnAccess<HTMLInputElement>(licence?.keychainUnreadable);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!blocked && licence?.mayTranscribe === false) setNeedsPlanFor(link);
    else if (!blocked) setAsking(true);
  }
  // The teacher question's answer: start the job, or say downloads are off for this link.
  const answer = (allowed: boolean) => {
    setAsking(false);
    setRefused(allowed ? undefined : link);
    if (allowed) linkCheck.whenLoggedIn(() => onTranscribe(link, language));
  };

  return (
    <form className="transcribe" onSubmit={submit}>
      {props.notices}
      {refused === link && link && <NotAllowedNotice onBack={() => setText("")} />}
      <LinkField value={text} onChange={setText} inputRef={linkRef} />
      {refused !== link && <LinkStatus link={link} check={check} example={props.firstVisit} />}
      {needsPlan ? (
        <PlanPanel {...props} licence={needsPlan} />
      ) : (
        <LoginRow link={unusable ? "" : link} linkCheck={linkCheck} {...props} />
      )}
      {!needsPlan && <TranscribeRow language={language} onLanguage={setLanguage} blocked={blocked} {...props} />}
      {asking && (
        <TeacherQuestion
          onAllowed={() => answer(true)}
          onRefused={() => answer(false)}
          onClose={() => setAsking(false)}
        />
      )}
      {props.children}
    </form>
  );
}

/** The way to a plan, in place of the login line, after Transcribe was pressed without one. */
function PlanPanel(props: Props & { licence: LicenceView }) {
  const { licence, onSeePlans, onEnterKey, onReloadLicence, reloadingLicence } = props;
  return (
    <NeedsPlan
      licence={licence}
      onSeePlans={onSeePlans}
      onEnterKey={onEnterKey}
      onTryAgain={onReloadLicence}
      busy={reloadingLicence}
    />
  );
}

/** Props of {@link TranscribeRow}: the screen's, with the language and whether Transcribe is off. */
type TranscribeRowProps = Props & {
  language: LanguageCode;
  onLanguage: (code: LanguageCode) => void;
  blocked: boolean;
};

/** The free lectures line, the language and Transcribe. */
function TranscribeRow({ language, onLanguage, blocked, licence, onSeePlans }: TranscribeRowProps) {
  const free = licence && freeLine(licence);
  return (
    <div className="hero-row">
      <div className="grow">
        {free && (
          <span className="quiet-line">
            {free}
            {licence.freeLeft === 0 && (
              <button className="lnk" type="button" onClick={() => onSeePlans?.()}>
                See plans
              </button>
            )}
          </span>
        )}
      </div>
      <LanguagePicker value={language} onChange={onLanguage} />
      <Button tone="primary" large type="submit" disabled={blocked}>
        Transcribe
      </Button>
    </div>
  );
}

/** Props of {@link LoginRow}: the screen's, with the link and its check. */
type RowProps = Props & {
  link: string;
  linkCheck: LinkCheckState;
};

/** The login line; Change opens Settings to choose the browser. */
function LoginRow({ link, linkCheck, browser, onChangeBrowser }: RowProps) {
  return (
    <div className="login-row">
      <LoginArea
        link={link}
        status={linkCheck.check}
        before={linkCheck.before}
        onLogIn={() => void linkCheck.logIn()}
        onSignOut={linkCheck.signOut}
        browser={browser}
        onChange={() => onChangeBrowser?.()}
      />
    </div>
  );
}
