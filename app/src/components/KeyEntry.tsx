import { useEffect, useId, useRef, useState, type FormEvent } from "react";

import { refusalLine } from "../job/licence";
import { Button } from "./Button";
import { Loading } from "./Loading";
import { focusInput, TextField } from "./TextField";

/** Props of {@link KeyEntry}. */
interface Props {
  /** The field's label. */
  label: string;
  /** Has Rust check and save the key; resolves to Rust's words if it refused it. */
  onActivate: (key: string) => Promise<string | undefined>;
  /** Whether the page opened to show this field: it scrolls into view and takes the focus. */
  arrive: boolean;
}

/** A licence key field with Activate. While Rust checks, a short line says so; a refused key
 *  stays in the field, which takes the focus, with what to do next until the field changes. The
 *  line under the field scrolls into view, since the window's edge may hide it. */
export function KeyEntry({ label, onActivate, arrive }: Props) {
  const [text, setText] = useState("");
  const [checking, setChecking] = useState(false);
  const [problem, setProblem] = useState<string>();
  const form = useRef<HTMLFormElement>(null);
  const id = useId();
  useEffect(() => {
    // jsdom has no scrollIntoView.
    if (arrive || checking || problem) form.current?.scrollIntoView?.({ block: "nearest" });
  }, [arrive, checking, problem]);
  const refuse = (words: string) => {
    setProblem(words);
    focusInput(form.current);
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!text.trim()) return refuse("Paste your key first.");
    setChecking(true);
    setProblem(undefined);
    void onActivate(text).then((refused) => {
      setChecking(false);
      if (refused !== undefined) refuse(refusalLine(refused));
    });
  };
  return (
    <form className="key-entry" onSubmit={submit} onChange={() => setProblem(undefined)} ref={form}>
      <label htmlFor={id}>{label}</label>
      <div className="key-row">
        <TextField
          id={id}
          className="key-field"
          value={text}
          onChange={setText}
          autoFocus={arrive}
          state={problem ? "bad" : undefined}
          aria-describedby={problem && `${id}-error`}
        />
        <Button type="submit" disabled={checking}>
          Activate
        </Button>
      </div>
      {checking && <Loading>Checking your key…</Loading>}
      {problem && (
        <p className="problem" id={`${id}-error`} role="alert">
          {problem}
        </p>
      )}
    </form>
  );
}
