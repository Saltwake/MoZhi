/**
 * Pure helpers for local export: file naming, directory planning, attachment paths.
 * Kept free of browser APIs so `scripts/export-test.mjs` can test it in Node.
 */

export type ExportScope =
  | { kind: "note"; noteId: string }
  | { kind: "folder"; folderId: string }
  | { kind: "base"; baseId: string };

export type PlanBase = { id: string; name: string };
export type PlanFolder = {
  id: string;
  baseId: string;
  parentId: string | null;
  name: string;
  order: number;
  createdAt?: number;
};
export type PlanNote = {
  id: string;
  baseId: string;
  folderId: string | null;
  title: string;
  content: string;
  tags: string[];
  pinned: boolean;
  createdAt: number;
  updatedAt: number;
  order: number;
};
export type PlanData = { bases: PlanBase[]; folders: PlanFolder[]; notes: PlanNote[] };

export type PlannedNote = {
  noteId: string;
  title: string;
  /** Directory segments relative to the archive root. */
  dir: string[];
  fileName: string;
  attachmentIds: string[];
};

export type PlannedFolder = {
  id: string;
  name: string;
  /** Directory segments relative to the archive root. */
  dir: string[];
  parentId: string | null;
  order: number;
  createdAt?: number;
};

export type ExportPlan = {
  scope: ExportScope["kind"];
  title: string;
  rootName: string;
  baseId: string;
  baseName: string;
  folders: PlannedFolder[];
  /** Every folder directory, including empty ones, as posix paths relative to the root. */
  folderDirs: string[];
  notes: PlannedNote[];
};

export type AttachmentRecord = {
  id: string;
  name: string;
  mime: string;
  sceneId?: string;
};

export type DrawingPlan = {
  pngId: string;
  sceneId: string;
  previewPath: string;
  scenePath: string;
};

export type AssetPlan = {
  /** attachment id -> path relative to the archive root (always under assets/). */
  paths: Map<string, string>;
  missingIds: string[];
  drawings: DrawingPlan[];
  /** png attachment ids that point at a scene record which no longer exists. */
  missingScenePngIds: string[];
};

