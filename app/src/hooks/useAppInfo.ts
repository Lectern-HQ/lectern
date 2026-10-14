import { useEffect, useState } from "react";

import { appInfo, type AppInfo } from "../api/tauri";

/**
 * The app's name and version. `undefined` while loading, and `null` when the page runs in
 * a plain browser (`npm run dev`) instead of inside the app.
 */
export function useAppInfo(): AppInfo | null | undefined {
  const [info, setInfo] = useState<AppInfo | null | undefined>(undefined);
  useEffect(() => {
    let current = true;
    appInfo()
      .then((loaded) => current && setInfo(loaded))
      .catch(() => current && setInfo(null));
    return () => {
      current = false;
    };
  }, []);
  return info;
}
