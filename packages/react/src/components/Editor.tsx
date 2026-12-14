import { editorOnly, useOptions, features } from "../runtime";
import { useLayoutEffect, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  BoldIcon,
  ChevronDownIcon,
  CodeIcon,
  Columns2Icon,
  CornerDownLeftIcon,
  DownloadIcon,
  EllipsisIcon,
  EyeIcon,
  FileArchiveIcon,
  Heading1Icon,
  Heading2Icon,
  Heading3Icon,
  ImagePlusIcon,
  ItalicIcon,
  Link2Icon,
  LinkIcon,
  ListIcon,
  ListOrderedIcon,
  MinusIcon,
  PenLineIcon,
  PenToolIcon,
  PinIcon,
  PinOffIcon,
  PlusIcon,
  QuoteIcon,
  StrikethroughIcon,
  Trash2Icon,
  UploadIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useActiveNote, useStore } from "../lib/store";
import { MarkdownPreview } from "./MarkdownPreview";
import { imageMarkdown, isImageFile, saveAttachment } from "../lib/attachments";
import { downloadNoteMarkdown, exportScopeToZip, missingMessage } from "../lib/exportNotes";
import { importFiles } from "../lib/import";
import { findBacklinks } from "@mozhi/core";
import type { Note, ViewMode } from "@mozhi/core";

const VIEW_OPTIONS: { mode: ViewMode; label: string; Icon: typeof EyeIcon }[] = [
  { mode: "edit", label: "编辑", Icon: PenLineIcon },
  { mode: "split", label: "分栏", Icon: Columns2Icon },
  { mode: "preview", label: "预览", Icon: EyeIcon },
];

type Suggestion =
  | { kind: "note"; note: Note }
  | { kind: "create"; title: string };

const standaloneDocument: Note = { id: "editor", title: "", content: "", baseId: "", folderId: null,
  createdAt: 0, updatedAt: 0, order: 0, tags: [], pinned: false };

