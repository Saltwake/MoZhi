import { features } from "../runtime";
import {
  CheckIcon,
  MonitorIcon,
  MoonIcon,
  PlusIcon,
  SparklesIcon,
  SunIcon,
  XIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useStore } from "../lib/store";
import type { Note, ThemeMode } from "@mozhi/core";

const THEME_META: Record<ThemeMode, { label: string; Icon: typeof SunIcon }> = {
  light: { label: "浅色", Icon: SunIcon },
  dark: { label: "深色", Icon: MoonIcon },
  system: { label: "跟随系统", Icon: MonitorIcon },
};

export function TopBar() {
  const { data, ui, openAi, setTheme, selectNote, closeTab, createNote } = useStore();
  const ThemeIcon = THEME_META[ui.theme].Icon;
  const tabs = ui.openTabs
    .map((id) => data.notes.find((n) => n.id === id))
    .filter((n): n is Note => !!n);

  return (
    <header className="z-30 flex h-11 shrink-0 items-stretch border-b border-border bg-card/80 backdrop-blur paper-grain">
      <div
        role="tablist"
        aria-label="打开的笔记"
        className="scrollbar-thin flex min-w-0 flex-1 items-stretch overflow-x-auto"
      >
        {tabs.map((n) => {
          const active = n.id === ui.activeNoteId;
          const title = n.title || "未命名笔记";
          return (
            <div
              key={n.id}
              role="tab"
              aria-selected={active}
              className={cn(
                "group flex min-w-0 max-w-44 shrink-0 items-center gap-1 border-r border-border px-2.5",
                active ? "bg-background text-foreground" : "text-muted-foreground hover:bg-accent/50",
              )}
            >
              <button
                onClick={() => selectNote(n.id)}
                title={title}
                className="min-w-0 flex-1 truncate py-1 text-xs font-medium"
              >
                {title}
              </button>
              <button
                onClick={() => closeTab(n.id)}
                aria-label={`关闭标签 ${title}`}
                className={cn(
                  "flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground transition-opacity hover:bg-accent hover:text-foreground",
                  active ? "opacity-70" : "opacity-40 group-hover:opacity-100",
                )}
              >
                <XIcon className="size-3.5" />
              </button>
            </div>
          );
        })}
        <button
          aria-label="新建笔记"
          title="新建笔记"
          disabled={!ui.activeBaseId}
          onClick={() => ui.activeBaseId && createNote(ui.activeBaseId, ui.folderFilter)}
          className="flex w-9 shrink-0 items-center justify-center text-muted-foreground transition-colors hover:bg-accent/60 hover:text-foreground disabled:opacity-40"
        >
          <PlusIcon className="size-4" />
        </button>
      </div>

      {!ui.aiOpen && (
        <div className="flex shrink-0 items-center gap-1.5 border-l border-border px-2">
          {features.ai && <Button
            size="sm"
            variant="outline"
            onClick={() => openAi(ui.aiAction)}
            title="AI 助手：总结 / 润色 / 大纲 / 纠错 / 提问考察 / 讲解 / 自由对话"
          >
            <SparklesIcon /> <span className="hidden sm:inline">AI 助手</span>
          </Button>}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="icon-sm" variant="ghost" aria-label="切换主题" title={`主题：${THEME_META[ui.theme].label}`}>
                <ThemeIcon />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-40">
              {(Object.keys(THEME_META) as ThemeMode[]).map((m) => {
                const { label, Icon } = THEME_META[m];
                return (
                  <DropdownMenuItem key={m} onClick={() => setTheme(m)}>
                    <Icon /> {label}
                    {ui.theme === m && <CheckIcon className="ml-auto text-primary" />}
                  </DropdownMenuItem>
                );
              })}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}
    </header>
  );
}