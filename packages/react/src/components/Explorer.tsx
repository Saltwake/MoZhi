import { features } from "../runtime";
import { preferences } from "../runtime";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  ArrowUpDownIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  ChevronsUpDownIcon,
  EllipsisIcon,
  FilePlusIcon,
  FileTextIcon,
  FolderDownIcon,
  FolderIcon,
  FolderOpenIcon,
  FolderPlusIcon,
  LibraryIcon,
  PencilIcon,
  PinIcon,
  PinOffIcon,
  PlusIcon,
  TagIcon,
  Trash2Icon,
  UploadIcon,
  XIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { useStore } from "../lib/store";
import { BASE_COLORS, BASE_ICONS, type Base, type Folder, type Note, type SortMode } from "@mozhi/core";
import { highlight, searchNotes } from "@mozhi/core";
import { importFiles } from "../lib/import";
import { exportScopeToZip, missingMessage, type ExportSummary } from "../lib/exportNotes";
import { BaseIcon } from "./BaseIcon";

const COLLAPSE_KEY = "mozhi-explorer-collapsed";
const SORT_LABEL: Record<SortMode, string> = {
  updated: "最近编辑",
  created: "最近创建",
  title: "标题排序",
  manual: "手动排序",
};

type Row =
  | { kind: "folder"; folder: Folder; depth: number }
  | { kind: "note"; note: Note; depth: number };

