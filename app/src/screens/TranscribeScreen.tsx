import { useEffect, useRef, type FormEvent, type ReactNode } from "react";

import { Button } from "../components/Button";
import { Checkbox } from "../components/Checkbox";
import { LanguagePicker } from "../components/LanguagePicker";
import { LinkField } from "../components/LinkField";
import { LinkStatus } from "../components/LinkStatus";
import { NeedsPlan } from "../components/NeedsPlan";
import type { AppState } from "../hooks/useApp";
import { useFocusOnAccess } from "../hooks/useFocusOnAccess";
import { useLinkCheck, type LinkCheckState } from "../hooks/useLinkCheck";
import { useLoginBrowser } from "../hooks/useLoginBrowser";
import { useTranscribe, type Transcribe } from "../hooks/useTranscribe";
import { DEFAULT_LANGUAGE, type LanguageCode } from "../job/languages";
import { freeLine, needsVault } from "../job/licence";
import { shownLink } from "../job/link";
import { APP_NAME } from "../job/messages";
import { mayGoOn, type Step } from "../job/nextStep";
import { HomeNotices } from "./HomeNotices";
import { LogInStep, PermissionStep } from "./LinkLogin";

/** The home page without a job: the notices, then the link to transcribe or the step that
 *  comes before its job. `children` (the lectures) gets whether the link field is empty. */
export function TranscribeScreen({ app, children }: { app: AppState; children: (untouched: boolean) => ReactNode }) {
  const { draft, jobs, licence, settings } = app;
  const link = draft.link.trim();
  const language = draft.language ?? settings.general?.language ?? DEFAULT_LANGUAGE;
  const linkCheck = useLinkCheck(link);
  const browser = useLoginBrowser();
  const start = () => {
    jobs.start(link, language);
    draft.clear();
  };
  const transcribe = useTranscribe({
    link,
    allowed: draft.allowed,
    licence: licence.licence,
    linkCheck,
    browser,
    start,
  });
  const { step } = transcribe;
  return (
    <>
      <HomeNotices app={app} browser={browser} onLoginChanged={linkCheck.checkAgain} />
      {step ? (
        <StepFirst key={step} app={app} step={step} linkCheck={linkCheck} transcribe={transcribe} />
      ) : (
        <LinkForm app={app} language={language} linkCheck={linkCheck} transcribe={transcribe} />
      )}
      {children(!link && !step)}
    </>
  );
}

/** What the form and the steps before a job share. */
interface PartProps {
  /** The app's state. */
  app: AppState;
  /** The link's check. */
  linkCheck: LinkCheckState;
  /** The way from Transcribe to the job. */
  transcribe: Transcribe;
}

/** The link, and once it is fine what the job needs: the teacher's word, the language, Transcribe. */
function LinkForm({ app, language, linkCheck, transcribe }: PartProps & { language: LanguageCode }) {
  const { draft, licence } = app;
  const { check, signOut } = linkCheck;
  const link = draft.link.trim();
  const unreadable = needsVault(licence.licence);
  const linkRef = useFocusOnAccess<HTMLInputElement>(unreadable);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    transcribe.press();
  };
  const type = (text: string) => {
    transcribe.leave();
    draft.setLink(text);
  };
  return (
    <form className="home-top" onSubmit={submit}>
      <h1 className="page-title">Paste a lecture link</h1>
      <LinkField value={draft.link} onChange={type} check={check} inputRef={linkRef} />
      <LinkStatus link={link} check={check} onSignOut={signOut} />
      {link && mayGoOn(check) && (
        <>
          <div className="teacher">
            <Checkbox
              checked={draft.allowed}
              onChange={draft.setAllowed}
              label="My teacher allows downloading this recording"
              note={`Teachers decide this for each recording. ${APP_NAME} cannot check it.`}
              error={
                transcribe.missed
                  ? `${APP_NAME} can only start if your teacher allows it. Tick the box to confirm.`
                  : undefined
              }
            />
          </div>
          <div className="go">
            <span className="go-language">
              <span aria-hidden="true">Spoken language</span>
              <LanguagePicker label="Spoken language" value={language} onChange={draft.setLanguage} />
            </span>
            <Button tone="primary" large type="submit" disabled={unreadable}>
              Transcribe
            </Button>
          </div>
          <FreeLeft app={app} />
        </>
      )}
    </form>
  );
}

/** How many free lectures are left, with the way to the plans once none is. */
function FreeLeft({ app: { licence, views } }: { app: AppState }) {
  const line = licence.licence && freeLine(licence.licence);
  if (!line) return null;
  return (
    <p className="go-free">
      {line}
      {licence.licence?.freeLeft === 0 && (
        <button className="lnk" type="button" onClick={views.openPlans}>
          See plans
        </button>
      )}
    </p>
  );
}

/** What comes before the job, in place of the form. The focus goes to its main button, as
 *  Transcribe is gone; Paste another link leads back to the form. */
function StepFirst({ app, step, linkCheck, transcribe }: PartProps & { step: Step }) {
  const { draft, licence, views } = app;
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => box.current?.querySelector("button")?.focus(), []);
  const link = shownLink(draft.link.trim());
  const leave = (
    <Button
      tone="quiet"
      onClick={() => {
        transcribe.leave();
        draft.setLink("");
      }}
    >
      Paste another link
    </Button>
  );
  return (
    <div className="home-top" ref={box}>
      {step === "needsPlan" && licence.licence && (
        <NeedsPlan
          link={link}
          licence={licence.licence}
          onSeePlans={views.openPlans}
          onEnterKey={views.openLicenceSettings}
          other={leave}
        />
      )}
      {step === "logIn" && (
        <LogInStep link={link} transcribe={transcribe} leave={leave} onUseBrowser={views.openBrowserSettings} />
      )}
      {step === "permission" && (
        <PermissionStep link={link} check={linkCheck.check} transcribe={transcribe} leave={leave} />
      )}
      {transcribe.problem && (
        <p className="problem step-problem" role="alert">
          {transcribe.problem}
        </p>
      )}
    </div>
  );
}
