/** What follows a link's path: its query, its fragment or a path parameter (`;jsessionid=...`). */
const AFTER_PATH = /[?#;].*$/s;

/** `link` as the window shows it: its site and path, never what follows, which can hold a private
 *  token. */
export function shownLink(link: string): string {
  try {
    const { host, pathname } = new URL(link);
    return `${host}${pathname === "/" ? "" : pathname.replace(AFTER_PATH, "")}`;
  } catch {
    return link.replace(AFTER_PATH, "");
  }
}
