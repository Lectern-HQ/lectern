import { getName, getVersion } from "@tauri-apps/api/app";

// The app's name comes from tauri.conf.json (productName), the only place it is written.
async function showAppInfo(): Promise<void> {
  const name = document.querySelector<HTMLElement>("#app-name");
  const version = document.querySelector<HTMLElement>("#version");
  try {
    const appName = await getName();
    document.title = appName;
    if (name) name.textContent = appName;
    if (version) version.textContent = `Version ${await getVersion()}`;
  } catch {
    // Opened in a plain browser (npm run dev) rather than inside the app.
    if (version) version.textContent = "Preview outside the app";
  }
}

void showAppInfo();
