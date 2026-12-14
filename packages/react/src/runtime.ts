import { useSyncExternalStore } from "react";
import type { EmbedOptions, MozhiWindow } from "./options";

// Each mounted frame has its own JS realm. The standalone app has no bridge.
export const bridge = (window as MozhiWindow).__mozhiBridge;
export const initialOptions = bridge?.options;
export const editorOnly = initialOptions?.mode === "editor";
export const graphOnly = initialOptions?.mode === "graph";
export const notebook = initialOptions?.mode === "notebook" ? initialOptions : undefined;
export const features = {
  ai: true, graph: true, drawing: true, export: true, sidebar: true, ...notebook?.features,
};

const listeners = new Set<() => void>();
if (bridge) bridge.update = (next: EmbedOptions) => {
  bridge.options = next;
  listeners.forEach(listener => listener());
};
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export function useOptions() {
  return useSyncExternalStore(subscribe, () => bridge?.options);
}
export function reportError(error: unknown) {
  bridge?.options.onError?.(error);
}

// Keep the original standalone keys intact. Stateless views never persist host content.
const prefix = notebook ? "mozhi:" + encodeURIComponent(notebook.workspaceId) + ":" : "";
const temporary = new Map<string, string>();
export const preferences = {
  getItem(key: string) {
    if (temporary.has(key)) return temporary.get(key)!;
    if (editorOnly || graphOnly) return null;
    try { return window.localStorage.getItem(prefix + key); }
    catch { return null; }
  },
  setItem(key: string, value: string) {
    if (!editorOnly && !graphOnly) {
      try { window.localStorage.setItem(prefix + key, value); return; }
      catch (error) { reportError(error); }
    }
    temporary.set(key, value);
  },
};
