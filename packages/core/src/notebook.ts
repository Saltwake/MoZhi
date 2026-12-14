import { uid, type StorageAdapter } from "./db.js";
import { BASE_COLORS, type Base, type Folder, type Note, type AppData } from "./types.js";

export function newBase(order: number, name = "我的知识库", icon = "book", color?: string): Base {
  return { id: uid("base"), name: name.trim() || "未命名知识库", icon, order,
    color: color ?? BASE_COLORS[order % BASE_COLORS.length], createdAt: Date.now() };
}

export function newFolder(order: number, baseId: string, parentId: string | null, name: string): Folder {
  return { id: uid("folder"), baseId, parentId, name: name.trim() || "新建文件夹", order, createdAt: Date.now() };
}

export function newNote(order: number, baseId: string, folderId: string | null, title = "未命名笔记"): Note {
  const now = Date.now();
  return { id: uid("note"), baseId, folderId, title, content: "", tags: [], pinned: false,
    createdAt: now, updatedAt: now, order };
}

export function updateNoteData(note: Note, patch: Partial<Note>): Note {
  return { ...note, ...patch, id: note.id, updatedAt: Date.now() };
}

export function removeFolder(data: AppData, id: string) {
  const target = data.folders.find(f => f.id === id);
  if (!target) return;
  const descendants = new Set([id]);
  let previousSize = 0;
  while (previousSize !== descendants.size) {
    previousSize = descendants.size;
    for (const f of data.folders) if (f.parentId && descendants.has(f.parentId)) descendants.add(f.id);
  }
  const removedFolders = data.folders.filter(f => descendants.has(f.id));
  const movedNotes = data.notes.filter(n => n.folderId && descendants.has(n.folderId))
    .map(n => ({ ...n, folderId: target.parentId }));
  return { target, descendantIds: descendants, removedFolders, movedNotes };
}

/** A single initialization per caller, including seeding and metadata. */
export async function loadNotebook(storage: StorageAdapter, seed?: () => AppData): Promise<AppData> {
  const data = await storage.loadAll();
  if (data.bases.length || data.notes.length || data.folders.length || await storage.getMeta("seeded")) return data;
  const first = seed?.() ?? { bases: [newBase(0)], folders: [], notes: [] };
  await storage.bulkPut("bases", first.bases);
  await storage.bulkPut("folders", first.folders);
  await storage.bulkPut("notes", first.notes);
  await storage.setMeta("seeded", true);
  return first;
}
