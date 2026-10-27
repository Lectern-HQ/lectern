import { useId, useState, type FormEvent } from "react";

import { SUPPORT_EMAIL } from "../job/plans";

/** Props of {@link KeyEntry}. */
interface Props {
  /** The field's label, for example `Licence key`. */
  label: string;
  /** Has Rust check and save the key; resolves to Rust's words if it refused it. */
  onActivate: (key: string) => Promise<string | undefined>;
  /** Shows the plans; without it, the line under the field has no See plans. */
  onSeePlans?: () => void;
}

/** A licence key field with Activate. While Rust checks, a short line says so; a refused key
 *  stays in the field with what to do next. */
export function KeyEntry({ label, onActivate, onSeePlans }: Props) {
  const [text, setText] = useState("");
  const [checking, setChecking] = useState(false);
  const [problem, setProblem] = useState<string>();
  const id = useId();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setChecking(true);
    setProblem(undefined);
    void onActivate(text).then((refused) => {
      setChecking(false);
      setProblem(refused);
    });
  };
  return (
    <form className="key-entry" onSubmit={submit}>
      <label className="label" htmlFor={id}>
        {label}
      </label>
      <div className="key-row">
        <div className={problem ? "field is-error key-field" : "field key-field"}>
          <input className="bare code" id={id} value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} />
        </div>
        <button className="btn btn-primary" type="submit" disabled={checking || !text.trim()}>
          Activate
        </button>
      </div>
      <KeyLine checking={checking} problem={problem} onSeePlans={onSeePlans} />
    </form>
  );
}

/** The line under the key field: checking, why the key was refused, or where a key comes from. */
function KeyLine({ checking, problem, onSeePlans }: Pick<Props, "onSeePlans"> & { checking: boolean; problem?: string }) {
  if (checking) {
    return (
      <p className="t-cap quiet-line key-line" role="status">
        <span className="spin spin-sm" aria-hidden="true" />
        Checking your key…
      </p>
    );
  }
  if (problem) {
    return (
      <p className="t-cap key-line tone-err" role="alert">
        {problem} Paid and still stuck? Write to {SUPPORT_EMAIL}.
      </p>
    );
  }
  return (
    <p className="t-cap key-line">
      Paste the key you see after you pay.
      {onSeePlans && (
        <>
          {" "}
          No key yet?{" "}
          <button className="lnk" type="button" onClick={onSeePlans}>
            See plans
          </button>
        </>
      )}
    </p>
  );
}
