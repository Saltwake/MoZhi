export type Base = {
  id: string;
  name: string;
  icon: string;
  color: string;
  createdAt: number;
  order: number;
};

export type Folder = {
  id: string;
  baseId: string;
  parentId: string | null;
  name: string;
  order: number;
  createdAt: number;
};

export type Note = {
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

export type AppData = {
  bases: Base[];
  folders: Folder[];
  notes: Note[];
};

export type Attachment = {
  id: string;
  name: string;
  mime: string;
  dataUrl: string;
  createdAt: number;
  /** For diagram images: id of the editable scene attachment. */
  sceneId?: string;
};

export type SortMode = "updated" | "created" | "title" | "manual";
export type ViewMode = "edit" | "split" | "preview";
export type ThemeMode = "light" | "dark" | "system";

export type AiAction = "summary" | "polish" | "outline" | "correct" | "quiz" | "explain" | "chat";

export const BASE_COLORS = [
  "#bf3b2b",
  "#2f7d6e",
  "#c08a2e",
  "#5b7db1",
  "#9a6bb0",
  "#4a8f9c",
];

export const BASE_ICONS = [
  "book",
  "brain",
  "pen",
  "flask",
  "leaf",
  "code",
  "compass",
  "music",
] as const;