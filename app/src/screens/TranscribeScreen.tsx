import { useState, type FormEvent } from "react";

import { droppedCookies, type LinkCheck } from "../api/tauri";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { CookiesGuide } from "../components/CookiesGuide";
import { DroppedLine } from "../components/DroppedLine";
import { LanguagePicker } from "../components/LanguagePicker";
import { LinkField } from "../components/LinkField";
import { LoginLine } from "../components/LoginLine";
import type { Drops } from "../hooks/useDrops";
import { useLinkCheck } from "../hooks/useLinkCheck";
import { useLoaded } from "../hooks/useLoaded";
import { DEFAULT_LANGUAGE, type LanguageCode } from "../job/languages";
import { APP_NAME, sentence } from "../job/messages";

/** Props of {@link TranscribeScreen}. */
interface Props {
  /** Called with the link and language when the user presses Transcribe. */
  onTranscribe: (link: string, language: LanguageCode) => void;
  /** The language selected at first: the one chosen in Settings, else the app's default. */
  defaultLanguage?: LanguageCode;
  /** Files dragged onto the window, as Rust reported them. */
  drops?: Drops;
  /** Whether a dropped cookies.txt is deleted after use; null until the user answered. */
  deleteDropped?: boolean | null;
  /** Saves the answer to "delete the cookies.txt after use?". */
  onDeleteDropped?: (remove: boolean) => void;
}

/** Loads what the dropped file has for the link in `key` (`<file name>\n<link>`). */
function loadDropped(key: string) {
  return droppedCookies(key.slice(key.indexOf("\n") + 1));
}

/** The main screen: paste a lecture link, pick the language, transcribe. Before each
 *  download it asks whether the teacher allows it, as Lectern cannot check that yet. */
export function TranscribeScreen({
  onTranscribe,
  defaultLanguage = DEFAULT_LANGUAGE,
  drops,
  deleteDropped,
  onDeleteDropped,
}: Props) {
  const [text, setText] = useState("");
  const [language, setLanguage] = useState<LanguageCode>(defaultLanguage);
  const [asking, setAsking] = useState(false);
  const link = text.trim();
  const check = useLinkCheck(link || undefined);
  const unusable = check?.kind === "unusable";
  const taken = drops?.taken;
  const dropped = useLoaded(taken && link && !unusable ? `${taken}\n${link}` : undefined, loadDropped);
  const [answered, setAnswered] = useState(false);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (link && !unusable) setAsking(true);
  }

  return (
    <form className="transcribe" onSubmit={submit}>
      {drops?.hovering && (
        <div className="drop-overlay" aria-live="polite">
          Drop your cookies.txt to log in with it
        </div>
      )}
      <LinkField value={text} onChange={setText} problem={problemText(check)} />
      <div className="hero-row">
        <div className="quiet-line login-line" aria-live="polite">
          {link && !unusable && taken && <DroppedLine dropped={dropped} onRemove={drops?.forget ?? noop} />}
          {link && !unusable && !taken && <LoginLine status={check} />}
        </div>
        <LanguagePicker value={language} onChange={setLanguage} />
        <button className="btn btn-primary btn-lg" type="submit" disabled={!link || unusable}>
          Transcribe
        </button>
      </div>

      {drops?.refused && (
        <p className="t-cap drop-problem" role="alert">
          {sentence(drops.refused)}
        </p>
      )}
      <CookiesGuide />

      {taken && deleteDropped === null && !answered && (
        <ConfirmDialog
          title="Delete the cookies.txt after use?"
          body={`It holds your logins. ${APP_NAME} can delete it permanently once the lecture is downloaded, and will do the same with the next ones. You can change this in Settings.`}
          confirmLabel="Delete after use"
          confirmTone="primary"
          keepLabel="Keep the file"
          onConfirm={() => {
            setAnswered(true);
            onDeleteDropped?.(true);
          }}
          onKeep={() => {
            setAnswered(true);
            onDeleteDropped?.(false);
          }}
        />
      )}

      {asking && (
        <ConfirmDialog
          title="Does your teacher allow downloads?"
          body={`Your teacher decides for each recording whether it may be downloaded, and ${APP_NAME} cannot check it yet. Continue only if the recording offers a download or your teacher said it is allowed.`}
          confirmLabel="It is allowed"
          confirmTone="primary"
          keepLabel="Cancel"
          onConfirm={() => {
            setAsking(false);
            onTranscribe(link, language);
          }}
          onKeep={() => setAsking(false)}
        />
      )}
    </form>
  );
}

/** What to show under the link line when the Rust side found the link unusable. */
function problemText(check: LinkCheck | null | undefined): string | undefined {
  if (check?.kind !== "unusable") return undefined;
  return `${sentence(check.problem)} Copy the lecture's address from your browser's top bar.`;
}

/** Does nothing, for a screen shown without drop handling. */
function noop() {}
