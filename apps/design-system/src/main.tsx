import { fontStore } from "@maltor/ui/fonts/store";
import { themeStore } from "@maltor/ui/theme";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "./app";
import "./i18n";

import "./index.css";

// Synchronously apply persisted theme and font DOM attributes before first React render (Option A, CSP-safe).
themeStore.getSnapshot();
fontStore.initialize();

const rootElement = document.querySelector("#root");
if (rootElement === null) {
  throw new Error("Missing #root mount element");
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>
);
