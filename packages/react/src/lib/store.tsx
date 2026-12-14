import { preferences } from "../runtime";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { toast } from "sonner";
import type {
  AppData,
  AiAction,
  Base,
  Folder,
  Note,
  SortMode,
  ThemeMode,
  ViewMode,
} from "@mozhi/core";
import { loadNotebook, newBase, newFolder, newNote, updateNoteData, removeFolder } from "@mozhi/core";
import { bridge, editorOnly, graphOnly, initialOptions, reportError, useOptions, features } from "../runtime";
import {
  bulkPut,
  deleteItem,
  storage,
  notifyNote,
  putItem,
} from "./db";
import { loadAttachments } from "./attachments";

export const AI_WIDTH_KEY = "mozhi-ai-width";

export function readAiWidth(): number {
  try {
    const v = Number(preferences.getItem(AI_WIDTH_KEY));
    if (Number.isFinite(v) && v > 0 && v <= 4096) return v;
  } catch {
    /* fall through to default */
  }
  return 400;
}

export const SIDE_WIDTH_KEY = "mozhi-explorer-width";

export function readSideWidth(): number {
  try {
    const v = Number(preferences.getItem(SIDE_WIDTH_KEY));
    if (Number.isFinite(v) && v >= 160 && v <= 2048) return v;
  } catch {
    /* fall through to default */
  }
  return 256;
}

