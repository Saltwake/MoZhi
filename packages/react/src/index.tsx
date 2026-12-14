"use client";
import { flushSync } from "react-dom";
import { useEffect, useRef, type CSSProperties } from "react";
import { mountMozhi } from "./embed.js";
import type { EmbedOptions, NotebookOptions, EditorOptions, GraphOptions } from "./options.js";

export type { EmbedOptions, NotebookOptions, EditorOptions, GraphOptions } from "./options.js";
export type { Note, Base, Folder, StorageAdapter } from "@mozhi/core";

type Layout = { className?: string; style?: CSSProperties; height?: string | number };
export type MozhiNotebookProps = NotebookOptions & Layout;
export type MozhiEditorProps = EditorOptions & Layout;
export type MozhiGraphProps = GraphOptions & Layout;

function Frame({ className, style, height = 640, ...options }: EmbedOptions & Layout) {
  const host = useRef<HTMLDivElement>(null);
  const instance = useRef<ReturnType<typeof mountMozhi> | null>(null);
  const book = options.mode === "notebook" ? options : undefined;
  const flags = JSON.stringify(book?.features);
  useEffect(() => {
    let disposed = false;
    // Strict Mode may immediately tear down the first effect. Avoid a second database seed.
    queueMicrotask(() => {
      if (disposed || !host.current) return;
      host.current.textContent = "";
      try { instance.current = mountMozhi(host.current, options); }
      catch (error) {
        host.current.textContent = "墨知无法启动，请检查工作区和页面安全策略。";
        if (options.onError) options.onError(error);
        else console.error(error);
      }
    });
    return () => {
      disposed = true;
      instance.current?.destroy();
      instance.current = null;
    };
  }, [options.mode, book?.workspaceId, book?.storage, book?.aiEndpoint, flags, options.nonce]);
  useEffect(() => { instance.current?.update(options); });
  return <div ref={host} className={className} style={{ width: "100%", height, minWidth: 0, ...style }} />;
}

export function MozhiNotebook(props: MozhiNotebookProps) { return <Frame {...props} mode="notebook" />; }
export function MozhiEditor(props: MozhiEditorProps) { return <Frame height={360} {...props} mode="editor" onChange={value => flushSync(() => props.onChange(value))} />; }
export function MozhiGraph(props: MozhiGraphProps) { return <Frame height={420} {...props} mode="graph" />; }
