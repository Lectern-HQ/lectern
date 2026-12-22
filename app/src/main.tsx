import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "./App";
import { platform } from "./api/tauri";
import { APP_NAME } from "./job/messages";
import { setPlatform } from "./job/platform";
import "./styles/fonts.css";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/components.css";
import "./styles/legacy.css";
import "./styles/home.css";
import "./styles/lectures.css";
import "./styles/job.css";
import "./styles/transcript.css";
import "./styles/settings.css";
import "./styles/firstRun.css";

/** The element in index.html that React draws into. */
const root = document.getElementById("root");
if (!root) throw new Error("index.html has no #root element");

document.title = APP_NAME;
// The system is named before the first draw, so no screen changes its words after it; if
// Rust cannot say, the window keeps macOS's words.
void platform()
  .then(setPlatform, () => undefined)
  .then(() =>
    createRoot(root).render(
      <StrictMode>
        <App />
      </StrictMode>,
    ),
  );
