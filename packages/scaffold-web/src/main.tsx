import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { forgetStoredToken } from "./api";
import { App } from "./App";
import "./styles.css";

// The app signs in with a session cookie now (PLAT-17); drop a token an older version stored.
forgetStoredToken();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
