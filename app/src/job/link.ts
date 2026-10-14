/** Checks what the user pasted before a job starts. Only `https` links are accepted. */

/** Either the usable link and its host, or why the text is not usable. */
export type LinkCheck =
  | { ok: true; link: string; host: string }
  | { ok: false; reason: "empty" | "not-https" | "not-a-link" };

/** Whether `text` is a usable lecture link, and its host if so. */
export function checkLink(text: string): LinkCheck {
  const link = text.trim();
  if (link === "") return { ok: false, reason: "empty" };
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return { ok: false, reason: "not-a-link" };
  }
  if (url.protocol !== "https:") return { ok: false, reason: "not-https" };
  if (url.username || url.password || url.hostname === "") return { ok: false, reason: "not-a-link" };
  return { ok: true, link, host: url.hostname.toLowerCase() };
}

/** What to show under the link line when the text is not a usable link. */
export function linkProblem(check: LinkCheck): string | undefined {
  if (check.ok || check.reason === "empty") return undefined;
  return check.reason === "not-https"
    ? "Lectern opens https links only. Copy the address from your browser's top bar."
    : "This does not look like a link. Copy the lecture's address from your browser's top bar.";
}
