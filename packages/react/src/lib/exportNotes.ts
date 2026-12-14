import { strToU8, zipSync } from "fflate";
import { getAttachment, loadAttachments } from "./attachments";
import type { Attachment } from "@mozhi/core";
import {
  assignAssetNames,
  assignDrawingScenePaths,
  buildNoteMarkdown,
  hasAttachmentRefs,
  noteMarkdownFileName,
  planDrawings,
  planExport,
  rewriteAttachmentLinks,
  type AttachmentRecord,
  type ExportScope,
  type PlanData,
  type PlannedNote,
} from "@mozhi/core";

export type ExportMissing = {
  id: string;
  reason: "missing" | "missing-scene";
  notes: string[];
};

export type ExportSummary = {
  fileName: string;
  scope: ExportScope["kind"];
  rootName: string;
  noteCount: number;
  folderCount: number;
  assetCount: number;
  drawingCount: number;
  missing: ExportMissing[];
};

function decodeDataUrl(dataUrl: string): Uint8Array {
  const comma = dataUrl.indexOf(",");
  if (comma < 0) return new Uint8Array(0);
  const meta = dataUrl.slice(0, comma);
  const payload = dataUrl.slice(comma + 1);
  if (/;base64/i.test(meta)) {
    try {
      const bin = atob(payload);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
      return out;
    } catch {
      return new Uint8Array(0);
    }
  }
  try {
    return new TextEncoder().encode(decodeURIComponent(payload));
  } catch {
    return new TextEncoder().encode(payload);
  }
}

