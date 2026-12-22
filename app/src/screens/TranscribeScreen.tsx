import { useEffect, useRef, type FormEvent, type ReactNode, type Ref } from "react";

import { Button } from "../components/Button";
import { Checkbox } from "../components/Checkbox";
import { LanguagePicker } from "../components/LanguagePicker";
import { LinkField } from "../components/LinkField";
import { LinkStatus } from "../components/LinkStatus";
import { NeedsPlan } from "../components/NeedsPlan";
import type { AppState } from "../hooks/useApp";
import type { Draft } from "../hooks/useDraft";
import { useFocusOnAccess } from "../hooks/useFocusOnAccess";
import { useLinkCheck, type LinkCheckState } from "../hooks/useLinkCheck";
import { useLoginBrowser } from "../hooks/useLoginBrowser";
import { useTranscribe, type Transcribe } from "../hooks/useTranscribe";
import { DEFAULT_LANGUAGE, type LanguageCode } from "../job/languages";
import { freeLine, needsVault } from "../job/licence";
import { shownLink } from "../job/link";
import { APP_NAME } from "../job/messages";
import { mayGoOn, type Step } from "../job/nextStep";
import type { Top } from "../job/queue";
import { HomeNotices } from "./HomeNotices";
import { LogInStep, PermissionStep } from "./LinkLogin";

/** Props of {@link TranscribeScreen}. */
interface Props {
  /** The app's state. */
  app: AppState;
  /** What the top of the home page is about: a list that runs or waits can take one more lecture,
   *  and after anything else the form is back once the user is done with it. */
  top: Top;
  /** What comes under it; gets whether nothing was done yet: no lecture, and an empty field. */
  children: (untouched: boolean) => ReactNode;
}

/** The one way to a transcript: the link, or the step that comes before its job, both for the
 *  first lecture and for one more. It stays while the list starts and ends, so nothing typed is
 *  lost. */
export function TranscribeScreen({ app, top, children }: Props) {
  const { draft, lectures, licence, settings } = app;
  const link = draft.link.trim();
  const language = draft.language ?? settings.general?.language ?? DEFAULT_LANGUAGE;
  const linkCheck = useLinkCheck(link);
  const browser = useLoginBrowser();
  const linkRef = useFocusOnAccess<HTMLInputElement>(needsVault(licence.licence));
  const another = top.kind !== "form";
  const start = async () => {
    await lectures.add(link, language, draft.allowed);
    draft.clear(draft.link);
    if (another) linkRef.current?.focus();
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
  // The top already says why no plan covers the lecture.
  const saidAbove = top.kind === "problem" && top.failure.kind === "noPlan";
  const takesMore = top.kind === "form" || top.kind === "running" || top.kind === "waiting";
  const parts = { app, linkCheck, transcribe, another };
  return (
    <>
      {(!another || (needsVault(licence.licence) && !saidAbove)) && (
        <HomeNotices app={app} browser={browser} onLoginChanged={linkCheck.checkAgain} />
      )}
      {step ? (
        <StepFirst key={step} step={step} {...parts} />
      ) : (
        (takesMore || draft.link) && <LinkForm language={language} linkRef={linkRef} {...parts} />
      )}
      {children(!link && !step && !another)}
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
  /** Whether it is for one more lecture. */
  another: boolean;
}

/** Props of {@link LinkForm}: the shared ones, with the lecture's language and the link field. */
interface FormProps extends PartProps {
  /** The language spoken. */
  language: LanguageCode;
  /** The link field. */
  linkRef: Ref<HTMLInputElement>;
}

/** The link, and once it is fine what the job needs: the teacher's word, the language, Transcribe. */
function LinkForm({ app, language, linkCheck, linkRef, transcribe, another }: FormProps) {
  const { draft, licence, views } = app;
  const { check, signOut } = linkCheck;
  const link = draft.link.trim();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    transcribe.press();
  };
  const type = (text: string) => {
    transcribe.leave();
    draft.setLink(text);
  };
  return (
    <form className={another ? "home-top home-another" : "home-top"} onSubmit={submit}>
      {!another && <h1 className="page-title">Paste a lecture link</h1>}
      <LinkField
        value={draft.link}
        onChange={type}
        check={check}
        another={another}
        // Back from a transcript, the focus is for its line in the list.
        autoFocus={!another && !views.place}
        inputRef={linkRef}
      />
      <LinkStatus link={link} check={check} onSignOut={signOut} />
      {link && mayGoOn(check) && (
        <>
          <TeacherTick draft={draft} missed={transcribe.missed} />
          <div className="go">
            <span className="go-language">
              <span aria-hidden="true">Spoken language</span>
              <LanguagePicker label="Spoken language" value={language} onChange={draft.setLanguage} />
            </span>
            <Button tone="primary" large type="submit" disabled={needsVault(licence.licence)}>
              {another ? "Add" : "Transcribe"}
            </Button>
          </div>
          {transcribe.problem && <Problem>{transcribe.problem}</Problem>}
          <FreeLeft app={app} />
        </>
      )}
    </form>
  );
}

/** The tick that the teacher allows downloading this link's recording; `missed` once the user
 *  tried to go on without it. */
function TeacherTick({ draft, missed }: { draft: Draft; missed: boolean }) {
  return (
    <div className="teacher">
      <Checkbox
        checked={draft.allowed}
        onChange={draft.setAllowed}
        label="My teacher allows downloading this recording"
        note={`Teachers decide this for each recording. ${APP_NAME} cannot check it.`}
        error={missed ? `${APP_NAME} can only start if your teacher allows it. Tick the box to confirm.` : undefined}
      />
    </div>
  );
}

/** Why the last way on did not work. */
function Problem({ children }: { children: string }) {
  return (
    <p className="problem step-problem" role="alert">
      {children}
    </p>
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
function StepFirst({ app, step, linkCheck, transcribe, another }: PartProps & { step: Step }) {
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
  const parts = { link, transcribe, leave, under: another };
  return (
    <div className={another ? "home-top home-another" : "home-top"} ref={box}>
      {step === "needsPlan" && licence.licence && (
        <NeedsPlan
          link={link}
          licence={licence.licence}
          onSeePlans={views.openPlans}
          onEnterKey={views.openLicenceSettings}
          other={leave}
          under={another}
        />
      )}
      {step === "logIn" && (
        <LogInStep {...parts} onUseBrowser={views.openBrowserSettings} />
      )}
      {step === "permission" && (
        <PermissionStep {...parts} check={linkCheck.check} />
      )}
      {transcribe.problem && <Problem>{transcribe.problem}</Problem>}
    </div>
  );
}