export function Explorer() {
  const {
    data, ui, patchUi, selectBase, selectNote, createBase, updateBase, deleteBase,
    createFolder, updateFolder, deleteFolder,
    createNote, updateNote, deleteNote, togglePin, moveNote, reorderNote,
  } = useStore();

  const [collapsed, setCollapsed] = useState<Set<string>>(() => {
    try {
      return new Set<string>(JSON.parse(preferences.getItem(COLLAPSE_KEY) ?? "[]"));
    } catch {
      return new Set<string>();
    }
  });
  const [tagsOpen, setTagsOpen] = useState(true);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const [overFolderId, setOverFolderId] = useState<string | null>(null);
  const [exporting, setExporting] = useState<"folder" | "base" | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);

  const [baseDialog, setBaseDialog] = useState<{ mode: "create" | "edit"; id?: string } | null>(null);
  const [baseName, setBaseName] = useState("");
  const [baseIcon, setBaseIcon] = useState<string>("book");
  const [baseColor, setBaseColor] = useState<string>(BASE_COLORS[0]);
  const [folderDialog, setFolderDialog] = useState<{ mode: "create" | "edit"; id?: string; parentId: string | null } | null>(null);
  const [folderName, setFolderName] = useState("");

  const bases = useMemo(() => data.bases.slice().sort((a, b) => a.order - b.order), [data.bases]);
  const activeBase = data.bases.find((b) => b.id === ui.activeBaseId);
  const folders = useMemo(
    () => data.folders.filter((f) => f.baseId === ui.activeBaseId).sort((a, b) => a.order - b.order),
    [data.folders, ui.activeBaseId],
  );

  const countByBase = useMemo(() => {
    const m = new Map<string, number>();
    for (const n of data.notes) m.set(n.baseId, (m.get(n.baseId) ?? 0) + 1);
    return m;
  }, [data.notes]);

  const sortNotes = useMemo(() => {
    return (list: Note[]) => {
      const sorted = list.slice();
      sorted.sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        if (ui.sort === "title") return a.title.localeCompare(b.title, "zh");
        if (ui.sort === "created") return b.createdAt - a.createdAt;
        if (ui.sort === "manual") return a.order - b.order;
        return b.updatedAt - a.updatedAt;
      });
      return sorted;
    };
  }, [ui.sort]);

  const baseNotes = useMemo(() => data.notes.filter((n) => n.baseId === ui.activeBaseId), [data.notes, ui.activeBaseId]);
  const query = ui.query.trim();

  const flatList = useMemo(() => {
    if (!query && !ui.tagFilter) return null;
    let list = baseNotes;
    if (ui.folderFilter) list = list.filter((n) => n.folderId === ui.folderFilter);
    if (ui.tagFilter) list = list.filter((n) => n.tags.includes(ui.tagFilter!));
    if (query) return searchNotes(list, query).map((h) => h.note);
    return sortNotes(list);
  }, [query, ui.tagFilter, ui.folderFilter, baseNotes, sortNotes]);

  const rows = useMemo(() => {
    if (flatList) return null;
    const out: Row[] = [];
    const byFolder = new Map<string | null, Note[]>();
    for (const n of baseNotes) {
      const key = n.folderId;
      if (!byFolder.has(key)) byFolder.set(key, []);
      byFolder.get(key)!.push(n);
    }
    const walk = (parentId: string | null, depth: number) => {
      for (const f of folders.filter((f) => f.parentId === parentId)) {
        out.push({ kind: "folder", folder: f, depth });
        if (!collapsed.has(f.id)) walk(f.id, depth + 1);
      }
      for (const n of sortNotes(byFolder.get(parentId) ?? [])) {
        out.push({ kind: "note", note: n, depth });
      }
    };
    walk(null, 0);
    return out;
  }, [flatList, baseNotes, folders, collapsed, sortNotes]);

  const tags = useMemo(() => {
    const m = new Map<string, number>();
    for (const n of baseNotes) for (const t of n.tags) m.set(t, (m.get(t) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [baseNotes]);

  const folderNameOf = (id: string | null) => (id ? folders.find((f) => f.id === id)?.name ?? "" : "");

  function toggleFolder(id: string) {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      preferences.setItem(COLLAPSE_KEY, JSON.stringify([...next]));
      return next;
    });
  }

  // Expand a folder (and its ancestors) when another view asks to reveal it, e.g. today's diary.
  useEffect(() => {
    const id = ui.revealFolderId;
    if (!id) return;
    setCollapsed((prev) => {
      const next = new Set(prev);
      let cur: string | null = id;
      while (cur) {
        next.delete(cur);
        cur = data.folders.find((f) => f.id === cur)?.parentId ?? null;
      }
      preferences.setItem(COLLAPSE_KEY, JSON.stringify([...next]));
      return next;
    });
    patchUi({ revealFolderId: null });
  }, [ui.revealFolderId, data.folders, patchUi]);

  function selectFolder(f: Folder) {
    if (ui.folderFilter === f.id) {
      patchUi({ folderFilter: null, tagFilter: null });
      return;
    }
    setCollapsed((prev) => {
      if (!prev.has(f.id)) return prev;
      const next = new Set(prev);
      next.delete(f.id);
      preferences.setItem(COLLAPSE_KEY, JSON.stringify([...next]));
      return next;
    });
    patchUi({ folderFilter: f.id, tagFilter: null });
  }

  function newNoteInFolder(folderId: string) {
    if (!ui.activeBaseId) return;
    setCollapsed((prev) => {
      if (!prev.has(folderId)) return prev;
      const next = new Set(prev);
      next.delete(folderId);
      preferences.setItem(COLLAPSE_KEY, JSON.stringify([...next]));
      return next;
    });
    patchUi({ folderFilter: folderId, tagFilter: null });
    createNote(ui.activeBaseId, folderId);
  }

  function onSelectNote(id: string) {
    selectNote(id);
    patchUi({ sidebarOpen: false });
  }

  function clearDrag() {
    setDragId(null);
    setOverId(null);
    setOverFolderId(null);
  }

  function handleNoteDrop(targetId: string) {
    if (dragId && dragId !== targetId) {
      reorderNote(dragId, targetId);
      if (ui.sort !== "manual") patchUi({ sort: "manual" });
    }
    clearDrag();
  }

  function handleFolderDrop(folderId: string | null) {
    if (dragId) {
      const n = data.notes.find((x) => x.id === dragId);
      if (n && n.folderId !== folderId) {
        moveNote(dragId, folderId);
        toast.success(folderId ? `已移到「${folderNameOf(folderId)}」` : "已移到根目录");
      }
    }
    clearDrag();
  }

  async function runImport(files: File[]) {
    if (!files.length) return;
    if (!ui.activeBaseId) {
      toast.error("请先选择或新建一个知识库");
      return;
    }
    try {
      const res = await importFiles(files, ui.activeBaseId, ui.folderFilter, { createNote, updateNote });
      if (res.firstId) onSelectNote(res.firstId);
      toast.success(`已导入 ${res.count} 个文件`);
    } catch {
      toast.error("导入失败，请重试");
    }
  }

  function reportExport(tid: string | number, summary: ExportSummary, scopeText: string) {
    if (summary.missing.length) {
      toast.error(`已导出「${summary.fileName}」，但有 ${summary.missing.length} 个附件缺失`, {
        id: tid,
        description: missingMessage(summary),
      });
      return;
    }
    const parts = [
      `${summary.noteCount} 篇笔记`,
      summary.folderCount ? `${summary.folderCount} 个文件夹` : "",
      summary.assetCount ? `${summary.assetCount} 个附件` : "",
      summary.drawingCount ? `${summary.drawingCount} 个画板` : "",
    ].filter(Boolean).join(" · ");
    toast.success(`已导出${scopeText}「${summary.fileName}」`, {
      id: tid,
      description: parts,
    });
  }

  async function runExport(kind: "folder" | "base", id: string, label: string) {
    if (exporting) return;
    setExporting(kind);
    const scopeText = kind === "folder" ? "文件夹" : "知识库";
    const tid = toast.loading(`正在导出${scopeText}「${label || "未命名"}」…`);
    try {
      const summary = await exportScopeToZip(
        data,
        kind === "folder" ? { kind: "folder", folderId: id } : { kind: "base", baseId: id },
      );
      reportExport(tid, summary, scopeText);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "导出失败，请重试", { id: tid });
    } finally {
      setExporting(null);
    }
  }

  function openCreateBase() {
    setBaseName("");
    setBaseIcon("book");
    setBaseColor(BASE_COLORS[data.bases.length % BASE_COLORS.length]);
    setBaseDialog({ mode: "create" });
  }
  function openEditBase(b: Base) {
    setBaseName(b.name);
    setBaseIcon(b.icon);
    setBaseColor(b.color);
    setBaseDialog({ mode: "edit", id: b.id });
  }
  function submitBase() {
    if (!baseDialog) return;
    if (baseDialog.mode === "create") createBase(baseName, baseIcon, baseColor);
    else if (baseDialog.id) updateBase(baseDialog.id, { name: baseName.trim() || "未命名知识库", icon: baseIcon, color: baseColor });
    setBaseDialog(null);
  }
  function submitFolder() {
    if (!folderDialog || !ui.activeBaseId) return;
    if (folderDialog.mode === "create") createFolder(ui.activeBaseId, folderDialog.parentId, folderName);
    else if (folderDialog.id) updateFolder(folderDialog.id, { name: folderName.trim() || "新建文件夹" });
    setFolderDialog(null);
  }

  const folderMenu = (f: Folder) => (
    <DropdownMenuContent align="end" className="w-56">
      <DropdownMenuItem onClick={() => { setFolderName(f.name); setFolderDialog({ mode: "edit", id: f.id, parentId: f.parentId }); }}>
        <PencilIcon /> 重命名
      </DropdownMenuItem>
      <DropdownMenuItem onClick={() => newNoteInFolder(f.id)}>
        <FilePlusIcon /> 新建笔记
      </DropdownMenuItem>
      <DropdownMenuItem onClick={() => { setFolderName(""); setFolderDialog({ mode: "create", parentId: f.id }); }}>
        <FolderPlusIcon /> 新建子文件夹
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      {features.export && <DropdownMenuItem disabled={exporting !== null} onClick={() => void runExport("folder", f.id, f.name)}>
        <FolderDownIcon /> 导出文件夹（含子文件夹）
      </DropdownMenuItem>}
      <DropdownMenuSeparator />
      <DropdownMenuItem variant="destructive" onClick={() => deleteFolder(f.id)}>
        <Trash2Icon /> 删除文件夹
      </DropdownMenuItem>
    </DropdownMenuContent>
  );

  return (
    <div className="relative flex h-full flex-col bg-sidebar paper-grain">
      <input
        ref={importInputRef}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          const fs = Array.from(e.target.files ?? []);
          if (fs.length) void runImport(fs);
          e.target.value = "";
        }}
      />

      {/* base switcher */}
      <div className="px-2 pt-2">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] font-medium transition-colors hover:bg-accent/60"
              aria-label="切换知识库"
            >
              {activeBase ? (
                <span className="flex size-5 shrink-0 items-center justify-center rounded" style={{ background: `${activeBase.color}1a`, color: activeBase.color }}>
                  <BaseIcon name={activeBase.icon} className="size-3.5" />
                </span>
              ) : (
                <FolderIcon className="size-4 shrink-0 text-muted-foreground" />
              )}
              <span className="min-w-0 flex-1 truncate">{activeBase?.name ?? "选择知识库"}</span>
              {activeBase && (
                <span className="text-[10px] font-normal text-muted-foreground">{countByBase.get(activeBase.id) ?? 0}</span>
              )}
              <ChevronsUpDownIcon className="size-3.5 shrink-0 text-muted-foreground" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-56">
            {bases.map((b) => (
              <DropdownMenuItem key={b.id} onClick={() => selectBase(b.id)}>
                <span className="flex size-5 items-center justify-center rounded" style={{ background: `${b.color}1a`, color: b.color }}>
                  <BaseIcon name={b.icon} className="size-3.5" />
                </span>
                <span className="min-w-0 flex-1 truncate">{b.name}</span>
                <span className="text-[10px] text-muted-foreground">{countByBase.get(b.id) ?? 0}</span>
                {b.id === ui.activeBaseId && <CheckIcon className="size-3.5 text-primary" />}
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={openCreateBase}><PlusIcon /> 新建知识库</DropdownMenuItem>
            {activeBase && (
              <DropdownMenuItem onClick={() => openEditBase(activeBase)}><PencilIcon /> 编辑当前知识库</DropdownMenuItem>
            )}
            {activeBase && features.export && (
              <DropdownMenuItem disabled={exporting !== null} onClick={() => void runExport("base", activeBase.id, activeBase.name)}>
                <LibraryIcon /> 导出知识库（全部内容）
              </DropdownMenuItem>
            )}
            {activeBase && (
              <DropdownMenuItem variant="destructive" onClick={() => deleteBase(activeBase.id)}>
                <Trash2Icon /> 删除当前知识库
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* toolbar */}
      <div className="flex items-center gap-0.5 px-2 pt-1">
        <button
          className="flex h-7 shrink-0 items-center gap-1 rounded-md bg-primary/10 px-2 text-xs font-medium text-primary transition-colors hover:bg-primary/20 disabled:opacity-40"
          title="新建笔记"
          aria-label="新建笔记"
          disabled={!ui.activeBaseId}
          onClick={() => ui.activeBaseId && createNote(ui.activeBaseId, ui.folderFilter)}
        >
          <PlusIcon className="size-3.5" /> 新建笔记
        </button>
        <button
          className="flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-40"
          title="新建文件夹"
          aria-label="新建文件夹"
          disabled={!ui.activeBaseId}
          onClick={() => { setFolderName(""); setFolderDialog({ mode: "create", parentId: null }); }}
        >
          <FolderPlusIcon className="size-4" />
        </button>
        <button
          className="flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          title="导入文件（Markdown / 文本 / 代码 / 图片 / 任意附件）"
          aria-label="导入文件"
          onClick={() => importInputRef.current?.click()}
        >
          <UploadIcon className="size-4" />
        </button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              className="flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              title={`排序：${SORT_LABEL[ui.sort]}`}
              aria-label="排序方式"
            >
              <ArrowUpDownIcon className="size-4" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-36">
            {(Object.keys(SORT_LABEL) as SortMode[]).map((m) => (
              <DropdownMenuItem key={m} onClick={() => patchUi({ sort: m })}>
                {SORT_LABEL[m]}
                {ui.sort === m && <CheckIcon className="ml-auto size-3.5 text-primary" />}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <span className="min-w-0 flex-1" />
      </div>

      {/* tree / results */}
      <div
        className="flex-1 overflow-y-auto scrollbar-thin px-1 pb-2"
        onDragOver={(e) => { if (dragId) e.preventDefault(); }}
        onDrop={(e) => { e.preventDefault(); handleFolderDrop(null); }}
      >
        {bases.length === 0 && (
          <div className="px-3 py-8 text-center text-xs leading-relaxed text-muted-foreground">
            还没有知识库
            <Button variant="outline" size="sm" className="mt-3" onClick={openCreateBase}><PlusIcon /> 创建第一个</Button>
          </div>
        )}

        {bases.length > 0 && !activeBase && (
          <div className="px-3 py-8 text-center text-xs text-muted-foreground">点击上方切换知识库</div>
        )}

        {activeBase && flatList && (
          <>
            {ui.tagFilter && (
              <button
                onClick={() => patchUi({ tagFilter: null })}
                className="mx-1 mt-1 mb-0.5 flex items-center gap-1 rounded-full border border-primary/40 bg-accent px-2 py-0.5 text-[11px] text-primary"
              >
                <TagIcon className="size-3" /> {ui.tagFilter} <XIcon className="size-3" />
              </button>
            )}
            {flatList.length === 0 && (
              <div className="px-3 py-8 text-center text-xs text-muted-foreground">没有匹配的笔记</div>
            )}
            {flatList.map((note) => (
              <NoteRow
                key={note.id}
                note={note}
                depth={0}
                active={note.id === ui.activeNoteId}
                query={query}
                dragging={dragId === note.id}
                over={overId === note.id}
                path={folderNameOf(note.folderId)}
                onSelect={() => onSelectNote(note.id)}
                onDragStart={() => setDragId(note.id)}
                onDragOver={() => setOverId(note.id)}
                onDrop={() => handleNoteDrop(note.id)}
                onDragEnd={clearDrag}
                onPin={() => togglePin(note.id)}
                onDelete={() => deleteNote(note.id)}
              />
            ))}
          </>
        )}

        {activeBase && rows && (
          <>
            {rows.length === 0 && (
              <div className="flex flex-col items-center gap-2 px-3 py-8 text-center text-xs text-muted-foreground">
                <FileTextIcon className="size-7 opacity-40" />
                这里还没有笔记
                <Button variant="outline" size="sm" onClick={() => createNote(ui.activeBaseId!, ui.folderFilter)}>
                  <PlusIcon /> 写第一篇
                </Button>
              </div>
            )}
            {rows.map((row) =>
              row.kind === "folder" ? (
                <div
                  key={row.folder.id}
                  className={cn(
                    "group flex items-center gap-0.5 rounded-[4px] pr-0.5 text-[13px] leading-5 transition-colors",
                    ui.folderFilter === row.folder.id ? "bg-accent/70" : "hover:bg-accent/50",
                    overFolderId === row.folder.id && dragId && "bg-accent ring-1 ring-primary/60",
                  )}
                  style={{ paddingLeft: row.depth * 12 + 2 }}
                  onDragOver={(e) => { if (dragId) { e.preventDefault(); e.stopPropagation(); setOverFolderId(row.folder.id); } }}
                  onDragLeave={() => setOverFolderId((cur) => (cur === row.folder.id ? null : cur))}
                  onDrop={(e) => { e.preventDefault(); e.stopPropagation(); handleFolderDrop(row.folder.id); }}
                >
                  <button
                    className="flex size-5 shrink-0 items-center justify-center text-muted-foreground"
                    onClick={() => toggleFolder(row.folder.id)}
                    aria-label={collapsed.has(row.folder.id) ? "展开文件夹" : "折叠文件夹"}
                  >
                    {collapsed.has(row.folder.id)
                      ? <ChevronRightIcon className="size-3" />
                      : <ChevronDownIcon className="size-3" />}
                  </button>
                  <button
                    className="flex min-w-0 flex-1 items-center gap-1.5 py-[3px] text-left"
                    onClick={() => selectFolder(row.folder)}
                    title={row.folder.name}
                  >
                    {ui.folderFilter === row.folder.id
                      ? <FolderOpenIcon className="size-3.5 shrink-0 text-amber" />
                      : <FolderIcon className="size-3.5 shrink-0 text-muted-foreground" />}
                    <span className="truncate">{row.folder.name}</span>
                  </button>
                  <span className="text-[10px] text-muted-foreground">
                    {baseNotes.filter((n) => n.folderId === row.folder.id).length || ""}
                  </span>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button
                        className="flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground opacity-0 hover:bg-background group-hover:opacity-100 focus-visible:opacity-100"
                        aria-label="文件夹操作"
                      >
                        <EllipsisIcon className="size-3.5" />
                      </button>
                    </DropdownMenuTrigger>
                    {folderMenu(row.folder)}
                  </DropdownMenu>
                </div>
              ) : (
                <NoteRow
                  key={row.note.id}
                  note={row.note}
                  depth={row.depth}
                  active={row.note.id === ui.activeNoteId && !ui.folderFilter}
                  query=""
                  dragging={dragId === row.note.id}
                  over={overId === row.note.id}
                  onSelect={() => onSelectNote(row.note.id)}
                  onDragStart={() => setDragId(row.note.id)}
                  onDragOver={() => setOverId(row.note.id)}
                  onDrop={() => handleNoteDrop(row.note.id)}
                  onDragEnd={clearDrag}
                  onPin={() => togglePin(row.note.id)}
                  onDelete={() => deleteNote(row.note.id)}
                />
              ),
            )}
          </>
        )}
      </div>

      {/* tags */}
      {activeBase && tags.length > 0 && (
        <div className="border-t border-border/70 px-2 py-1.5">
          <button
            className="flex w-full items-center gap-1 text-[11px] font-medium text-muted-foreground hover:text-foreground"
            onClick={() => setTagsOpen((o) => !o)}
          >
            {tagsOpen ? <ChevronDownIcon className="size-3" /> : <ChevronRightIcon className="size-3" />}
            <TagIcon className="size-3" /> 标签
          </button>
          {tagsOpen && (
            <div className="mt-1.5 flex flex-wrap gap-1">
              {tags.map(([tag, count]) => (
                <button
                  key={tag}
                  onClick={() => patchUi({ tagFilter: ui.tagFilter === tag ? null : tag, folderFilter: null })}
                  className={cn(
                    "rounded-full border px-2 py-px text-[11px] transition-colors",
                    ui.tagFilter === tag
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-background text-muted-foreground hover:border-primary/50 hover:text-foreground",
                  )}
                >
                  {tag} <span className="opacity-60">{count}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <Dialog open={baseDialog !== null} onOpenChange={(o) => !o && setBaseDialog(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{baseDialog?.mode === "create" ? "新建知识库" : "编辑知识库"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <Input autoFocus placeholder="输入知识库名称" value={baseName} onChange={(e) => setBaseName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && submitBase()} />
            <div>
              <div className="mb-2 text-xs text-muted-foreground">图标</div>
              <div className="flex flex-wrap gap-1.5">
                {BASE_ICONS.map((ic) => (
                  <button key={ic} onClick={() => setBaseIcon(ic)} className={cn("flex size-9 items-center justify-center rounded-md border", baseIcon === ic ? "border-primary bg-accent text-primary" : "border-border text-muted-foreground hover:bg-accent/60")}>
                    <BaseIcon name={ic} className="size-4" />
                  </button>
                ))}
              </div>
            </div>
            <div>
              <div className="mb-2 text-xs text-muted-foreground">颜色</div>
              <div className="flex gap-2">
                {BASE_COLORS.map((c) => (
                  <button key={c} onClick={() => setBaseColor(c)} className={cn("size-7 rounded-full border-2", baseColor === c ? "border-foreground" : "border-transparent")} style={{ background: c }} aria-label={`颜色 ${c}`} />
                ))}
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setBaseDialog(null)}>取消</Button>
            <Button onClick={submitBase}>{baseDialog?.mode === "create" ? "创建" : "保存"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={folderDialog !== null} onOpenChange={(o) => !o && setFolderDialog(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{folderDialog?.mode === "create" ? "新建文件夹" : "重命名文件夹"}</DialogTitle>
          </DialogHeader>
          <Input autoFocus placeholder="文件夹名称" value={folderName} onChange={(e) => setFolderName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && submitFolder()} />
          <DialogFooter>
            <Button variant="outline" onClick={() => setFolderDialog(null)}>取消</Button>
            <Button onClick={submitFolder}>{folderDialog?.mode === "create" ? "创建" : "保存"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function NoteRow({
  note, depth, active, query, dragging, over, path,
  onSelect, onDragStart, onDragOver, onDrop, onDragEnd, onPin, onDelete,
}: {
  note: Note;
  depth: number;
  active: boolean;
  query: string;
  dragging: boolean;
  over: boolean;
  path?: string;
  onSelect: () => void;
  onDragStart: () => void;
  onDragOver: () => void;
  onDrop: () => void;
  onDragEnd: () => void;
  onPin: () => void;
  onDelete: () => void;
}) {
  return (
    <div
      draggable
      onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; onDragStart(); }}
      onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); onDragOver(); }}
      onDrop={(e) => { e.preventDefault(); e.stopPropagation(); onDrop(); }}
      onDragEnd={onDragEnd}
      onClick={onSelect}
      title={note.title || "未命名笔记"}
      className={cn(
        "group flex cursor-pointer items-center gap-1.5 rounded-[4px] py-[3px] pr-0.5 text-[13px] leading-5 transition-colors",
        active ? "bg-accent font-medium text-accent-foreground" : "hover:bg-accent/50",
        dragging && "opacity-40",
        over && !dragging && "ring-1 ring-primary/60",
      )}
      style={{ paddingLeft: depth * 12 + 8 }}
    >
      {note.pinned
        ? <PinIcon className="size-3.5 shrink-0 text-primary" />
        : <FileTextIcon className="size-3.5 shrink-0 text-muted-foreground" />}
      <span
        className="min-w-0 flex-1 truncate"
        dangerouslySetInnerHTML={{ __html: highlight(note.title || "未命名笔记", query) }}
      />
      {path && <span className="max-w-16 shrink-0 truncate text-[10px] text-muted-foreground">{path}</span>}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            onClick={(e) => e.stopPropagation()}
            className="flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground opacity-0 hover:bg-background group-hover:opacity-100 focus-visible:opacity-100"
            aria-label="笔记操作"
          >
            <EllipsisIcon className="size-3.5" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-44" onClick={(e) => e.stopPropagation()}>
          <DropdownMenuItem onClick={onPin}>
            {note.pinned ? <PinOffIcon /> : <PinIcon />} {note.pinned ? "取消置顶" : "置顶"}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onClick={onDelete}>
            <Trash2Icon /> 删除笔记
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}