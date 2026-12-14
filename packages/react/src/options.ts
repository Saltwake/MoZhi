import type { Base, Note, StorageAdapter, ThemeMode, ViewMode } from "@mozhi/core";

export interface CommonOptions {
  theme?: ThemeMode;
  title?: string;
  /** Optional CSP nonce for the frame's bundled script and stylesheet. */
  nonce?: string;
  onError?: (error: unknown) => void;
}

export interface NotebookOptions extends CommonOptions {
  workspaceId: string;
  storage?: StorageAdapter;
  aiEndpoint?: string;
  features?: Partial<Record<"ai" | "graph" | "drawing" | "export" | "sidebar", boolean>>;
  onNoteChange?: (note: Note) => void;
  onSelectNote?: (id: string) => void;
}
export interface EditorOptions extends CommonOptions {
  value: string;
  onChange: (value: string) => void;
  initialView?: ViewMode;
}
export interface GraphOptions extends CommonOptions {
  notes: Note[];
  bases?: Base[];
  onSelectNote?: (id: string) => void;
}

export type EmbedOptions = ({ mode: "notebook" } & NotebookOptions)
  | ({ mode: "editor" } & EditorOptions) | ({ mode: "graph" } & GraphOptions);

export interface FrameBridge {
  options: EmbedOptions;
  update?: (options: EmbedOptions) => void;
  dispose?: () => void;
}
export type MozhiWindow = Window & { __mozhiBridge?: FrameBridge };
