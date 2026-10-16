import { useState } from "react";

import { sentence } from "../job/messages";

/** Props of {@link FolderField}. */
interface Props {
  /** The folder, as Rust shows it (`~/Documents/...`). */
  folder: string;
  /** Has Rust ask for another folder; resolves to Rust's reason if it refused one. */
  onChange: () => Promise<string | undefined>;
}

/** The output folder, with Change, and why Rust refused a folder if it did. */
export function FolderField({ folder, onChange }: Props) {
  const [problem, setProblem] = useState<string>();
  const change = () => {
    setProblem(undefined);
    void onChange().then(setProblem);
  };
  return (
    <div>
      <span className="label">Output folder</span>
      <div className="settings-folder-row">
        <div className="field code settings-folder">{folder}</div>
        <button className="btn" type="button" onClick={change}>
          Change
        </button>
      </div>
      {problem && (
        <p className="t-cap settings-problem" role="alert">
          {sentence(problem)}
        </p>
      )}
    </div>
  );
}
