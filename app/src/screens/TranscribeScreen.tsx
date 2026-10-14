import { useState, type FormEvent } from "react";

import type { LinkCheck } from "../api/tauri";
import { LanguagePicker } from "../components/LanguagePicker";
import { LinkField } from "../components/LinkField";
import { LoginLine } from "../components/LoginLine";
import { useLinkCheck } from "../hooks/useLinkCheck";
import { DEFAULT_LANGUAGE, type LanguageCode } from "../job/languages";
import { sentence } from "../job/messages";

/** Props of {@link TranscribeScreen}. */
interface Props {
  /** Called with the link and language when the user presses Transcribe. */
  onTranscribe: (link: string, language: LanguageCode) => void;
}

/** The main screen: paste a lecture link, pick the language, transcribe. */
export function TranscribeScreen({ onTranscribe }: Props) {
  const [text, setText] = useState("");
  const [language, setLanguage] = useState<LanguageCode>(DEFAULT_LANGUAGE);
  const link = text.trim();
  const check = useLinkCheck(link || undefined);
  const unusable = check?.kind === "unusable";

  function submit(event: FormEvent) {
    event.preventDefault();
    if (link && !unusable) onTranscribe(link, language);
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
    </form>
  );
}

/** What to show under the link line when the Rust side found the link unusable. */
function problemText(check: LinkCheck | null | undefined): string | undefined {
  if (check?.kind !== "unusable") return undefined;
  return `${sentence(check.problem)} Copy the lecture's address from your browser's top bar.`;
}
