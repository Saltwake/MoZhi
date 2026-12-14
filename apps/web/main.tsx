import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "../../packages/react/src/App";
import "../../packages/react/src/globals.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode><App /></StrictMode>,
);
