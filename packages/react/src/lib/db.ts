import { createIndexedDBStorage, createMemoryStorage, type Collection } from "@mozhi/core";
import { toast } from "sonner";
import { bridge, editorOnly, graphOnly, notebook, reportError } from "../runtime";
export { uid } from "@mozhi/core";

export const storage = notebook?.storage ?? (editorOnly || graphOnly
  ? createMemoryStorage()
  : createIndexedDBStorage(notebook ? "mozhi-db:" + encodeURIComponent(notebook.workspaceId) : "mozhi-db"));

export const getAllItems = storage.getAllItems.bind(storage);

// Serializing writes also protects hosts with asynchronous, out-of-order HTTP responses.
let pending = Promise.resolve();
function enqueue(write: () => Promise<void>) {
  const task = pending.then(write);
  pending = task.catch(error => {
    toast.error("保存失败，请检查存储服务后重试");
    reportError(error);
  });
  return task;
}
export function putItem<T extends { id: string }>(store: Collection, item: T) {
  return enqueue(() => storage.putItem(store, item));
}
export function bulkPut<T extends { id: string }>(store: Collection, items: T[]) {
  return enqueue(() => storage.bulkPut(store, items));
}
export function deleteItem(store: Collection, id: string) {
  return enqueue(() => storage.deleteItem(store, id));
}
export function disposeStorage() {
  if (!notebook?.storage) void pending.then(() => storage.close?.());
}
export function notifyNote(note: import("@mozhi/core").Note) {
  const opts = bridge?.options;
  if (opts?.mode === "notebook") opts.onNoteChange?.(structuredClone(note));
}
