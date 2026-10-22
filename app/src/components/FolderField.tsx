import { useState } from "react";

import { APP_NAME } from "../job/messages";
import { Icon } from "./Icons";

/** Props of {@link FolderField}. */
interface Props {
  /** The folder, as Rust shows it (`~/Documents/...`). */
  folder: string;
  /** Has Rust ask for another folder; resolves to Rust's reason if it refused one. */
  onChange: () => Promise<string | undefined>;
}

/** The output folder, with Change, and a warning when Rust refused the folder picked. */
export function FolderField({ folder, onChange }: Props) {
  const [refused, setRefused] = useState(false);
  const change = () => {
    setRefused(false);
    void onChange().then((problem) => setRefused(problem !== undefined));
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
      {refused && (
        <p className="quiet-line settings-problem" role="alert">
          <Icon name="warning" small />
          {APP_NAME} cannot use that folder. Choose a folder you can write to.
        </p>
      )}
    </div>
  );
}