function downloadBytes(bytes: Uint8Array, fileName: string, mime: string) {
  const blob = new Blob([new Uint8Array(bytes)], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Single-note Markdown download. Attachment links stay as `attachment:ID`, so callers should warn. */
export function downloadNoteMarkdown(note: { title: string; content: string }): {
  fileName: string;
  hasAttachments: boolean;
} {
  const fileName = noteMarkdownFileName(note.title);
  downloadBytes(strToU8(buildNoteMarkdown(note)), fileName, "text/markdown;charset=utf-8");
  return { fileName, hasAttachments: hasAttachmentRefs(note.content) };
}

function notePath(n: PlannedNote): string {
  return [...n.dir, n.fileName].join("/");
}

/**
 * Build and download a ZIP for one note, one folder subtree or a whole base.
 * Reads the passed data snapshot once and all attachments through the existing cache.
 */
export async function exportScopeToZip(
  data: PlanData,
  scope: ExportScope,
): Promise<ExportSummary> {
  const plan = planExport(data, scope);
  const noteById = new Map(data.notes.map((n) => [n.id, n]));

  await loadAttachments();
  const refIds: string[] = [];
  const seen = new Set<string>();
  for (const n of plan.notes) {
    for (const id of n.attachmentIds) {
      if (!seen.has(id)) {
        seen.add(id);
        refIds.push(id);
      }
    }
  }

  const records = new Map<string, Attachment>();
  for (const id of refIds) {
    const att = getAttachment(id);
    if (att) records.set(id, att);
  }
  for (const att of [...records.values()]) {
    if (att.sceneId && !records.has(att.sceneId)) {
      const scene = getAttachment(att.sceneId);
      if (scene) records.set(att.sceneId, scene);
    }
  }

  const usable = new Map<string, AttachmentRecord>();
  for (const [id, att] of records) {
    if (typeof att.dataUrl === "string" && att.dataUrl.includes(",")) {
      usable.set(id, { id, name: att.name, mime: att.mime, sceneId: att.sceneId });
    }
  }

  const { paths: assetPaths, missingIds } = assignAssetNames(refIds, usable);
  const { drawings, missingScenePngIds, sceneNames } = planDrawings(refIds, usable, assetPaths);
  const plannedDrawings = assignDrawingScenePaths(drawings, sceneNames);

  const missingById = new Map<string, ExportMissing>();
  const addMissing = (id: string, reason: ExportMissing["reason"]) => {
    const entry = missingById.get(id) ?? { id, reason, notes: [] };
    entry.reason = reason;
    for (const n of plan.notes) {
      if (n.attachmentIds.includes(id)) {
        const path = notePath(n);
        if (!entry.notes.includes(path)) entry.notes.push(path);
      }
    }
    missingById.set(id, entry);
  };
  for (const id of missingIds) addMissing(id, "missing");
  for (const id of missingScenePngIds) addMissing(id, "missing-scene");
  const missing = [...missingById.values()];

  const root = plan.rootName;
  const files: Record<string, Uint8Array> = {};
  files[`${root}/`] = new Uint8Array(0);
  for (const dir of plan.folderDirs) files[`${root}/${dir}/`] = new Uint8Array(0);

  let assetCount = 0;
  for (const [id, path] of assetPaths) {
    const att = records.get(id);
    if (!att) continue;
    files[`${root}/${path}`] = decodeDataUrl(att.dataUrl);
    assetCount += 1;
  }

  for (const d of plannedDrawings) {
    const scene = records.get(d.sceneId);
    if (!scene) continue;
    files[`${root}/${d.scenePath}`] = decodeDataUrl(scene.dataUrl);
  }

  for (const n of plan.notes) {
    const markdown = rewriteAttachmentLinks(
      buildNoteMarkdown({ title: n.title, content: noteById.get(n.noteId)?.content ?? "" }),
      n.dir,
      assetPaths,
    );
    files[`${root}/${notePath(n)}`] = strToU8(markdown);
  }

  if (assetPaths.size > 0) files[`${root}/assets/`] = new Uint8Array(0);
  if (plannedDrawings.length > 0) files[`${root}/drawings/`] = new Uint8Array(0);

  const usedDirs = new Set(plan.notes.map((n) => n.dir.join("/")));
  const emptyFolders = plan.folderDirs.filter((d) => !usedDirs.has(d));

  const manifest = {
    format: "mozhi-export",
    version: 1,
    exportedAt: new Date().toISOString(),
    scope: { kind: plan.scope, title: plan.title },
    root: plan.rootName,
    base: { id: plan.baseId, name: plan.baseName },
    counts: {
      notes: plan.notes.length,
      folders: plan.folders.length,
      assets: assetCount,
      drawings: plannedDrawings.length,
    },
    folders: plan.folders.map((f) => ({
      id: f.id,
      name: f.name,
      path: f.dir.join("/"),
      parentId: f.parentId,
      order: f.order,
      createdAt: f.createdAt ?? null,
    })),
    emptyFolders,
    notes: plan.notes.map((n) => {
      const src = noteById.get(n.noteId);
      return {
        id: n.noteId,
        title: n.title,
        path: notePath(n),
        directory: n.dir.join("/"),
        tags: src?.tags ?? [],
        pinned: src?.pinned ?? false,
        order: src?.order ?? 0,
        createdAt: src?.createdAt ?? null,
        updatedAt: src?.updatedAt ?? null,
        attachments: n.attachmentIds.map((id) => {
          const rec = usable.get(id);
          return {
            id,
            name: rec?.name ?? null,
            mime: rec?.mime ?? null,
            path: assetPaths.get(id) ?? null,
          };
        }),
      };
    }),
    drawings: plannedDrawings.map((d) => ({
      pngId: d.pngId,
      sceneId: d.sceneId,
      previewPath: d.previewPath,
      scenePath: d.scenePath,
    })),
    missingAttachments: missing,
  };
  files[`${root}/mozhi-manifest.json`] = strToU8(JSON.stringify(manifest, null, 2));

  const zipBytes = zipSync(files, { level: 6 });
  const fileName = `${root}.zip`;
  downloadBytes(zipBytes, fileName, "application/zip");

  return {
    fileName,
    scope: plan.scope,
    rootName: root,
    noteCount: plan.notes.length,
    folderCount: plan.folders.length,
    assetCount,
    drawingCount: plannedDrawings.length,
    missing,
  };
}

export function missingMessage(summary: ExportSummary): string {
  const parts = summary.missing.map((m) => {
    const label = m.notes.length ? m.notes.join("、") : "（无笔记引用）";
    return m.reason === "missing-scene"
      ? `${m.id}（画板源数据缺失，影响：${label}）`
      : `${m.id}（影响：${label}）`;
  });
  return parts.join("；");
}
