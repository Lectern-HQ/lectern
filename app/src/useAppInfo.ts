import { getName, getVersion } from "@tauri-apps/api/app";
import { useEffect, useState } from "react";

export interface AppInfo {
  /** From `productName` in tauri.conf.json, the only place the name is written. */
  name: string;
  version: string;
}

/**
 * The app's name and version from the Rust side. `undefined` while loading, and `null`
 * when the page runs in a plain browser (`npm run dev`) instead of inside the app.
 */
export function useAppInfo(): AppInfo | null | undefined {
  const [info, setInfo] = useState<AppInfo | null | undefined>(undefined);
  useEffect(() => {
    let current = true;
    Promise.all([getName(), getVersion()])
      .then(([name, version]) => current && setInfo({ name, version }))
      .catch(() => current && setInfo(null));
    return () => {
      current = false;
    };
  }, []);
  return info;
}
