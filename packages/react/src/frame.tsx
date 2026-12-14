import { createRoot } from "react-dom/client";
import App from "./App";
import css from "./globals.css?inline";
import { bridge } from "./runtime";
import { disposeStorage } from "./lib/db";

if (bridge) {
  const style = document.createElement("style");
  if (bridge.options.nonce) style.nonce = bridge.options.nonce;
  style.textContent = css;
  document.head.append(style);
  const root = createRoot(document.getElementById("root")!);
  root.render(<App />);
  const channel = bridge;
  channel.dispose = () => {
    root.unmount();
    disposeStorage();
    delete channel.update;
    delete channel.dispose;
  };
}
