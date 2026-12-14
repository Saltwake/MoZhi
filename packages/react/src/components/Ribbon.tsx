import { features } from "../runtime";
import type { ReactNode } from "react";
import { toast } from "sonner";
import {
  CalendarDaysIcon,
  NetworkIcon,
  PanelLeftCloseIcon,
  PanelLeftOpenIcon,
  PenToolIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useStore } from "../lib/store";

function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function RibbonButton({ label, active, onClick, children }: {
  label: string;
  active?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      aria-label={label}
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "group relative flex size-9 items-center justify-center rounded-md transition-colors",
        active ? "bg-accent text-primary" : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
      )}
    >
      {children}
      <span
        role="tooltip"
        className="pointer-events-none absolute left-full top-1/2 z-[80] ml-2 -translate-y-1/2 whitespace-nowrap rounded-md bg-foreground px-2 py-1 text-[11px] font-medium text-background opacity-0 shadow-md transition-opacity group-hover:opacity-100 group-hover:delay-150 group-focus-visible:opacity-100"
      >
        {label}
      </span>
    </button>
  );
}

export function Ribbon() {
  const { data, ui, patchUi, createNote, createBase, createFolder, selectNote, openGraph, openDrawing } = useStore();
  const isDesktop = typeof window !== "undefined" && window.matchMedia("(min-width: 768px)").matches;
  const panelVisible = isDesktop ? ui.explorerOpen : ui.sidebarOpen;
  const overlayOpen = ui.graphOpen || ui.drawingOpen;
  const today = todayStr();
  const activeNote = data.notes.find((n) => n.id === ui.activeNoteId);
  const diaryActive = !!activeNote && activeNote.title === today && !overlayOpen;

  function togglePanel() {
    if (panelVisible) {
      patchUi(isDesktop ? { explorerOpen: false } : { sidebarOpen: false });
      return;
    }
    patchUi(isDesktop ? { explorerOpen: true } : { sidebarOpen: true, aiOpen: false });
  }

  function openDiary() {
    const baseId = ui.activeBaseId ?? data.bases[0]?.id ?? createBase("我的知识库");
    const folder = data.folders.find((f) => f.baseId === baseId && f.name === today);
    const folderId = folder?.id ?? createFolder(baseId, null, today);
    const existing = data.notes.find((n) => n.baseId === baseId && n.folderId === folderId && n.title === today);
    const noteId = existing?.id ?? createNote(baseId, folderId, today);
    selectNote(noteId);
    patchUi({
      graphOpen: false,
      drawingOpen: false,
      drawingSceneId: null,
      aiOpen: false,
      sideTab: "files",
      explorerOpen: features.sidebar,
      sidebarOpen: features.sidebar && (!isDesktop || ui.sidebarOpen),
      folderFilter: folderId,
      revealFolderId: folderId,
      query: "",
      tagFilter: null,
    });
    toast.success(existing ? `已打开今日日记「${today}」` : `已创建今日日记「${today}」`);
  }

  return (
    <nav
      aria-label="功能导航"
      className="pointer-events-auto relative z-[60] flex w-11 shrink-0 flex-col items-center gap-1 border-r border-border bg-sidebar py-2 paper-grain"
    >
      {features.sidebar && <RibbonButton label={panelVisible ? "收起" : "展开"} active={panelVisible} onClick={togglePanel}>
        {panelVisible
          ? <PanelLeftCloseIcon className="size-[18px]" />
          : <PanelLeftOpenIcon className="size-[18px]" />}
      </RibbonButton>}
      <RibbonButton label="创建/打开今日日记" active={diaryActive} onClick={openDiary}>
        <CalendarDaysIcon className="size-[18px]" />
      </RibbonButton>
      {features.graph && <RibbonButton label="知识图谱" active={ui.graphOpen} onClick={openGraph}>
        <NetworkIcon className="size-[18px]" />
      </RibbonButton>}
      {features.drawing && <RibbonButton label="画图" active={ui.drawingOpen} onClick={() => openDrawing(ui.activeNoteId)}>
        <PenToolIcon className="size-[18px]" />
      </RibbonButton>}
    </nav>
  );
}