import { useEffect, useMemo, useRef, useState } from "react";
import {
  CornerDownLeftIcon,
  FileTextIcon,
  InfoIcon,
  SearchIcon,
  SlidersHorizontalIcon,
  XIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useStore } from "../lib/store";
import { excerpt, highlight, relativeTime, searchNotes } from "@mozhi/core";
import type { Note } from "@mozhi/core";

type SearchMode = "all" | "path" | "file" | "tag" | "line" | "section";

const OPTIONS: { key: Exclude<SearchMode, "all">; desc: string }[] = [
  { key: "path", desc: "匹配文件路径" },
  { key: "file", desc: "匹配文件名" },
  { key: "tag", desc: "搜索标签" },
  { key: "line", desc: "以行为单位搜索关键词" },
  { key: "section", desc: "以章节为单位搜索关键词" },
];

type Entry = { note: Note; snippet?: string };

export function SearchView() {
  const { data, patchUi, selectNote } = useStore();
  const [query, setQuery] = useState("");
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [index, setIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const parsed = useMemo(() => {
    const m = query.match(/^(path|file|tag|line|section):\s*([\s\S]*)$/);
    return { mode: (m?.[1] ?? "all") as SearchMode, term: (m ? m[2] : query).trim() };
  }, [query]);

  const folderPathOf = (note: Note) => {
    const names: string[] = [];
    let cur = note.folderId;
    while (cur) {
      const f = data.folders.find((x) => x.id === cur);
      if (!f) break;
      names.unshift(f.name);
      cur = f.parentId;
    }
    const base = data.bases.find((b) => b.id === note.baseId);
    return [base?.name, ...names].filter(Boolean).join("/");
  };

  const entries = useMemo<Entry[]>(() => {
    const { mode, term } = parsed;
    if (!term) {
      return data.notes.slice().sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 8).map((note) => ({ note }));
    }
    const has = (s: string) => (caseSensitive ? s.includes(term) : s.toLowerCase().includes(term.toLowerCase()));
    if (mode === "line" || mode === "section") {
      const out: Entry[] = [];
      for (const note of data.notes) {
        if (mode === "line") {
          for (const line of note.content.split("\n")) {
            const t = line.trim();
            if (t && has(t)) out.push({ note, snippet: t });
            if (out.length >= 60) break;
          }
        } else {
          for (const sec of note.content.split(/(?=^#{1,6}\s)/m)) {
            if (!has(sec)) continue;
            const head = sec.split("\n")[0].replace(/^#{1,6}\s*/, "").trim();
            const hit = sec.split("\n").find((l) => l.trim() && has(l) && !/^#{1,6}\s/.test(l));
            out.push({ note, snippet: [head, hit?.trim()].filter(Boolean).join(" · ") });
            if (out.length >= 60) break;
          }
        }
        if (out.length >= 60) break;
      }
      return out;
    }
    if (mode === "all" && !caseSensitive) {
      return searchNotes(data.notes, term).slice(0, 50).map((h) => ({ note: h.note }));
    }
    return data.notes
      .filter((n) => {
        if (mode === "file") return has(n.title);
        if (mode === "path") return has(folderPathOf(n));
        if (mode === "tag") return n.tags.some((t) => has(t));
        return has(n.title) || has(n.content) || n.tags.some((t) => has(t));
      })
      .slice(0, 50)
      .map((note) => ({ note }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.notes, data.folders, data.bases, parsed, caseSensitive]);

  useEffect(() => { setIndex(0); }, [query, caseSensitive]);
  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-idx="${index}"]`);
    el?.scrollIntoView({ block: "nearest" });
  }, [index]);

  const baseOf = (id: string) => data.bases.find((b) => b.id === id);

  function choose(note: Note) {
    selectNote(note.id);
    patchUi({ sidebarOpen: false });
  }

  function applyOption(key: string) {
    setQuery(`${key}: ${parsed.term}`);
    setOptionsOpen(false);
    inputRef.current?.focus();
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") { e.preventDefault(); setIndex((i) => Math.min(i + 1, entries.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setIndex((i) => Math.max(i - 1, 0)); }
    else if (e.key === "Enter") { e.preventDefault(); if (entries[index]) choose(entries[index].note); }
    else if (e.key === "Escape") { setOptionsOpen(false); }
  }

  return (
    <div className="relative flex h-full flex-col" onKeyDown={onKeyDown}>
      <div className="flex shrink-0 items-center gap-1 px-2 pt-2 pb-1">
        <div className="relative min-w-0 flex-1">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="输入并开始搜索"
            aria-label="搜索所有笔记"
            className="h-8 w-full rounded-md border border-input bg-background pr-14 pl-7 text-xs outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/40"
          />
          {query && (
            <button
              onClick={() => { setQuery(""); inputRef.current?.focus(); }}
              className="absolute top-1/2 right-8 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              aria-label="清除搜索"
            >
              <XIcon className="size-3.5" />
            </button>
          )}
          <button
            onClick={() => setCaseSensitive((v) => !v)}
            aria-label="区分大小写"
            aria-pressed={caseSensitive}
            title="区分大小写"
            className={cn(
              "absolute top-1/2 right-1 -translate-y-1/2 rounded px-1 text-[11px] font-semibold transition-colors",
              caseSensitive ? "bg-accent text-primary" : "text-muted-foreground hover:text-foreground",
            )}
          >
            Aa
          </button>
        </div>
        <button
          onClick={() => setOptionsOpen((v) => !v)}
          aria-label="搜索选项"
          aria-expanded={optionsOpen}
          title="搜索选项"
          className={cn(
            "flex size-8 shrink-0 items-center justify-center rounded-md transition-colors",
            optionsOpen ? "bg-accent text-primary" : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
          )}
        >
          <SlidersHorizontalIcon className="size-4" />
        </button>
      </div>

      {optionsOpen && (
        <div className="absolute top-12 right-2 left-2 z-30 overflow-hidden rounded-lg border border-border bg-popover shadow-lg">
          <div className="flex items-center justify-between border-b border-border px-3 py-2">
            <span className="text-xs font-semibold">搜索选项</span>
            <InfoIcon className="size-3.5 text-muted-foreground" />
          </div>
          {OPTIONS.map((o) => (
            <button
              key={o.key}
              onClick={() => applyOption(o.key)}
              className={cn(
                "flex w-full items-baseline gap-1.5 px-3 py-1.5 text-left text-xs transition-colors hover:bg-accent",
                parsed.mode === o.key && "bg-accent/60",
              )}
            >
              <span className="font-semibold">{o.key}:</span>
              <span className="text-muted-foreground">{o.desc}</span>
            </button>
          ))}
        </div>
      )}

      <div ref={listRef} className="flex-1 overflow-y-auto scrollbar-thin px-1 pb-2">
        {!parsed.term && entries.length > 0 && (
          <div className="px-2 pt-1 pb-1 text-[11px] font-medium text-muted-foreground">最近编辑</div>
        )}
        {entries.length === 0 && (
          <div className="flex flex-col items-center gap-2 px-3 py-10 text-center text-xs text-muted-foreground">
            <FileTextIcon className="size-7 opacity-40" />
            未找到匹配结果。
          </div>
        )}
        {entries.map((entry, i) => {
          const note = entry.note;
          const base = baseOf(note.baseId);
          return (
            <button
              key={note.id + ":" + i}
              data-idx={i}
              onMouseEnter={() => setIndex(i)}
              onClick={() => choose(note)}
              className={cn(
                "flex w-full items-start gap-2 rounded-[4px] px-2 py-1.5 text-left",
                i === index ? "bg-accent" : "hover:bg-accent/50",
              )}
            >
              <span className="mt-1 size-2.5 shrink-0 rounded-full" style={{ background: base?.color ?? "var(--site-muted)" }} />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2">
                  <span className="truncate text-[13px] font-medium" dangerouslySetInnerHTML={{ __html: highlight(note.title || "未命名笔记", parsed.term, caseSensitive) }} />
                  <span className="shrink-0 text-[10px] text-muted-foreground">{base?.name}</span>
                </span>
                <span className="mt-0.5 line-clamp-1 block text-xs text-muted-foreground" dangerouslySetInnerHTML={{ __html: highlight(entry.snippet ?? excerpt(note.content, 60), parsed.term, caseSensitive) }} />
              </span>
              <span className="mt-0.5 shrink-0 text-[10px] text-muted-foreground">{relativeTime(note.updatedAt)}</span>
            </button>
          );
        })}
      </div>

      <div className="flex shrink-0 items-center gap-3 border-t border-border px-3 py-1.5 text-[11px] text-muted-foreground">
        <span className="flex items-center gap-1"><CornerDownLeftIcon className="size-3" /> 打开</span>
        <span>↑↓ 选择</span>
        <span className="ml-auto">{entries.length} 条结果</span>
      </div>
    </div>
  );
}