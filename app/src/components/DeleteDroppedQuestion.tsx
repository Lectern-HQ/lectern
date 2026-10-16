import { useState } from "react";

import { APP_NAME } from "../job/messages";
import { ConfirmDialog } from "./ConfirmDialog";

/** Asks once, on the first dropped cookies.txt, whether to delete it after use; the
 *  answer becomes a setting. */
export function DeleteDroppedQuestion({ onAnswer }: { onAnswer: (remove: boolean) => void }) {
  const [answered, setAnswered] = useState(false);
  if (answered) return null;
  const answer = (remove: boolean) => {
    setAnswered(true);
    onAnswer(remove);
  };
  return (
    <ConfirmDialog
      title="Delete the cookies.txt after use?"
      body={`It holds your logins. ${APP_NAME} can delete it permanently once the lecture is downloaded, and will do the same with the next ones. You can change this in Settings.`}
      confirmLabel="Delete after use"
      confirmTone="primary"
      keepLabel="Keep the file"
      onConfirm={() => answer(true)}
      onKeep={() => answer(false)}
    />
  );
}
