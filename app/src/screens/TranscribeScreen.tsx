import { useState, type FormEvent } from "react";

import { LanguagePicker } from "../components/LanguagePicker";
import { LinkField } from "../components/LinkField";
import { LoginLine } from "../components/LoginLine";
import { useLoginStatus } from "../hooks/useLoginStatus";
import { DEFAULT_LANGUAGE, type LanguageCode } from "../job/languages";
import { checkLink, linkProblem } from "../job/link";

/** Props of {@link TranscribeScreen}. */
interface Props {
  /** Called with the link and language when the user presses Transcribe. */
  onTranscribe: (link: string, language: LanguageCode) => void;
}

/** The main screen: paste a lecture link, pick the language, transcribe. */
export function TranscribeScreen({ onTranscribe }: Props) {
  const [text, setText] = useState("");
  const [language, setLanguage] = useState<LanguageCode>(DEFAULT_LANGUAGE);
  const check = checkLink(text);
  const login = useLoginStatus(check.ok ? check.link : undefined);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (check.ok) onTranscribe(check.link, language);
  }

  return (
    <form className="transcribe" onSubmit={submit}>
      <LinkField value={text} onChange={setText} problem={linkProblem(check)} />
      <div className="hero-row">
        <div className="quiet-line login-line" aria-live="polite">
          {check.ok && <LoginLine status={login} host={check.host} />}
        </div>
        <LanguagePicker value={language} onChange={setLanguage} />
        <button className="btn btn-primary btn-lg" type="submit" disabled={!check.ok}>
          Transcribe
        </button>
      </div>
    </form>
  );
}
