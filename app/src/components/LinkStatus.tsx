import type { LinkCheck, LinkProblem } from "../api/tauri";
import { sentence } from "../job/messages";
import { Icon, type IconName } from "./Icons";

/** An example of a lecture link, shown before the first transcript. */
const EXAMPLE_LINK = "https://mediaserver.unige.ch/play/311754";

/** Props of {@link LinkStatus}. */
interface Props {
  /** The link as typed, trimmed. */
  link: string;
  /** Rust's check of the link: `undefined` while checking, `null` when it failed. */
  check: LinkCheck | null | undefined;
  /** Why Rust refused the last dropped file, a whole sentence, if it did. */
  refused?: string;
  /** Whether to show an example link while the field is empty (nothing transcribed yet). */
  example?: boolean;
}

/** The line under the link: a refused drop, the link check (checking, fine or why not), or
 *  an example link before the first transcript. */
export function LinkStatus({ link, check, refused, example }: Props) {
  if (refused) return <Line icon="error" tone="err" text={refused} alert />;
  if (!link) return example ? <p className="t-cap link-status">Example: {EXAMPLE_LINK}</p> : null;
  if (check === undefined) {
    return (
      <p className="quiet-line link-status">
        <span className="spin spin-sm" aria-hidden="true" />
        Checking the link…
      </p>
    );
  }
  if (check === null) return null;
  if (check.kind === "usable") return <Line icon="check" tone="ok" text="The link looks fine." />;
  return (
    <Line
      icon="warning"
      tone="warn"
      text={`${problemWords(check.problem)} Paste the address from the top bar of your browser.`}
      alert
    />
  );
}

/** What the window says for each kind of link problem, the first sentence of the line. */
function problemWords(problem: LinkProblem): string {
  return problem.kind === "notALink" ? "This is not a link." : sentence(problem.reason);
}

/** One status line with its colored icon; an alert for problems. */
function Line({ icon, tone, text, alert }: { icon: IconName; tone: string; text: string; alert?: boolean }) {
  return (
    <p className="quiet-line link-status" role={alert ? "alert" : undefined}>
      <span className={`link-status-icon tone-${tone}`}>
        <Icon name={icon} small />
      </span>
      {text}
    </p>
  );
}
