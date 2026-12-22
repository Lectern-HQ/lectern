import { useId, useRef, useState, type FormEvent } from "react";

import { refusalLine } from "../job/licence";
import { Button } from "./Button";
import { Loading } from "./Loading";
import { TextField } from "./TextField";

/** Props of {@link KeyEntry}. */
interface Props {
  /** The field's label. */
  label: string;
  /** Has Rust check and save the key; resolves to Rust's words if it refused it. */
  onActivate: (key: string) => Promise<string | undefined>;
}

/** A licence key field with Activate. While Rust checks, a short line says so; a refused key
 *  stays in the field with what to do next. */
export function KeyEntry({ label, onActivate }: Props) {
  const [text, setText] = useState("");
  const [checking, setChecking] = useState(false);
  const [problem, setProblem] = useState<string>();
  const form = useRef<HTMLFormElement>(null);
  const id = useId();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (checking) return;
    if (!text.trim()) {
      setProblem("Paste your key first.");
      form.current?.querySelector("input")?.focus();
      return;
    }
    setChecking(true);
    setProblem(undefined);
    void onActivate(text).then((refused) => {
      setChecking(false);
      setProblem(refused && refusalLine(refused));
    });
  };
  return (
    <form className="key-entry" onSubmit={submit} ref={form}>
      <label htmlFor={id}>{label}</label>
      <div className="key-row">
        <TextField id={id} className="key-field" value={text} onChange={setText} state={problem ? "bad" : undefined} />
        <Button type="submit" disabled={checking}>
          Activate
        </Button>
      </div>
      {checking && <Loading>Checking your key…</Loading>}
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
    </form>
  );
}
