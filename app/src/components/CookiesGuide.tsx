import { Icon } from "./Icons";

/** How to log in with a cookies.txt, for a browser Lectern cannot read. */
export function CookiesGuide() {
  return (
    <details className="cookies-guide t-small text2">
      <summary>Log in with a cookies.txt instead</summary>
      <ol>
        <li>In your browser, open any lecture on the site.</li>
        <li>
          Export the cookies of that tab as a <span className="code">cookies.txt</span> (Netscape format) with a browser
          extension made for it.
        </li>
        <li>
          You can also drop a <span className="code">cookies.txt</span> anywhere in this window.
        </li>
      </ol>
      <div className="cookies-drop" role="img" aria-label="Drop zone for a cookies.txt file">
        <Icon name="download" />
        <span className="strong">Drop your cookies.txt here</span>
      </div>
    </details>
  );
}
