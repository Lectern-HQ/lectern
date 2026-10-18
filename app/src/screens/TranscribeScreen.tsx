import { useState, type FormEvent, type ReactNode } from "react";

import type { LinkCheck } from "../api/tauri";
import { DropNotes } from "../components/DropNotes";
import { DeleteDroppedQuestion } from "../components/DeleteDroppedQuestion";
import { LanguagePicker } from "../components/LanguagePicker";
import { LinkField } from "../components/LinkField";
import type { Drops } from "../hooks/useDrops";
import { useLinkCheck } from "../hooks/useLinkCheck";
import { DEFAULT_LANGUAGE, type LanguageCode } from "../job/languages";
import { sentence } from "../job/messages";
import { LoginArea } from "./LinkLogin";
import { TeacherQuestion } from "./TeacherQuestion";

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
  /** The chosen browser's name, for the login line before a link is pasted. */
  browser?: string;
  /** Goes to Settings to change the browser. */
  onChangeBrowser?: () => void;
  /** Shown under the controls, such as the Recent list. */
  children?: ReactNode;
}

/** The main screen: paste a lecture link, pick the language, transcribe. Before each
 *  download it asks whether the teacher allows it ({@link TeacherQuestion}). */
export function TranscribeScreen(props: Props) {
  const { onTranscribe, defaultLanguage = DEFAULT_LANGUAGE, drops, deleteDropped, onDeleteDropped, children } = props;
  const { browser, onChangeBrowser } = props;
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
    <form className="transcribe screen-col" onSubmit={submit}>
      <LinkField value={text} onChange={setText} problem={problemText(check)} />
      <LoginArea link={unusable ? "" : link} status={check} drops={drops} browser={browser} onChange={onChangeBrowser} />
      <div className="hero-row">
        <div className="grow" />
        <LanguagePicker value={language} onChange={setLanguage} />
        <button className="btn btn-primary btn-lg" type="submit" disabled={!link || unusable}>
          Transcribe
        </button>
      </div>

      <DropNotes drops={drops} />

      {drops?.taken && deleteDropped === null && (
        <DeleteDroppedQuestion onAnswer={(remove) => onDeleteDropped?.(remove)} />
      )}

      <TeacherQuestion
        link={link}
        asking={asking}
        onAllowed={() => {
          setAsking(false);
          onTranscribe(link, language);
        }}
        onDone={() => setAsking(false)}
      />
      {children}
    </form>
  );
}

/** What to show under the link line when the Rust side found the link unusable. */
function problemText(check: LinkCheck | null | undefined): string | undefined {
  if (check?.kind !== "unusable") return undefined;
  return `${sentence(check.problem)} Copy the lecture's address from your browser's top bar.`;
}
