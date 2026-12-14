import { useEffect, type CSSProperties } from "react";
import { cn } from "@/lib/utils";
import { Toaster } from "@/components/ui/sonner";
import { editorOnly, graphOnly, features } from "./runtime";
import { StoreProvider, useStore } from "./lib/store";
import { TopBar } from "./components/TopBar";
import { Ribbon } from "./components/Ribbon";
import { Sidebar } from "./components/Sidebar";
import { Editor } from "./components/Editor";
import { AiPanel } from "./components/AiPanel";
import { GraphView } from "./components/GraphView";
import { DrawingBoard } from "./components/DrawingBoard";

export default function App() {
  return (
    <StoreProvider>
      <Shell />
    </StoreProvider>
  );
}

function Shell() {
  const { loading, ui, patchUi } = useStore();

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (editorOnly || graphOnly || !features.sidebar || e.defaultPrevented) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        const desktop = window.matchMedia("(min-width: 768px)").matches;
        const open = desktop ? ui.explorerOpen : ui.sidebarOpen;
        if (open && ui.sideTab === "search") {
          patchUi(desktop ? { explorerOpen: false } : { sidebarOpen: false });
        } else {
          patchUi({
            sideTab: "search",
            graphOpen: false,
            drawingOpen: false,
            drawingSceneId: null,
            explorerOpen: true,
            sidebarOpen: true,
            ...(desktop ? {} : { aiOpen: false }),
          });
        }
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ui.explorerOpen, ui.sidebarOpen, ui.sideTab, patchUi]);

  if (loading) {
    return (
      <div className="flex h-dvh flex-col items-center justify-center gap-4 bg-background paper-grain">
        <span className="seal-mark flex size-14 items-center justify-center rounded-xl font-serif-cn text-2xl rise-in">墨</span>
        <div className="font-serif-cn text-lg font-semibold">墨知</div>
        <div className="ai-thinking flex gap-1 text-primary"><span>●</span><span>●</span><span>●</span></div>
      </div>
    );
  }

  if (editorOnly) return <main className="h-dvh"><Editor /><Toaster theme={ui.theme} /></main>;
  if (graphOnly) return <GraphView />;

  const resolvedTheme = ui.theme === "system" ? "system" : ui.theme;

  return (
    <div
      className="flex h-dvh overflow-hidden bg-background text-foreground"
      style={{
        "--ai-w": ui.aiOpen ? `${ui.aiWidth}px` : "0px",
        "--side-left": `calc(2.75rem + ${ui.explorerOpen ? ui.sideWidth : 0}px)`,
      } as CSSProperties}
    >
      <Ribbon />
      <div className="flex min-w-0 flex-1">
        {/* desktop explorer */}
        {ui.explorerOpen && (
          <aside className="hidden shrink-0 md:block">
            <Sidebar resizable />
          </aside>
        )}
        <div className="flex min-w-0 flex-1 flex-col">
          {!ui.graphOpen && !ui.drawingOpen && <TopBar />}
          <div className="relative flex min-h-0 flex-1">
            {/* mobile drawer */}
            {ui.sidebarOpen && (
              <div className="fixed inset-y-0 right-0 left-11 z-[55] md:hidden">
                <div className="absolute inset-0 bg-black/40" onClick={() => patchUi({ sidebarOpen: false })} />
                <div className="absolute inset-y-0 left-0 max-w-[calc(100%-1rem)] bg-sidebar shadow-xl rise-in" style={{ width: ui.sideWidth }}>
                  <Sidebar resizable />
                </div>
              </div>
            )}

            {/* mobile inline explorer */}
            {features.sidebar && <div className={cn("min-h-0 w-full md:hidden", ui.listOpen ? "block" : "hidden")}>
              <Sidebar />
            </div>}

            {/* editor */}
            <div className={cn("min-h-0 min-w-0 flex-1", features.sidebar && ui.listOpen ? "hidden md:block" : "block")}>
              <Editor />
            </div>
          </div>
        </div>
      </div>

      {features.ai && <AiPanel />}
      {features.graph && <GraphView />}
      {features.drawing && <DrawingBoard />}
      <Toaster theme={resolvedTheme} position="bottom-center" />
    </div>
  );
}