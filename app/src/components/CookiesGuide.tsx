import { APP_NAME } from "../job/messages";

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
        <li>Drop the file on this window. {APP_NAME} reads only the lecture site's cookies from it.</li>
      </ol>
    </details>
  );
}