function readOpenTabs(): string[] {
  try {
    const v = JSON.parse(preferences.getItem("mozhi-open-tabs") ?? "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export type UIState = {
  activeBaseId: string | null;
  activeNoteId: string | null;
  folderFilter: string | null;
  tagFilter: string | null;
  query: string;
  sort: SortMode;
  view: ViewMode;
  theme: ThemeMode;
  aiOpen: boolean;
  aiAction: AiAction;
  aiWidth: number;
  sidebarOpen: boolean;
  explorerOpen: boolean;
  listOpen: boolean;
  sideTab: "files" | "search";
  sideWidth: number;
  openTabs: string[];
  graphOpen: boolean;
  drawingOpen: boolean;
  drawingNoteId: string | null;
  drawingSceneId: string | null;
  revealFolderId: string | null;
};

const initialUI: UIState = {
  activeBaseId: null,
  activeNoteId: null,
  folderFilter: null,
  tagFilter: null,
  query: "",
  sort: "updated",
  view: "split",
  theme: "light",
  aiOpen: false,
  aiAction: "chat",
  aiWidth: readAiWidth(),
  sidebarOpen: false,
  explorerOpen: true,
  listOpen: true,
  sideTab: "files",
  sideWidth: readSideWidth(),
  openTabs: [],
  graphOpen: false,
  drawingOpen: false,
  drawingNoteId: null,
  drawingSceneId: null,
  revealFolderId: null,
};

type Store = {
  loading: boolean;
  data: AppData;
  ui: UIState;
  patchUi: (p: Partial<UIState>) => void;
  selectBase: (id: string) => void;
  selectNote: (id: string) => void;
  closeTab: (id: string) => void;
  createBase: (name: string, icon?: string, color?: string) => string;
  updateBase: (id: string, patch: Partial<Base>) => void;
  deleteBase: (id: string) => void;
  createFolder: (baseId: string, parentId: string | null, name: string) => string;
  updateFolder: (id: string, patch: Partial<Folder>) => void;
  deleteFolder: (id: string) => void;
  createNote: (baseId: string, folderId: string | null, title?: string) => string;
  updateNote: (id: string, patch: Partial<Note>) => void;
  deleteNote: (id: string) => void;
  moveNote: (id: string, folderId: string | null) => void;
  togglePin: (id: string) => void;
  reorderNote: (id: string, targetId: string) => void;
  setTheme: (t: ThemeMode) => void;
  openAi: (action?: AiAction) => void;
  openGraph: () => void;
  openDrawing: (noteId: string | null, sceneId?: string | null) => void;
};

const StoreContext = createContext<Store | null>(null);

function applyTheme(theme: ThemeMode) {
  const root = document.documentElement;
  const dark =
    theme === "dark" ||
    (theme === "system" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches);
  root.dataset.theme = dark ? "dark" : "light";
}

// Earlier builds defaulted to "system", which rendered dark on dark-OS machines.
// Migrate that implicit default to light once; explicit later choices are kept.
function readInitialTheme(): ThemeMode {
  const stored = preferences.getItem("mozhi-theme") as ThemeMode | null;
  if (!preferences.getItem("mozhi-theme-light-default")) {
    preferences.setItem("mozhi-theme-light-default", "1");
    if (!stored || stored === "system") {
      preferences.setItem("mozhi-theme", "light");
      return "light";
    }
  }
  return stored || "light";
}

// Shared across StrictMode's double-mounted effect so storage initializes once.
let initPromise: Promise<AppData> | null = null;

function initData(): Promise<AppData> {
  if (!initPromise) {
    initPromise = (async () => {
      if (editorOnly || graphOnly) return { bases: [], notes: [], folders: [] };
      const loaded = await loadNotebook(storage);
      await loadAttachments();
      return loaded;
    })();
  }
  return initPromise;
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const options = useOptions();
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<AppData>({ bases: [], folders: [], notes: [] });
  const [ui, setUi] = useState<UIState>(() => ({
    ...initialUI,
    theme: initialOptions?.theme ?? readInitialTheme(),
    view: initialOptions?.mode === "editor" ? initialOptions.initialView ?? "split" : (preferences.getItem("mozhi-view") as ViewMode) || "split",
    explorerOpen: features.sidebar && preferences.getItem("mozhi-explorer-open") !== "0",
    sideTab: preferences.getItem("mozhi-side-tab") === "search" ? "search" : "files",
    openTabs: readOpenTabs(),
  }));
  const dataRef = useRef(data);
  dataRef.current = data;

  useEffect(() => {
    let alive = true;
    (async () => {
      const next = await initData();
      if (!alive) return;
      setData(next);
      const firstBase = next.bases.slice().sort((a, b) => a.order - b.order)[0];
      const firstNote = firstBase
        ? next.notes
            .filter((n) => n.baseId === firstBase.id)
            .sort((a, b) => b.updatedAt - a.updatedAt)[0]
        : undefined;
      setUi((u) => ({
        ...u,
        activeBaseId: firstBase?.id ?? null,
        activeNoteId: firstNote?.id ?? null,
        openTabs: (() => {
          const ids = new Set(next.notes.map((n) => n.id));
          const tabs = u.openTabs.filter((t) => ids.has(t));
          if (firstNote && !tabs.includes(firstNote.id)) tabs.unshift(firstNote.id);
          return tabs;
        })(),
      }));
      setLoading(false);
    })().catch(error => {
      if (!alive) return;
      reportError(error);
      setFailed(true);
    });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (options?.theme) setUi(u => ({ ...u, theme: options.theme! }));
  }, [options?.theme]);

  useEffect(() => {
    if (!loading && !editorOnly && !graphOnly && storage.isMemoryMode?.()) {
      toast.warning("正在使用内存存储，关闭页面前请先导出笔记");
    }
  }, [loading]);

  useEffect(() => {
    applyTheme(ui.theme);
    preferences.setItem("mozhi-theme", ui.theme);
    if (ui.theme !== "system") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => applyTheme("system");
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [ui.theme]);

  useEffect(() => {
    preferences.setItem("mozhi-view", ui.view);
  }, [ui.view]);

  useEffect(() => {
    preferences.setItem("mozhi-explorer-open", ui.explorerOpen ? "1" : "0");
  }, [ui.explorerOpen]);

  useEffect(() => {
    preferences.setItem("mozhi-side-tab", ui.sideTab);
  }, [ui.sideTab]);

  useEffect(() => {
    preferences.setItem(SIDE_WIDTH_KEY, String(ui.sideWidth));
  }, [ui.sideWidth]);

  useEffect(() => {
    preferences.setItem("mozhi-open-tabs", JSON.stringify(ui.openTabs));
  }, [ui.openTabs]);

  const patchUi = useCallback((p: Partial<UIState>) => {
    setUi((u) => ({ ...u, ...p }));
  }, []);

  const selectBase = useCallback((id: string) => {
    const notes = dataRef.current.notes
      .filter((n) => n.baseId === id)
      .sort((a, b) => b.updatedAt - a.updatedAt);
    setUi((u) => ({
      ...u,
      activeBaseId: id,
      folderFilter: null,
      tagFilter: null,
      query: "",
      activeNoteId: notes[0]?.id ?? null,
      sidebarOpen: false,
      listOpen: true,
    }));
  }, []);

  const selectNote = useCallback((id: string) => {
    const opts = bridge?.options;
    if (opts && opts.mode !== "editor") opts.onSelectNote?.(id);
    const note = dataRef.current.notes.find((n) => n.id === id);
    setUi((u) => ({
      ...u,
      activeNoteId: id,
      activeBaseId: note ? note.baseId : u.activeBaseId,
      folderFilter: null,
      listOpen: false,
      openTabs: u.openTabs.includes(id) ? u.openTabs : [...u.openTabs, id],
    }));
  }, []);

  const closeTab = useCallback((id: string) => {
    setUi((u) => {
      const tabs = u.openTabs.filter((t) => t !== id);
      let active = u.activeNoteId;
      let listOpen = u.listOpen;
      if (active === id) {
        const idx = u.openTabs.indexOf(id);
        active = tabs[Math.min(idx, tabs.length - 1)] ?? null;
        if (!active) listOpen = true;
      }
      return { ...u, openTabs: tabs, activeNoteId: active, listOpen };
    });
  }, []);

  const createBase = useCallback(
    (name: string, icon = "book", color?: string) => {
      const base = newBase(dataRef.current.bases.length, name, icon, color);
      const id = base.id;
      setData((d) => ({ ...d, bases: [...d.bases, base] }));
      void putItem("bases", base);
      setUi((u) => ({ ...u, activeBaseId: id, activeNoteId: null, folderFilter: null, tagFilter: null }));
      return id;
    },
    [],
  );

  const updateBase = useCallback((id: string, patch: Partial<Base>) => {
    setData((d) => {
      const bases = d.bases.map((b) => (b.id === id ? { ...b, ...patch } : b));
      const updated = bases.find((b) => b.id === id);
      if (updated) void putItem("bases", updated);
      return { ...d, bases };
    });
  }, []);

  const deleteBase = useCallback((id: string) => {
    const d = dataRef.current;
    const removedBase = d.bases.find((b) => b.id === id);
    const removedFolders = d.folders.filter((f) => f.baseId === id);
    const removedNotes = d.notes.filter((n) => n.baseId === id);
    setData((cur) => ({
      bases: cur.bases.filter((b) => b.id !== id),
      folders: cur.folders.filter((f) => f.baseId !== id),
      notes: cur.notes.filter((n) => n.baseId !== id),
    }));
    void deleteItem("bases", id);
    removedFolders.forEach((f) => void deleteItem("folders", f.id));
    removedNotes.forEach((n) => void deleteItem("notes", n.id));
    setUi((u) => {
      const remaining = dataRef.current.bases.filter((b) => b.id !== id);
      const nextBase = u.activeBaseId === id ? remaining[0]?.id ?? null : u.activeBaseId;
      const removedIds = new Set(removedNotes.map((n) => n.id));
      return { ...u, activeBaseId: nextBase, activeNoteId: null, openTabs: u.openTabs.filter((t) => !removedIds.has(t)) };
    });
    toast(`已删除知识库「${removedBase?.name ?? ""}」`, {
      action: {
        label: "撤销",
        onClick: () => {
          setData((cur) => ({
            bases: removedBase ? [...cur.bases, removedBase] : cur.bases,
            folders: [...cur.folders, ...removedFolders],
            notes: [...cur.notes, ...removedNotes],
          }));
          if (removedBase) void putItem("bases", removedBase);
          void bulkPut("folders", removedFolders);
          void bulkPut("notes", removedNotes);
        },
      },
    });
  }, []);

  const createFolder = useCallback(
    (baseId: string, parentId: string | null, name: string) => {
      const folder = newFolder(dataRef.current.folders.filter(f => f.baseId === baseId).length, baseId, parentId, name);
      const id = folder.id;
      setData((d) => ({ ...d, folders: [...d.folders, folder] }));
      void putItem("folders", folder);
      return id;
    },
    [],
  );

  const updateFolder = useCallback((id: string, patch: Partial<Folder>) => {
    setData((d) => {
      const folders = d.folders.map((f) => (f.id === id ? { ...f, ...patch } : f));
      const updated = folders.find((f) => f.id === id);
      if (updated) void putItem("folders", updated);
      return { ...d, folders };
    });
  }, []);

  const deleteFolder = useCallback((id: string) => {
    const d = dataRef.current;
    const removal = removeFolder(d, id);
    if (!removal) return;
    const { target, descendantIds, removedFolders, movedNotes } = removal;
    setData((cur) => ({
      ...cur,
      folders: cur.folders.filter((f) => !descendantIds.has(f.id)),
      notes: cur.notes.map((n) => movedNotes.find((m) => m.id === n.id) ?? n),
    }));
    removedFolders.forEach((f) => void deleteItem("folders", f.id));
    void bulkPut("notes", movedNotes);
    setUi((u) => ({ ...u, folderFilter: u.folderFilter === id ? null : u.folderFilter }));
    toast(`已删除文件夹「${target.name}」，笔记已移至上级`, {
      action: {
        label: "撤销",
        onClick: () => {
          setData((cur) => ({
            ...cur,
            folders: [...cur.folders, ...removedFolders],
            notes: cur.notes.map((n) => {
              const orig = d.notes.find((o) => o.id === n.id);
              return orig && movedNotes.find((m) => m.id === n.id) ? orig : n;
            }),
          }));
          void bulkPut("folders", removedFolders);
          void bulkPut("notes", d.notes.filter((n) => movedNotes.find((m) => m.id === n.id)));
        },
      },
    });
  }, []);

  const createNote = useCallback(
    (baseId: string, folderId: string | null, title = "未命名笔记") => {
      const note = newNote(dataRef.current.notes.filter(n => n.baseId === baseId).length, baseId, folderId, title);
      const id = note.id;
      dataRef.current = { ...dataRef.current, notes: [...dataRef.current.notes, note] };
      setData((d) => ({ ...d, notes: [...d.notes, note] }));
      void putItem("notes", note);
      notifyNote(note);
      setUi((u) => ({ ...u, activeBaseId: baseId, activeNoteId: id, listOpen: false, openTabs: [...u.openTabs, id] }));
      return id;
    },
    [],
  );

  const updateNote = useCallback(
    (id: string, patch: Partial<Note>) => {
      const previous = dataRef.current.notes.find(n => n.id === id);
      if (!previous) return;
      const updated = updateNoteData(previous, patch);
      const apply = (d: AppData) => ({ ...d, notes: d.notes.map(n => n.id === id ? updated : n) });
      dataRef.current = apply(dataRef.current);
      setData(apply);
      void putItem("notes", updated);
      notifyNote(updated);
    },
    [],
  );

  const deleteNote = useCallback((id: string) => {
    const removed = dataRef.current.notes.find((n) => n.id === id);
    if (!removed) return;
    setData((d) => ({ ...d, notes: d.notes.filter((n) => n.id !== id) }));
    void deleteItem("notes", id);
    setUi((u) => {
      const tabs = u.openTabs.filter((t) => t !== id);
      if (u.activeNoteId !== id) return { ...u, openTabs: tabs };
      const idx = u.openTabs.indexOf(id);
      const next = tabs[Math.min(idx, tabs.length - 1)] ?? null;
      return { ...u, openTabs: tabs, activeNoteId: next, listOpen: next ? u.listOpen : true };
    });
    toast(`已删除「${removed.title || "未命名笔记"}」`, {
      action: {
        label: "撤销",
        onClick: () => {
          setData((d) => ({ ...d, notes: [...d.notes, removed] }));
          void putItem("notes", removed);
          setUi((u) => ({ ...u, activeNoteId: removed.id, openTabs: u.openTabs.includes(removed.id) ? u.openTabs : [...u.openTabs, removed.id] }));
        },
      },
    });
  }, []);

  const moveNote = useCallback((id: string, folderId: string | null) => {
    updateNote(id, { folderId });
  }, [updateNote]);

  const togglePin = useCallback((id: string) => {
    const note = dataRef.current.notes.find(n => n.id === id);
    if (note) updateNote(id, { pinned: !note.pinned });
  }, [updateNote]);

  const reorderNote = useCallback((id: string, targetId: string) => {
    setData((d) => {
      const list = d.notes.filter((n) => n.baseId === d.notes.find((x) => x.id === id)?.baseId);
      const from = list.findIndex((n) => n.id === id);
      const to = list.findIndex((n) => n.id === targetId);
      if (from < 0 || to < 0 || from === to) return d;
      const ordered = list.slice().sort((a, b) => a.order - b.order);
      const [moved] = ordered.splice(from, 1);
      ordered.splice(to, 0, moved);
      const reindexed = ordered.map((n, i) => ({ ...n, order: i }));
      void bulkPut("notes", reindexed);
      const map = new Map(reindexed.map((n) => [n.id, n]));
      return { ...d, notes: d.notes.map((n) => map.get(n.id) ?? n) };
    });
  }, []);

  const setTheme = useCallback((t: ThemeMode) => {
    setUi((u) => ({ ...u, theme: t }));
  }, []);

  const openAi = useCallback((action: AiAction = "summary") => {
    setUi((u) => ({ ...u, aiOpen: true, aiAction: action }));
  }, []);

  const openGraph = useCallback(() => {
    setUi((u) => ({ ...u, graphOpen: true, drawingOpen: false, aiOpen: false, sidebarOpen: false }));
  }, []);

  const openDrawing = useCallback(
    (noteId: string | null, sceneId: string | null = null) => {
      setUi((u) => ({
        ...u,
        drawingOpen: true,
        graphOpen: false,
        aiOpen: false,
        sidebarOpen: false,
        drawingNoteId: noteId ?? u.activeNoteId,
        drawingSceneId: sceneId,
      }));
    },
    [],
  );

  const value = useMemo<Store>(
    () => ({
      loading,
      data,
      ui,
      patchUi,
      selectBase,
      selectNote,
      closeTab,
      createBase,
      updateBase,
      deleteBase,
      createFolder,
      updateFolder,
      deleteFolder,
      createNote,
      updateNote,
      deleteNote,
      moveNote,
      togglePin,
      reorderNote,
      setTheme,
      openAi,
      openGraph,
      openDrawing,
    }),
    [
      loading, data, ui, patchUi, selectBase, selectNote, closeTab, createBase, updateBase,
      deleteBase, createFolder, updateFolder, deleteFolder, createNote, updateNote,
      deleteNote, moveNote, togglePin, reorderNote, setTheme, openAi, openGraph, openDrawing,
    ],
  );

  if (failed) return <div className="p-6 text-destructive" role="alert">无法载入笔记，请检查存储服务后重试。</div>;
  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore(): Store {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error("useStore must be used within StoreProvider");
  return ctx;
}

export function useActiveNote(): Note | undefined {
  const { data, ui } = useStore();
  return data.notes.find((n) => n.id === ui.activeNoteId);
}