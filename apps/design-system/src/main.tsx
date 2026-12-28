import { fontStore } from "@maltor/ui/fonts/store";
import "@maltor/ui/theme";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "./app";

import "./index.css";

// Importing @maltor/ui/theme synchronously applies persisted theme attributes before first React render (Option A, CSP-safe).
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
