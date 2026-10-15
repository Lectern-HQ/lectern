import { appInfo, type AppInfo } from "../api/tauri";
import { useLoaded } from "./useLoaded";

/** The one thing `useAppInfo` loads; any stable value works as the key. */
const APP = "app";

/**
 * The app's name and version. `undefined` while loading, and `null` when the page runs in
 * a plain browser (`npm run dev`) instead of inside the app.
 */
export function useAppInfo(): AppInfo | null | undefined {
  return useLoaded(APP, appInfo);
}
