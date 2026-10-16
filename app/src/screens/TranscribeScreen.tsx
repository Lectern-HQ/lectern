import { useState, type FormEvent } from "react";

import type { LinkCheck } from "../api/tauri";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { LanguagePicker } from "../components/LanguagePicker";
import { LinkField } from "../components/LinkField";
import { LoginLine } from "../components/LoginLine";
import { useLinkCheck } from "../hooks/useLinkCheck";
import { DEFAULT_LANGUAGE, type LanguageCode } from "../job/languages";
import { APP_NAME, sentence } from "../job/messages";

/** Props of {@link TranscribeScreen}. */
interface Props {
  /** Called with the link and language when the user presses Transcribe. */
  onTranscribe: (link: string, language: LanguageCode) => void;
  /** The language selected at first: the one chosen in Settings, else the app's default. */
  defaultLanguage?: LanguageCode;
}

/** The main screen: paste a lecture link, pick the language, transcribe. Before each
 *  download it asks whether the teacher allows it, as Lectern cannot check that yet. */
export function TranscribeScreen({ onTranscribe, defaultLanguage = DEFAULT_LANGUAGE }: Props) {
  const [text, setText] = useState("");
  const [language, setLanguage] = useState<LanguageCode>(defaultLanguage);
  const [asking, setAsking] = useState(false);
  const link = text.trim();
  const check = useLinkCheck(link || undefined);
  const unusable = check?.kind === "unusable";

  function submit(event: FormEvent) {
    event.preventDefault();
    if (link && !unusable) setAsking(true);
  }

  return (
    <form className="transcribe" onSubmit={submit}>
      <LinkField value={text} onChange={setText} problem={problemText(check)} />
      <div className="hero-row">
        <div className="quiet-line login-line" aria-live="polite">
          {link && !unusable && <LoginLine status={check} />}
        </div>
        <LanguagePicker value={language} onChange={setLanguage} />
        <button className="btn btn-primary btn-lg" type="submit" disabled={!link || unusable}>
          Transcribe
        </button>
      </div>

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
