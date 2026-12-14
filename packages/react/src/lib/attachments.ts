import { getAllItems, putItem, uid } from "./db";
import type { Attachment } from "@mozhi/core";

const cache = new Map<string, Attachment>();
let version = 0;
let loaded = false;
const listeners = new Set<() => void>();

function emit() {
  version += 1;
  for (const l of listeners) l();
}

export function subscribeAttachments(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export function attachmentVersion(): number {
  return version;
}

export async function loadAttachments(): Promise<void> {
  if (loaded) return;
  const rows = await getAllItems<Attachment>("attachments");
  for (const a of rows) cache.set(a.id, a);
  loaded = true;
  emit();
}

export function getAttachment(id: string): Attachment | undefined {
  return cache.get(id);
}

export function readAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export async function saveAttachment(
  blob: Blob,
  name: string,
  extra?: { sceneId?: string },
): Promise<Attachment> {
  const dataUrl = await readAsDataUrl(blob);
  const att: Attachment = {
    id: uid("att"),
    name,
    mime: blob.type || "application/octet-stream",
    dataUrl,
    createdAt: Date.now(),
    ...extra,
  };
  await putItem("attachments", att);
  cache.set(att.id, att);
  emit();
  return att;
}

/** Overwrite an existing attachment's payload (used when re-saving a diagram). */
export async function updateAttachmentData(
  id: string,
  blob: Blob,
): Promise<Attachment | undefined> {
  const prev = cache.get(id);
  if (!prev) return undefined;
  const dataUrl = await readAsDataUrl(blob);
  const next: Attachment = { ...prev, dataUrl, mime: blob.type || prev.mime };
  await putItem("attachments", next);
  cache.set(id, next);
  emit();
  return next;
}

export function imageMarkdown(att: Attachment, alt = "图片"): string {
  return `![${alt}](attachment:${att.id})`;
}

export async function downloadAttachment(att: Attachment): Promise<void> {
  const res = await fetch(att.dataUrl);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = att.name || "下载";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const IMAGE_EXT = /\.(png|jpe?g|gif|webp|bmp|svg|avif|ico)$/i;

export function isImageFile(file: File): boolean {
  return file.type.startsWith("image/") || IMAGE_EXT.test(file.name);
}