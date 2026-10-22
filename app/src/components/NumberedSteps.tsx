import type { ReactNode } from "react";

/** A short list of things to do, each with its number in a dot. */
export function NumberedSteps({ steps }: { steps: ReactNode[] }) {
  return (
    <ol className="numbered">
      {steps.map((step, i) => (
        <li key={i}>
          <span className="num" aria-hidden="true">
            {i + 1}
          </span>
          <span>{step}</span>
        </li>
      ))}
    </ol>
  );
}
