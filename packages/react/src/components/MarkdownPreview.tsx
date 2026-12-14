import { useEffect, useMemo, useReducer, useRef } from "react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { renderMarkdown } from "../lib/markdown";
import { resolveNote } from "@mozhi/core";
import { attachmentVersion, downloadAttachment, getAttachment, subscribeAttachments } from "../lib/attachments";
import type { Note } from "@mozhi/core";

export function MarkdownPreview({
  content,
  notes,
  baseId,
  onNavigate,
  onCreate,
  onEditDrawing,
  className,
}: {
  content: string;
  notes: Note[];
  baseId?: string;
  onNavigate: (noteId: string) => void;
  onCreate?: (title: string) => void;
  onEditDrawing?: (sceneId: string) => void;
  className?: string;
}) {
  const titles = useMemo(() => notes.map((n) => n.title), [notes]);
  const [, bump] = useReducer((x: number) => x + 1, 0);
  useEffect(() => subscribeAttachments(bump), []);
  const attVersion = attachmentVersion();
  const html = useMemo(
    () => renderMarkdown(content, titles),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [content, titles, attVersion],
  );
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const handler = (e: MouseEvent) => {
      const target = e.target as HTMLElement;

      const draw = target.closest?.("img[data-draw-scene]");
      if (draw && onEditDrawing) {
        e.preventDefault();
        onEditDrawing(draw.getAttribute("data-draw-scene") ?? "");
        return;
      }

      const dl = target.closest?.("a[data-attachment]");
      if (dl) {
        e.preventDefault();
        const att = getAttachment(dl.getAttribute("data-attachment") ?? "");
        if (att) void downloadAttachment(att).catch(() => toast.error("下载失败，请重试"));
        return;
      }

      const wiki = target.closest?.("a[data-wiki]");
      if (wiki) {
        e.preventDefault();
        const title = wiki.getAttribute("data-wiki") ?? "";
        const note = resolveNote(notes, title, baseId);
        if (note) onNavigate(note.id);
        else if (onCreate) onCreate(title);
        return;
      }

    };
    el.addEventListener("click", handler);
    return () => el.removeEventListener("click", handler);
  }, [notes, baseId, onNavigate, onCreate, onEditDrawing]);

  if (!content.trim()) {
    return (
      <div className={cn("flex h-full items-center justify-center text-sm text-muted-foreground", className)}>
        空白笔记 · 在左侧开始书写，预览会实时呈现
      </div>
    );
  }

  return (
    <div
      ref={ref}
      className={cn("md-body", className)}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}