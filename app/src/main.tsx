import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "./App";
import { APP_NAME } from "./job/messages";
import "./styles/fonts.css";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/components.css";
import "./styles/screens.css";

/** The element in index.html that React draws into. */
const root = document.getElementById("root");
if (!root) throw new Error("index.html has no #root element");

document.title = APP_NAME;
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
