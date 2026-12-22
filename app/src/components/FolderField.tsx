import { useState } from "react";

import { APP_NAME } from "../job/messages";
import { Button } from "./Button";
import { SettingRow } from "./SettingRow";

/** Props of {@link FolderField}. */
interface Props {
  /** The folder, as Rust shows it (`~/Documents/...`). */
  folder: string;
  /** Has Rust ask for another folder; resolves to Rust's reason if it refused one. */
  onChange: () => Promise<string | undefined>;
}

/** The folder transcripts are saved in, with Change, and a warning when Rust refused the folder picked. */
export function FolderField({ folder, onChange }: Props) {
  const [refused, setRefused] = useState(false);
  const change = () => {
    setRefused(false);
    void onChange().then((problem) => setRefused(problem !== undefined));
  };
  return (
    <>
      <SettingRow label="Save transcripts in" note={folder}>
        <Button onClick={change}>Change</Button>
      </SettingRow>
      {refused && (
        <p className="problem setting-problem" role="alert">
          {APP_NAME} cannot use that folder. Choose a folder you can write to.
        </p>
      )}
    </>
  );
}
