import { getVersion } from "@tauri-apps/api/app";

// Shows the app version, which proves the front end can talk to the Rust side.
async function showVersion(): Promise<void> {
  const label = document.querySelector<HTMLElement>("#version");
  if (!label) return;
  try {
    label.textContent = `Version ${await getVersion()}`;
  } catch {
    // Opened in a plain browser (npm run dev) rather than inside the app.
    label.textContent = "Preview outside the app";
  }
}

void showVersion();