const MAX_SEGMENT = 80;
const INVALID_CHARS = /[<>:"/\\|?*\u0000-\u001f]/g;
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
const ROOT_RESERVED = new Set(["assets", "drawings", "mozhi-manifest.json"]);
const ATTACHMENT_RE = /attachment:([A-Za-z0-9_-]+)/g;

function stripEdges(s: string): string {
  return s.replace(/^[. ]+|[. ]+$/g, "");
}

function clampChars(s: string, max: number): string {
  const chars = [...s];
  return chars.length <= max ? s : chars.slice(0, max).join("");
}

/** Make one path segment safe for Windows/macOS/Linux without touching the stored name. */
export function sanitizeSegment(raw: string, fallback = "未命名"): string {
  let s = (raw ?? "").replace(INVALID_CHARS, "_").replace(/\s+/g, " ").trim();
  s = stripEdges(s);
  if (!s) s = fallback;
  s = clampChars(s, MAX_SEGMENT);
  s = stripEdges(s) || fallback;
  if (WINDOWS_RESERVED.test(s)) s = `_${s}`;
  return s;
}

/** Split "报告.pdf" into ["报告", ".pdf"]; dotfiles get no extension. */
export function splitExtension(name: string): [string, string] {
  const m = /^(.*?)(\.[A-Za-z0-9]{1,10})$/.exec(name ?? "");
  if (!m || !m[1]) return [name ?? "", ""];
  return [m[1], m[2]];
}

export function sanitizeFileName(raw: string, fallback = "未命名", max = MAX_SEGMENT): string {
  const [base, ext] = splitExtension(raw ?? "");
  const safeExt = ext.replace(INVALID_CHARS, "");
  const stem = sanitizeSegment(base, fallback);
  const room = Math.max(1, max - [...safeExt].length);
  return clampChars(stem, room) + safeExt;
}

function pushUsed(set: Set<string>, name: string) {
  set.add(name.toLowerCase());
}

function freeIndex(base: string, suffixAt: (i: number) => string, used: Set<string>, ext = ""): string {
  let i = 1;
  for (;;) {
    const suffix = i === 1 ? "" : suffixAt(i);
    const room = Math.max(1, MAX_SEGMENT - [...suffix].length - [...ext].length);
    const stem = stripEdges(clampChars(base, room)) || "未命名";
    const candidate = `${stem}${suffix}${ext}`;
    if (!used.has(candidate.toLowerCase())) return candidate;
    i += 1;
  }
}

/** Case-insensitive unique folder name inside one parent directory. */
export function uniqueDirName(base: string, used: Set<string>): string {
  const name = freeIndex(base, (i) => ` (${i})`, used);
  pushUsed(used, name);
  return name;
}

/** Case-insensitive unique file name (extension preserved) inside one directory. */
export function uniqueFileName(base: string, ext: string, used: Set<string>): string {
  const name = freeIndex(base, (i) => ` (${i})`, used, ext);
  pushUsed(used, name);
  return name;
}

/** Values that collide with folders or reserved names at the archive root. */
export function isReservedRootName(name: string): boolean {
  return ROOT_RESERVED.has(name.toLowerCase());
}

export function collectAttachmentIds(content: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const m of content.matchAll(ATTACHMENT_RE)) {
    const id = m[1];
    if (!seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}

export function hasAttachmentRefs(content: string): boolean {
  return /attachment:[A-Za-z0-9_-]+/.test(content);
}

/** Prepend the note title as an H1 unless the body already starts with it. */
export function buildNoteMarkdown(note: { title: string; content: string }): string {
  const content = note.content.replace(/\s+$/, "");
  const title = note.title.trim();
  if (!title) return content ? `${content}\n` : "";
  const firstLine = content.trimStart().split("\n", 1)[0]?.trim() ?? "";
  const normalized = firstLine.replace(/^#\s*/, "");
  if (firstLine.startsWith("#") && normalized === title) {
    return content ? `${content}\n` : "";
  }
  return content ? `# ${title}\n\n${content}\n` : `# ${title}\n`;
}

export function noteMarkdownFileName(title: string): string {
  return sanitizeFileName(title.trim() || "未命名笔记", "未命名笔记", 72).replace(/\.md$/i, "") + ".md";
}

/** Relative markdown path from a note directory to a file under the archive root. */
export function relativePath(fromDir: string[], toPathSegments: string[]): string {
  return [...fromDir.map(() => ".."), ...toPathSegments].join("/");
}

/** Escape characters that would break a markdown link destination. */
export function toMarkdownPath(path: string): string {
  return path
    .replace(/%/g, "%25")
    .replace(/ /g, "%20")
    .replace(/\(/g, "%28")
    .replace(/\)/g, "%29")
    .replace(/#/g, "%23")
    .replace(/\?/g, "%3F")
    .replace(/</g, "%3C")
    .replace(/>/g, "%3E");
}

const ATTACHMENT_IMG_RE = /!\[([^\]]*)\]\(attachment:([A-Za-z0-9_-]+)\)/g;
const ATTACHMENT_LINK_RE = /\[([^\]]+)\]\(attachment:([A-Za-z0-9_-]+)\)/g;

export function rewriteAttachmentLinks(
  content: string,
  noteDir: string[],
  assetPaths: Map<string, string>,
): string {
  const rel = (id: string) => {
    const assetPath = assetPaths.get(id);
    if (!assetPath) return null;
    return toMarkdownPath(relativePath(noteDir, assetPath.split("/")));
  };
  const withImages = content.replace(ATTACHMENT_IMG_RE, (match, alt: string, id: string) => {
    const target = rel(id);
    return target ? `![${alt}](${target})` : match;
  });
  return withImages.replace(ATTACHMENT_LINK_RE, (match, text: string, id: string) => {
    const target = rel(id);
    return target ? `[${text}](${target})` : match;
  });
}

const MIME_EXT: Record<string, string> = {
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/gif": ".gif",
  "image/webp": ".webp",
  "image/svg+xml": ".svg",
  "image/bmp": ".bmp",
  "image/avif": ".avif",
  "application/pdf": ".pdf",
  "application/json": ".json",
  "text/plain": ".txt",
  "text/markdown": ".md",
};

export function attachmentExtension(name: string, mime: string): string {
  const [, ext] = splitExtension(name ?? "");
  if (ext) return ext;
  return MIME_EXT[mime] ?? "";
}

export function assignAssetNames(
  orderedIds: string[],
  records: Map<string, AttachmentRecord>,
): { paths: Map<string, string>; missingIds: string[] } {
  const used = new Set<string>();
  const paths = new Map<string, string>();
  const missingIds: string[] = [];
  for (const id of orderedIds) {
    if (paths.has(id) || missingIds.includes(id)) continue;
    const rec = records.get(id);
    if (!rec) {
      missingIds.push(id);
      continue;
    }
    const ext = attachmentExtension(rec.name, rec.mime);
    const [stemRaw] = splitExtension(rec.name ?? "");
    const stem = sanitizeSegment(stemRaw, "附件");
    const fileName = uniqueFileName(stem, ext, used);
    paths.set(id, `assets/${fileName}`);
  }
  return { paths, missingIds };
}

export function planDrawings(
  orderedIds: string[],
  records: Map<string, AttachmentRecord>,
  assetPaths: Map<string, string>,
): { drawings: DrawingPlan[]; missingScenePngIds: string[]; sceneNames: Map<string, string> } {
  const sceneNames = new Map<string, string>();
  const drawings: DrawingPlan[] = [];
  const missingScenePngIds: string[] = [];
  const seenScenes = new Set<string>();
  for (const id of orderedIds) {
    const rec = records.get(id);
    if (!rec?.sceneId) continue;
    const previewPath = assetPaths.get(id);
    if (!previewPath) continue;
    if (seenScenes.has(rec.sceneId)) continue;
    const scene = records.get(rec.sceneId);
    if (!scene) {
      missingScenePngIds.push(id);
      continue;
    }
    seenScenes.add(rec.sceneId);
    sceneNames.set(rec.sceneId, scene.name || "画板");
    drawings.push({ pngId: id, sceneId: rec.sceneId, previewPath, scenePath: "" });
  }
  return { drawings, missingScenePngIds, sceneNames };
}

export function assignDrawingScenePaths(
  drawings: DrawingPlan[],
  sceneNames: Map<string, string>,
): DrawingPlan[] {
  const used = new Set<string>();
  return drawings.map((d) => {
    const ext = attachmentExtension(sceneNames.get(d.sceneId) ?? "", "application/json") || ".json";
    const [stemRaw] = splitExtension(sceneNames.get(d.sceneId) ?? "");
    const stem = sanitizeSegment(stemRaw, "画板");
    const fileName = uniqueFileName(stem, ext, used);
    return { ...d, scenePath: `drawings/${fileName}` };
  });
}

function byOrder<T extends { order: number; createdAt?: number }>(a: T, b: T): number {
  return a.order - b.order || (a.createdAt ?? 0) - (b.createdAt ?? 0);
}

/**
 * Collect one directory tree. Folder and note names share one case-insensitive
 * namespace because Windows cannot hold a file and a folder with the same name.
 */
function collectTree(
  folders: PlanFolder[],
  notes: PlanNote[],
  rootParentId: string | null,
  reserveRoot: boolean,
): { folders: PlannedFolder[]; folderDirs: string[]; notes: PlannedNote[] } {
  const plannedFolders: PlannedFolder[] = [];
  const folderDirs: string[] = [];
  const plannedNotes: PlannedNote[] = [];

  const walk = (parentId: string | null, dir: string[]) => {
    const used = new Set<string>(
      reserveRoot && dir.length === 0 ? [...ROOT_RESERVED].map((s) => s.toLowerCase()) : [],
    );
    const childFolders = folders.filter((f) => f.parentId === parentId).sort(byOrder);
    const childNotes = notes.filter((n) => n.folderId === parentId).sort(byOrder);

    const dirNames = new Map<string, string>();
    for (const f of childFolders) {
      const dirName = uniqueDirName(sanitizeSegment(f.name, "未命名文件夹"), used);
      dirNames.set(f.id, dirName);
      const childDir = [...dir, dirName];
      folderDirs.push(childDir.join("/"));
      plannedFolders.push({
        id: f.id,
        name: f.name,
        dir: childDir,
        parentId: f.parentId,
        order: f.order,
        createdAt: f.createdAt,
      });
    }
    for (const n of childNotes) {
      const fileName = uniqueFileName(
        noteMarkdownFileName(n.title).replace(/\.md$/i, ""),
        ".md",
        used,
      );
      plannedNotes.push({
        noteId: n.id,
        title: n.title,
        dir,
        fileName,
        attachmentIds: collectAttachmentIds(n.content),
      });
    }
    for (const f of childFolders) walk(f.id, [...dir, dirNames.get(f.id)!]);
  };

  walk(rootParentId, []);
  return { folders: plannedFolders, folderDirs, notes: plannedNotes };
}

/**
 * Build the archive tree from one immutable data snapshot.
 * Names are sanitized and de-duplicated per directory; stored names are never modified.
 */
export function planExport(data: PlanData, scope: ExportScope): ExportPlan {
  const base = data.bases.find((b) => b.id === (scope.kind === "note"
    ? data.notes.find((n) => n.id === scope.noteId)?.baseId
    : scope.kind === "folder"
      ? data.folders.find((f) => f.id === scope.folderId)?.baseId
      : scope.baseId));
  if (!base) throw new Error("找不到要导出的知识库");
  const baseFolders = data.folders.filter((f) => f.baseId === base.id);
  const baseNotes = data.notes.filter((n) => n.baseId === base.id);

  if (scope.kind === "note") {
    const note = data.notes.find((n) => n.id === scope.noteId);
    if (!note) throw new Error("找不到要导出的笔记");
    const rootName = sanitizeSegment(note.title.trim() || "未命名笔记", "未命名笔记");
    const name = noteMarkdownFileName(note.title);
    return {
      scope: "note",
      title: note.title.trim() || "未命名笔记",
      rootName,
      baseId: base.id,
      baseName: base.name,
      folders: [],
      folderDirs: [],
      notes: [{
        noteId: note.id,
        title: note.title,
        dir: [],
        fileName: name,
        attachmentIds: collectAttachmentIds(note.content),
      }],
    };
  }

  if (scope.kind === "folder") {
    const folder = data.folders.find((f) => f.id === scope.folderId);
    if (!folder) throw new Error("找不到要导出的文件夹");
    const rootName = sanitizeSegment(folder.name, "未命名文件夹");
    const tree = collectTree(baseFolders, baseNotes, folder.id, true);
    return {
      scope: "folder",
      title: folder.name || "未命名文件夹",
      rootName,
      baseId: base.id,
      baseName: base.name,
      folders: tree.folders,
      folderDirs: tree.folderDirs,
      notes: tree.notes,
    };
  }

  const rootName = sanitizeSegment(base.name.trim() || "知识库", "知识库");
  const tree = collectTree(baseFolders, baseNotes, null, true);

  return {
    scope: "base",
    title: base.name || "知识库",
    rootName,
    baseId: base.id,
    baseName: base.name,
    folders: tree.folders,
    folderDirs: tree.folderDirs,
    notes: tree.notes,
  };
}
