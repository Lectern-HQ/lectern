import { Icon } from "./Icons";
import { APP_NAME } from "../job/messages";

/** Props of {@link AwakeNote}. */
interface Props {
  /** What Lectern is doing, for example "works" or "downloads". */
  activity: string;
}

/** The footer line that says the computer stays awake while Lectern is busy. */
export function AwakeNote({ activity }: Props) {
  return (
    <div className="foot-line">
      <Icon name="clock" small />
      Your computer stays awake while {APP_NAME} {activity}.
    </div>
  );
}
