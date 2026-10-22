import { Icon } from "./Icons";
import { NumberedSteps } from "./NumberedSteps";

/** How to log in with a cookies.txt, shown while its switch is on. */
export function CookiesGuide() {
  return (
    <section className="cookies-guide t-small" aria-label="Log in with a cookies.txt">
      <NumberedSteps
        steps={[
          "In your browser, open any lecture on the site.",
          <>
            Export the cookies of that tab as a <span className="code">cookies.txt</span> (Netscape format) with a
            browser extension made for it.
          </>,
          <>
            You can also drop a <span className="code">cookies.txt</span> anywhere in this window.
          </>,
        ]}
      />
      <div className="cookies-drop" role="img" aria-label="Drop zone for a cookies.txt file">
        <Icon name="download" small />
        <span className="strong">Drop your cookies.txt here</span>
      </div>
    </section>
  );
}
