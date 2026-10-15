import { checkLink, type LinkCheck } from "../api/tauri";
import { useLoaded } from "./useLoaded";

/** Wait this long after the last key before checking the link. */
export const LINK_CHECK_DELAY_MS = 400;

/**
 * Whether `link` can be used and which browser is logged in to its site. `undefined` while
 * checking (or with no link), `null` when the check failed: the job reports the reason if
 * the user goes ahead.
 */
export function useLinkCheck(link: string | undefined): LinkCheck | null | undefined {
  return useLoaded(link, checkLink, LINK_CHECK_DELAY_MS);
}
