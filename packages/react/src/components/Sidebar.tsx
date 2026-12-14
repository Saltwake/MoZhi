import { FolderIcon, SearchIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { useStore } from "../lib/store";
import { Explorer } from "./Explorer";
import { SearchView } from "./SearchView";

const MIN_EDITOR_W = 360;

const TABS = [
  { key: "files", label: "文件列表", Icon: FolderIcon },
  { key: "search", label: "搜索", Icon: SearchIcon },
] as const;

export function Sidebar({ resizable = false }: { resizable?: boolean }) {
  const { ui, patchUi } = useStore();

  function sideMax() {
    if (!window.matchMedia("(min-width: 768px)").matches) return Math.max(160, window.innerWidth - 60);
    return Math.max(160, window.innerWidth - 44 - (ui.aiOpen ? ui.aiWidth : 0) - MIN_EDITOR_W);
  }

  function onResizeDown(e: React.PointerEvent<HTMLDivElement>) {
    e.preventDefault();
    const startX = e.clientX;
    const startW = e.currentTarget.parentElement?.getBoundingClientRect().width ?? ui.sideWidth;
    const move = (ev: PointerEvent) => {
      patchUi({ sideWidth: Math.min(sideMax(), Math.max(160, startW + ev.clientX - startX)) });
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  return (
    <div
      className={cn("relative flex h-full min-h-0 flex-col bg-sidebar paper-grain", resizable && "max-md:!w-full border-r border-border")}
      style={resizable ? { width: ui.sideWidth } : undefined}
    >
      <div
        role="tablist"
        aria-label="侧栏视图"
        className="flex shrink-0 items-center gap-1 border-b border-border px-2 pt-2 pb-1"
      >
        {TABS.map(({ key, label, Icon }) => (
          <button
            key={key}
            role="tab"
            aria-label={label}
            title={label}
            aria-selected={ui.sideTab === key}
            onClick={() => patchUi({ sideTab: key })}
            className={cn(
              "flex size-8 items-center justify-center rounded-md transition-colors",
              ui.sideTab === key
                ? "bg-accent text-primary"
                : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
            )}
          >
            <Icon className="size-4" />
          </button>
        ))}
      </div>
      <div className="flex min-h-0 flex-1 flex-col">
        {ui.sideTab === "files" ? <Explorer /> : <SearchView />}
      </div>
      {resizable && (
        <div
          className="absolute inset-y-0 -right-1 z-10 w-2 cursor-col-resize touch-none transition-colors hover:bg-primary/40 active:bg-primary/60"
          onPointerDown={onResizeDown}
          role="separator"
          aria-label="调整侧栏宽度"
          aria-orientation="vertical"
        />
      )}
    </div>
  );
}