import { useId, type ReactNode } from "react";

import type { QueuedLecture, SkippedLecture } from "../api/tauri";
import { useFocusWhenRowGoes } from "../hooks/useFocusWhenRowGoes";
import { failureMessage } from "../job/failures";
import { shownLink } from "../job/link";
import { IconButton } from "./IconButton";

/** Props of {@link NextLectures}. */
interface NextProps {
  /** The lectures that wait their turn, in order. */
  lectures: readonly QueuedLecture[];
  /** Takes one out of the list. */
  onRemove: (id: number) => void;
}

/** The lectures that wait their turn. */
export function NextLectures({ lectures, onRemove }: NextProps) {
  return (
    <Section title="Next" count={lectures.length}>
      <ol className="queue-rows">
        {lectures.map(({ id, link }) => (
          <li className="queue-row" key={id}>
            <span className="queue-link">{shownLink(link)}</span>
            <IconButton icon="close" small label={`Remove ${shownLink(link)}`} onClick={() => onRemove(id)} />
          </li>
        ))}
      </ol>
    </Section>
  );
}

/** Props of {@link DidNotWork}. */
interface SkippedProps {
  /** The lectures that were skipped. */
  lectures: readonly SkippedLecture[];
  /** Forgets one. */
  onRemove: (id: number) => void;
}

/** The lectures that were skipped, each with why. */
export function DidNotWork({ lectures, onRemove }: SkippedProps) {
  return (
    <Section title="Did not work" count={lectures.length}>
      <ul className="queue-rows">
        {lectures.map(({ id, link, failure }) => (
          <li className="queue-row queue-skipped" key={id}>
            <div className="queue-text">
              <div className="queue-link">{shownLink(link)}</div>
              <div className="queue-why">{failureMessage(failure).short}</div>
            </div>
            <IconButton icon="close" small label={`Remove ${shownLink(link)}`} onClick={() => onRemove(id)} />
          </li>
        ))}
      </ul>
    </Section>
  );
}

/** Props of {@link Section}. */
interface SectionProps {
  /** Its heading, which takes the focus when a row goes with it. */
  title: string;
  /** How many rows it has; without any, it is not drawn. */
  count: number;
  /** Its rows. */
  children: ReactNode;
}

/** A titled part of the list of lectures. */
function Section({ title, count, children }: SectionProps) {
  const id = useId();
  const heading = useFocusWhenRowGoes<HTMLHeadingElement>(count);
  if (count === 0) return null;
  return (
    <section className="queue" aria-labelledby={id}>
      <h2 id={id} ref={heading} tabIndex={-1}>
        {title}
      </h2>
      {children}
    </section>
  );
}
