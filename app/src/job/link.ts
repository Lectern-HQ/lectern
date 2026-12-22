/** Where a link's query and fragment start, in text that is not a full address. */
const AFTER_PATH = /[?#].*$/s;

/** `link` as the window shows it: its site and path, never its query, which can hold a private
 *  token. */
export function shownLink(link: string): string {
  try {
    const { host, pathname } = new URL(link);
    return `${host}${pathname === "/" ? "" : pathname}`;
  } catch {
    return link.replace(AFTER_PATH, "");
  }
}