export function Editor() {
  const {
    data, ui, patchUi, updateNote: saveNote, selectNote, createNote,
    togglePin, deleteNote, openDrawing,
  } = useStore();
  const options = useOptions();
  const active = useActiveNote();
  // Keep native input synchronous even when a host renders on a different schedule.
  const incoming = options?.mode === "editor" ? options.value : "";
  const [draft, setDraft] = useState(incoming);
  useLayoutEffect(() => { if (editorOnly) setDraft(incoming); }, [incoming]);
  const note = editorOnly ? { ...standaloneDocument, content: draft } : active;
  function updateNote(id: string, patch: Partial<Note>) {
    if (options?.mode !== "editor") return saveNote(id, patch);
    if (patch.content !== undefined) {
      setDraft(patch.content);
      options.onChange(patch.content);
    }
  }
  const taRef = useRef<HTMLTextAreaElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const importInputRef = useRef<HTMLInputElement>(null);
  const [wiki, setWiki] = useState<{ start: number; query: string } | null>(null);
  const [wikiIndex, setWikiIndex] = useState(0);
  const [backlinksOpen, setBacklinksOpen] = useState(true);
  const [dragOver, setDragOver] = useState(false);
  const [exporting, setExporting] = useState<"md" | "zip" | null>(null);

  const baseNotes = useMemo(
    () => data.notes.filter((n) => n.baseId === note?.baseId),
    [data.notes, note?.baseId],
  );
  const backlinks = useMemo(
    () => (note ? findBacklinks(data.notes, note) : []),
    [data.notes, note],
  );

  const suggestions = useMemo<Suggestion[]>(() => {
    if (editorOnly || !wiki || !note) return [];
    const q = wiki.query.trim().toLowerCase();
    const matched = baseNotes
      .filter((n) => n.id !== note.id && n.title.trim() && (!q || n.title.toLowerCase().includes(q)))
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 7)
      .map((n) => ({ kind: "note", note: n }) as Suggestion);
    const exact = baseNotes.some((n) => n.title.trim().toLowerCase() === q);
    if (q && !exact) matched.push({ kind: "create", title: wiki.query.trim() });
    return matched;
  }, [wiki, note, baseNotes]);

  useEffect(() => { setWikiIndex(0); }, [wiki?.query]);
  useEffect(() => { setWiki(null); }, [note?.id]);

  function edit(
    transform: (v: string, s: number, e: number) => { value: string; start: number; end: number },
  ) {
    const ta = taRef.current;
    if (!ta || !note) return;
    const res = transform(ta.value, ta.selectionStart, ta.selectionEnd);
    updateNote(note.id, { content: res.value });
    requestAnimationFrame(() => {
      ta.focus();
      ta.setSelectionRange(res.start, res.end);
      syncWiki(ta.value, res.start);
    });
  }

  function wrap(before: string, after: string, placeholder: string) {
    edit((v, s, e) => {
      const sel = v.slice(s, e) || placeholder;
      const value = v.slice(0, s) + before + sel + after + v.slice(e);
      const start = s + before.length;
      return { value, start, end: start + sel.length };
    });
  }

  function prefixLines(make: (i: number) => string) {
    edit((v, s, e) => {
      const lineStart = v.lastIndexOf("\n", s - 1) + 1;
      let lineEnd = v.indexOf("\n", e);
      if (lineEnd < 0) lineEnd = v.length;
      const lines = v.slice(lineStart, lineEnd).split("\n");
      const out = lines.map((ln, i) => make(i) + ln).join("\n");
      const value = v.slice(0, lineStart) + out + v.slice(lineEnd);
      return { value, start: lineStart, end: lineStart + out.length };
    });
  }

  function insertBlock(text: string) {
    edit((v, s, e) => {
      const value = v.slice(0, s) + text + v.slice(e);
      const pos = s + text.length;
      return { value, start: pos, end: pos };
    });
  }

  function insertLink() {
    edit((v, s, e) => {
      const sel = v.slice(s, e) || "链接文字";
      const value = v.slice(0, s) + `[${sel}](url)` + v.slice(e);
      const urlStart = s + sel.length + 3;
      return { value, start: urlStart, end: urlStart + 3 };
    });
  }

  function syncWiki(value: string, caret: number) {
    const before = value.slice(0, caret);
    const open = before.lastIndexOf("[[");
    if (open < 0) { setWiki(null); return; }
    const between = before.slice(open + 2);
    if (between.includes("]]") || between.includes("\n") || between.includes("[") || between.length > 40) {
      setWiki(null);
      return;
    }
    setWiki({ start: open + 2, query: between });
  }

  function completeWiki(title: string) {
    const ta = taRef.current;
    if (!ta || !note || !wiki) return;
    const caret = ta.selectionStart;
    const before = note.content.slice(0, wiki.start);
    const after = note.content.slice(caret);
    const insert = `${title}]]`;
    const value = before + insert + after;
    const pos = before.length + insert.length;
    updateNote(note.id, { content: value });
    setWiki(null);
    requestAnimationFrame(() => { ta.focus(); ta.setSelectionRange(pos, pos); });
  }

  function pickSuggestion(s: Suggestion) {
    if (s.kind === "note") { completeWiki(s.note.title); return; }
    if (!note) return;
    createNote(note.baseId, note.folderId, s.title);
    completeWiki(s.title);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === "b") { e.preventDefault(); wrap("**", "**", "加粗文字"); return; }
    if (mod && e.key.toLowerCase() === "i") { e.preventDefault(); wrap("*", "*", "斜体文字"); return; }
    if (mod && e.key.toLowerCase() === "k") { e.preventDefault(); insertLink(); return; }
    if (wiki && suggestions.length > 0) {
      if (e.key === "ArrowDown") { e.preventDefault(); setWikiIndex((i) => (i + 1) % suggestions.length); return; }
      if (e.key === "ArrowUp") { e.preventDefault(); setWikiIndex((i) => (i - 1 + suggestions.length) % suggestions.length); return; }
      if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); pickSuggestion(suggestions[wikiIndex]); return; }
      if (e.key === "Escape") { e.preventDefault(); setWiki(null); return; }
    }
  }

  function exportMarkdown() {
    if (!note || exporting) return;
    try {
      setExporting("md");
      const res = downloadNoteMarkdown(note);
      if (res.hasAttachments) {
        toast.warning("已导出 Markdown，但未包含本地附件", {
          description: "图片和画板仍以 attachment 引用保留。若需完整内容，请使用「完整导出（ZIP）」。",
        });
      } else {
        toast.success(`已导出 ${res.fileName}`);
      }
    } catch {
      toast.error("导出 Markdown 失败，请重试");
    } finally {
      setExporting(null);
    }
  }

  async function exportNoteZip() {
    if (!note || exporting) return;
    setExporting("zip");
    const tid = toast.loading("正在打包笔记…");
    try {
      const summary = await exportScopeToZip(data, { kind: "note", noteId: note.id });
      if (summary.missing.length) {
        toast.error(`已导出，但有 ${summary.missing.length} 个附件缺失`, {
          id: tid,
          description: missingMessage(summary),
        });
      } else {
        const extras = [
          `${summary.assetCount} 个附件`,
          summary.drawingCount ? `${summary.drawingCount} 个画板` : "",
        ].filter(Boolean).join(" · ");
        toast.success(`已导出「${summary.fileName}」`, {
          id: tid,
          description: `1 篇笔记${extras ? ` · ${extras}` : ""}`,
        });
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "导出失败，请重试", { id: tid });
    } finally {
      setExporting(null);
    }
  }

  async function insertImages(files: File[]) {
    const ta = taRef.current;
    if (!ta || !note) return;
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    const noteId = note.id;
    const parts: string[] = [];
    for (const f of files) {
      if (!isImageFile(f)) continue;
      try {
        const att = await saveAttachment(f, f.name || "粘贴的图片");
        parts.push(imageMarkdown(att, "图片"));
      } catch {
        toast.error("图片保存失败，请重试");
      }
    }
    if (!parts.length) return;
    const md = parts.join("\n\n");
    const cur = taRef.current?.value ?? "";
    const value = cur.slice(0, start) + md + cur.slice(end);
    updateNote(noteId, { content: value });
    const pos = start + md.length;
    requestAnimationFrame(() => {
      const t = taRef.current;
      if (t) { t.focus(); t.setSelectionRange(pos, pos); }
    });
    toast.success(`已插入 ${parts.length} 张图片`);
  }

  async function runImport(files: File[]) {
    if (!note || !files.length) return;
    try {
      const res = await importFiles(files, note.baseId, note.folderId, { createNote, updateNote });
      if (res.firstId) selectNote(res.firstId);
      toast.success(`已导入 ${res.count} 个文件`);
    } catch {
      toast.error("导入失败，请重试");
    }
  }

  function onPaste(e: React.ClipboardEvent<HTMLTextAreaElement>) {
    if (editorOnly) return;
    const cd = e.clipboardData;
    if (!cd) return;
    const files: File[] = [];
    for (const item of Array.from(cd.items ?? [])) {
      if (item.kind === "file") {
        const f = item.getAsFile();
        if (f && isImageFile(f)) files.push(f);
      }
    }
    if (!files.length) {
      for (const f of Array.from(cd.files ?? [])) if (isImageFile(f)) files.push(f);
    }
    if (files.length) {
      e.preventDefault();
      void insertImages(files);
    }
  }

  function onDrop(e: React.DragEvent) {
    setDragOver(false);
    const files = Array.from(e.dataTransfer?.files ?? []);
    if (!files.length) return;
    e.preventDefault();
    if (editorOnly) return;
    const images = files.filter(isImageFile);
    const others = files.filter((f) => !isImageFile(f));
    if (images.length) void insertImages(images);
    if (others.length) void runImport(others);
  }

  function onDragOver(e: React.DragEvent) {
    if (Array.from(e.dataTransfer?.types ?? []).includes("Files")) {
      e.preventDefault();
      if (!editorOnly) setDragOver(true);
    }
  }

  if (!note) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4 bg-background px-6 text-center">
        <div className="seal-mark flex size-14 items-center justify-center rounded-xl font-serif-cn text-2xl">墨</div>
        <div>
          <div className="font-serif-cn text-lg font-semibold">开始你的写作</div>
          <p className="mt-1 max-w-xs text-sm text-muted-foreground">
            从左侧选择一篇笔记，或新建一篇。用 <code className="rounded bg-secondary px-1">[[笔记名]]</code> 连接知识，让 AI 帮你总结与润色。
          </p>
        </div>
        {ui.activeBaseId && (
          <Button onClick={() => createNote(ui.activeBaseId!, ui.folderFilter)}>
            <PlusIcon /> 新建笔记
          </Button>
        )}
      </div>
    );
  }

  const showEditor = ui.view !== "preview";
  const showPreview = ui.view !== "edit";

  return (
    <div className="flex h-full min-w-0 flex-col bg-background">
      <input
        ref={imageInputRef}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          const fs = Array.from(e.target.files ?? []);
          if (fs.length) void insertImages(fs);
          e.target.value = "";
        }}
      />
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
      {/* header */}
      <div className="flex items-center gap-2 border-b border-border px-3 py-1.5">
        {!editorOnly && features.sidebar && <button
          onClick={() => patchUi({ listOpen: true })}
          className="flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-accent lg:hidden"
          aria-label="返回笔记列表"
        >
          <ChevronDownIcon className="size-4 rotate-90" />
        </button>}
        {showEditor ? (
          <div className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto scrollbar-none">
            <ToolButton label="加粗 (Ctrl+B)" onClick={() => wrap("**", "**", "加粗文字")}><BoldIcon /></ToolButton>
            <ToolButton label="斜体 (Ctrl+I)" onClick={() => wrap("*", "*", "斜体文字")}><ItalicIcon /></ToolButton>
            <ToolButton label="删除线" onClick={() => wrap("~~", "~~", "删除线")}><StrikethroughIcon /></ToolButton>
            <Sep />
            <ToolButton label="一级标题" onClick={() => prefixLines(() => "# ")}><Heading1Icon /></ToolButton>
            <ToolButton label="二级标题" onClick={() => prefixLines(() => "## ")}><Heading2Icon /></ToolButton>
            <ToolButton label="三级标题" onClick={() => prefixLines(() => "### ")}><Heading3Icon /></ToolButton>
            <Sep />
            <ToolButton label="无序列表" onClick={() => prefixLines(() => "- ")}><ListIcon /></ToolButton>
            <ToolButton label="有序列表" onClick={() => prefixLines((i) => `${i + 1}. `)}><ListOrderedIcon /></ToolButton>
            <ToolButton label="引用" onClick={() => prefixLines(() => "> ")}><QuoteIcon /></ToolButton>
            <Sep />
            <ToolButton label="行内代码" onClick={() => wrap("`", "`", "code")}><CodeIcon /></ToolButton>
            <ToolButton label="链接 (Ctrl+K)" onClick={insertLink}><LinkIcon /></ToolButton>
            {!editorOnly && <ToolButton label="双链 [[笔记名]]" onClick={() => wrap("[[", "]]", "笔记名")}><Link2Icon /></ToolButton>}
            <ToolButton label="分割线" onClick={() => insertBlock("\n\n---\n\n")}><MinusIcon /></ToolButton>
            {!editorOnly && <Sep />}
            {!editorOnly && <ToolButton label="插入图片（也可直接粘贴 / 拖入）" onClick={() => imageInputRef.current?.click()}><ImagePlusIcon /></ToolButton>}
            {!editorOnly && features.drawing && <ToolButton label="画图（流程图 / 示意图）" onClick={() => openDrawing(note.id)}><PenToolIcon /></ToolButton>}
            {!editorOnly && <ToolButton label="导入文件" onClick={() => importInputRef.current?.click()}><UploadIcon /></ToolButton>}
          </div>
        ) : (
          <div className="min-w-0 flex-1" />
        )}

        <div className="flex items-center rounded-md border border-border p-0.5">
          {VIEW_OPTIONS.map(({ mode, label, Icon }) => (
            <button
              key={mode}
              onClick={() => patchUi({ view: mode })}
              title={label}
              aria-label={label}
              aria-pressed={ui.view === mode}
              className={cn(
                "flex items-center gap-1 rounded px-2 py-1 text-xs transition-colors",
                ui.view === mode ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-accent",
              )}
            >
              <Icon className="size-3.5" />
              <span className="hidden md:inline">{label}</span>
            </button>
          ))}
        </div>

        {!editorOnly && <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="icon-sm" variant="ghost" aria-label="更多操作"><EllipsisIcon /></Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-64">
            <DropdownMenuItem onClick={() => togglePin(note.id)}>
              {note.pinned ? <PinOffIcon /> : <PinIcon />} {note.pinned ? "取消置顶" : "置顶笔记"}
            </DropdownMenuItem>
            {features.export && <DropdownMenuItem onClick={exportMarkdown} disabled={exporting !== null}>
              <DownloadIcon /> {exporting === "md" ? "正在导出…" : "导出 Markdown"}
            </DropdownMenuItem>}
            {features.export && <DropdownMenuItem onClick={exportNoteZip} disabled={exporting !== null}>
              <FileArchiveIcon /> {exporting === "zip" ? "正在打包…" : "完整导出（ZIP，含附件与画板）"}
            </DropdownMenuItem>}
            <DropdownMenuItem onClick={() => importInputRef.current?.click()}><UploadIcon /> 导入文件</DropdownMenuItem>
            {features.drawing && <DropdownMenuItem onClick={() => openDrawing(note.id)}><PenToolIcon /> 插入画图</DropdownMenuItem>}
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onClick={() => deleteNote(note.id)}>
              <Trash2Icon /> 删除笔记
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>}
      </div>

      {/* body */}
      <div className="relative flex min-h-0 flex-1 flex-col md:flex-row">
        {showEditor && (
          <div className={cn("relative flex min-h-0 flex-1 flex-col", showPreview && "md:border-r md:border-border")}>
            {!editorOnly && <input
              value={note.title}
              onChange={(e) => updateNote(note.id, { title: e.target.value })}
              placeholder="未命名笔记"
              aria-label="笔记标题"
              className="w-full shrink-0 bg-transparent px-5 pt-4 pb-2 font-serif-cn text-2xl font-bold outline-none placeholder:text-muted-foreground/60 sm:px-8 sm:text-3xl"
            />}
            <textarea
              ref={taRef}
              value={note.content}
              onChange={(e) => { updateNote(note.id, { content: e.target.value }); syncWiki(e.target.value, e.target.selectionStart); }}
              onKeyDown={onKeyDown}
              onKeyUp={(e) => syncWiki(e.currentTarget.value, e.currentTarget.selectionStart)}
              onClick={(e) => syncWiki(e.currentTarget.value, e.currentTarget.selectionStart)}
              onPaste={onPaste}
              onDrop={onDrop}
              onDragOver={onDragOver}
              onDragLeave={() => setDragOver(false)}
              placeholder={editorOnly ? "开始书写 Markdown…" : "开始书写… 支持 Markdown，输入 [[ 链接到其它笔记，可直接粘贴图片"}
              aria-label="笔记正文"
              spellCheck={false}
              className="editor-input min-h-0 flex-1 resize-none bg-transparent px-5 pt-1 pb-4 outline-none sm:px-8"
            />
            {dragOver && (
              <div className="pointer-events-none absolute inset-2 z-20 flex items-center justify-center rounded-lg border-2 border-dashed border-primary/60 bg-accent/70 text-sm font-medium text-primary">
                松开以插入图片 / 导入文件
              </div>
            )}
            {wiki && suggestions.length > 0 && (
              <div className="absolute bottom-3 left-3 z-20 w-72 overflow-hidden rounded-lg border border-border bg-popover shadow-lg rise-in sm:left-6">
                <div className="flex items-center gap-1.5 border-b border-border px-3 py-1.5 text-[11px] text-muted-foreground">
                  <Link2Icon className="size-3" /> 链接到笔记
                  <span className="ml-auto flex items-center gap-1"><CornerDownLeftIcon className="size-3" /> 选择</span>
                </div>
                <div className="max-h-56 overflow-y-auto scrollbar-thin py-1">
                  {suggestions.map((s, i) => (
                    <button
                      key={s.kind === "note" ? s.note.id : `create-${s.title}`}
                      onMouseEnter={() => setWikiIndex(i)}
                      onClick={() => pickSuggestion(s)}
                      className={cn(
                        "flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm",
                        i === wikiIndex ? "bg-accent" : "hover:bg-accent/50",
                      )}
                    >
                      {s.kind === "note" ? (
                        <>
                          <Link2Icon className="size-3.5 shrink-0 text-primary" />
                          <span className="truncate">{s.note.title}</span>
                        </>
                      ) : (
                        <>
                          <PlusIcon className="size-3.5 shrink-0 text-jade" />
                          <span className="truncate">创建「{s.title}」</span>
                        </>
                      )}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
        {showPreview && (
          <div className="min-h-0 flex-1 overflow-y-auto scrollbar-thin px-5 py-4 sm:px-8">
            {!editorOnly && <h1 className="mb-4 font-serif-cn text-2xl font-bold sm:text-3xl">{note.title || "未命名笔记"}</h1>}
            <MarkdownPreview
              content={note.content}
              notes={data.notes}
              baseId={note.baseId}
              onNavigate={selectNote}
              onCreate={editorOnly ? undefined : (title) => createNote(note.baseId, note.folderId, title)}
              onEditDrawing={editorOnly || !features.drawing ? undefined : (sceneId) => openDrawing(note.id, sceneId)}
            />
          </div>
        )}
      </div>

      {/* backlinks */}
      {!editorOnly && <div className="border-t border-border bg-card/40">
        <button
          onClick={() => setBacklinksOpen((v) => !v)}
          className="flex w-full items-center gap-2 px-5 py-2 text-xs font-medium text-muted-foreground hover:text-foreground sm:px-8"
        >
          <Link2Icon className="size-3.5" />
          反向链接 · {backlinks.length}
          <ChevronDownIcon className={cn("ml-auto size-4 transition-transform", backlinksOpen && "rotate-180")} />
        </button>
        {backlinksOpen && (
          <div className="px-5 pb-3 sm:px-8">
            {backlinks.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                还没有其它笔记链接到这里。在别的笔记中写 <code className="rounded bg-secondary px-1">[[{note.title || "笔记名"}]]</code> 即可建立连接。
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {backlinks.map((b) => (
                  <button
                    key={b.id}
                    onClick={() => selectNote(b.id)}
                    className="flex max-w-full items-center gap-1.5 rounded-md border border-border bg-background px-2.5 py-1 text-xs hover:border-primary/40 hover:bg-accent"
                  >
                    <Link2Icon className="size-3 shrink-0 text-primary" />
                    <span className="truncate">{b.title || "未命名笔记"}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>}
    </div>
  );
}

function ToolButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className="flex size-7 shrink-0 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-accent hover:text-foreground [&_svg]:size-4"
    >
      {children}
    </button>
  );
}

function Sep() {
  return <span className="mx-1 h-4 w-px shrink-0 bg-border" />;
}