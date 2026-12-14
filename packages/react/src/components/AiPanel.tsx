import { preferences } from "../runtime";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  ArrowDownToLineIcon,
  CheckIcon,
  ChevronDownIcon,
  CircleStopIcon,
  CopyIcon,
  CpuIcon,
  GraduationCapIcon,
  MessageCircleIcon,
  ReplaceIcon,
  RotateCcwIcon,
  SendIcon,
  SparklesIcon,
  XIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { AI_WIDTH_KEY, useActiveNote, useStore } from "../lib/store";
import { MarkdownPreview } from "./MarkdownPreview";
import { AI_ACTION_HINT, AI_ACTION_LABEL, streamAi } from "../lib/ai";
import { isChatAction, type ChatMsg } from "../lib/aiPrompts";
import { activeModel, loadSettings, subscribeAiSettings, type AiSettings } from "../lib/aiSettings";
import { AiSettingsDialog } from "./AiSettingsDialog";
import type { AiAction } from "@mozhi/core";

type Status = "idle" | "streaming" | "done" | "error";
type PanelMsg = ChatMsg & { auto?: boolean };
const ACTIONS: AiAction[] = ["summary", "polish", "outline", "correct", "quiz", "explain"];
const QUIZ_START = "请开始考察，出第 1 题。";
const EXPLAIN_START = "请开始讲解这篇笔记的核心内容。";
const MODEL_KEY = "mozhi-ai-model";
const MIN_AI_W = 240;
const MIN_EDITOR_W = 360;

export function AiPanel() {
  const { data, ui, patchUi, updateNote, selectNote } = useStore();
  const note = useActiveNote();
  const noteRef = useRef(note);
  noteRef.current = note;
  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<Status>("idle");
  const [output, setOutput] = useState("");
  const [errMsg, setErrMsg] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [chats, setChats] = useState<Record<string, PanelMsg[]>>({});
  const [chatBusy, setChatBusy] = useState(false);
  const [chatErr, setChatErr] = useState("");
  const [draft, setDraft] = useState("");
  const [freeDraft, setFreeDraft] = useState("");
  const [cloudModel, setCloudModel] = useState(() => { try { return preferences.getItem(MODEL_KEY) ?? ""; } catch { return ""; } });
  const [isDesktop, setIsDesktop] = useState(() => window.matchMedia("(min-width: 768px)").matches);
  const chatsRef = useRef(chats);
  chatsRef.current = chats;
  const busyRef = useRef(false);
  const skipAutoRef = useRef(false);
  const dragRef = useRef<{ x: number; w: number } | null>(null);
  const [settings, setSettings] = useState<AiSettings>(loadSettings);
  const active = activeModel(settings);
  const chatMode = isChatAction(ui.aiAction);
  const modelLabel = active ? active.name.trim() || active.model.trim() : cloudModel || "内置云端 AI";

  useEffect(() => subscribeAiSettings(() => setSettings(loadSettings())), []);

  useEffect(() => {
    const mq = window.matchMedia("(min-width: 768px)");
    const onChange = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  function rememberModel(m: string) {
    // Only the builtin cloud path should set the fallback badge; a custom model's
    // meta event must not overwrite it, or switching back to builtin shows the wrong name.
    if (activeModel(loadSettings())) return;
    setCloudModel(m);
    try { preferences.setItem(MODEL_KEY, m); } catch { /* badge falls back to generic label */ }
  }

  function pushChat(key: string, msgs: PanelMsg[]) {
    chatsRef.current = { ...chatsRef.current, [key]: msgs };
    setChats(chatsRef.current);
  }

  function runChat(key: string, action: "quiz" | "explain" | "chat", history: PanelMsg[]) {
    const n = noteRef.current;
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    busyRef.current = true;
    setChatBusy(true);
    setChatErr("");
    let acc = "";
    pushChat(key, [...history, { role: "assistant", content: "" }]);
    void streamAi({ action, title: n?.title ?? "", content: n?.content ?? "", messages: history }, (e) => {
      if (ac.signal.aborted) return;
      if (e.type === "meta") { rememberModel(e.model); return; }
      const cur = chatsRef.current[key] ?? [];
      if (e.type === "delta") {
        acc += e.text;
        pushChat(key, [...cur.slice(0, -1), { role: "assistant", content: acc }]);
      } else if (e.type === "done") {
        if (e.text) pushChat(key, [...cur.slice(0, -1), { role: "assistant", content: e.text }]);
        busyRef.current = false;
        setChatBusy(false);
      } else {
        pushChat(key, acc ? [...cur.slice(0, -1), { role: "assistant", content: acc }] : cur.slice(0, -1));
        setChatErr(e.message);
        busyRef.current = false;
        setChatBusy(false);
      }
    }, ac.signal);
  }

  function chatKey(action: AiAction) { return `${noteRef.current?.id ?? "global"}:${action}`; }

  function sendChat(text: string) {
    const action = ui.aiAction;
    const trimmed = text.trim();
    if (!trimmed || busyRef.current || !isChatAction(action)) return;
    if (action !== "chat" && !noteRef.current?.content.trim()) return;
    setDraft("");
    const key = chatKey(action);
    runChat(key, action, [...(chatsRef.current[key] ?? []), { role: "user", content: trimmed }]);
  }

  /** Free chat is reachable from any mode: it switches to the chat tab and keeps its history. */
  function sendFree(text: string) {
    const trimmed = text.trim();
    if (!trimmed || busyRef.current) return;
    setFreeDraft("");
    skipAutoRef.current = true;
    patchUi({ aiAction: "chat" });
    const key = chatKey("chat");
    runChat(key, "chat", [...(chatsRef.current[key] ?? []), { role: "user", content: trimmed }]);
  }

  function restartChat() {
    const action = ui.aiAction;
    if (!isChatAction(action)) return;
    const key = chatKey(action);
    if (action === "chat") { pushChat(key, []); return; }
    if (!noteRef.current?.content.trim()) return;
    pushChat(key, []);
    runChat(key, action, [{ role: "user", content: action === "quiz" ? QUIZ_START : EXPLAIN_START, auto: true }]);
  }

  function stopChat() {
    abortRef.current?.abort();
    busyRef.current = false;
    setChatBusy(false);
  }

  function start(action: AiAction) {
    const n = noteRef.current;
    abortRef.current?.abort();
    setOutput("");
    setErrMsg("");
    if (!n || !n.content.trim()) { setStatus("idle"); return; }
    const ac = new AbortController();
    abortRef.current = ac;
    setStatus("streaming");
    let acc = "";
    void streamAi({ action, title: n.title, content: n.content }, (e) => {
      if (ac.signal.aborted) return;
      if (e.type === "meta") { rememberModel(e.model); return; }
      if (e.type === "delta") { acc += e.text; setOutput(acc); }
      else if (e.type === "done") { if (e.text) { acc = e.text; setOutput(acc); } setStatus("done"); }
      else { setErrMsg(e.message); setStatus("error"); }
    }, ac.signal);
  }
  const startRef = useRef(start);
  startRef.current = start;
  const runChatRef = useRef(runChat);
  runChatRef.current = runChat;

  useEffect(() => {
    if (!ui.aiOpen) {
      abortRef.current?.abort();
      busyRef.current = false;
      setChatBusy(false);
      return;
    }
    if (skipAutoRef.current) { skipAutoRef.current = false; return; }
    abortRef.current?.abort();
    busyRef.current = false;
    setChatBusy(false);
    const n = noteRef.current;
    if (ui.aiAction === "quiz" || ui.aiAction === "explain") {
      if (!n?.content.trim()) return;
      const key = `${n.id}:${ui.aiAction}`;
      if ((chatsRef.current[key] ?? []).length === 0) {
        runChatRef.current(key, ui.aiAction, [
          { role: "user", content: ui.aiAction === "quiz" ? QUIZ_START : EXPLAIN_START, auto: true },
        ]);
      }
    } else if (ui.aiAction !== "chat") {
      startRef.current(ui.aiAction);
    }
  }, [ui.aiOpen, ui.aiAction, note?.id]);

  useEffect(() => () => abortRef.current?.abort(), []);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [output, status, chats, chatBusy]);

  // Keep the stored width within the current limit when the sidebar or window changes.
  useEffect(() => {
    if (!ui.aiOpen || !isDesktop) return;
    const fit = () => {
      const max = aiMaxW();
      if (ui.aiWidth > max) patchUi({ aiWidth: max });
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [ui.aiOpen, ui.aiWidth, ui.sideWidth, ui.explorerOpen, isDesktop, patchUi]);

  function stop() {
    abortRef.current?.abort();
    setStatus(output ? "done" : "idle");
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(output);
      toast.success("已复制 AI 结果");
    } catch {
      toast.error("复制失败，请手动选择文本");
    }
  }

  function append() {
    const n = noteRef.current;
    if (!n || !output) return;
    const heading =
      ui.aiAction === "summary" ? "## AI 知识点总结"
      : ui.aiAction === "outline" ? "## AI 大纲"
      : ui.aiAction === "correct" ? "## AI 纠错报告"
      : "## AI 润色稿";
    updateNote(n.id, { content: `${n.content.replace(/\s+$/, "")}\n\n---\n\n${heading}\n\n${output}\n` });
    toast.success("已插入到笔记末尾");
  }

  function replace() {
    const n = noteRef.current;
    if (!n || !output) return;
    updateNote(n.id, { content: output });
    toast.success("已用 AI 结果替换正文", {
      action: { label: "撤销", onClick: () => updateNote(n.id, { content: n.content }) },
    });
  }

  // 44px ribbon + 360px editor: drag freely, but never past the sidebar/editor.
  function aiMaxW() { return Math.max(MIN_AI_W, window.innerWidth - 44 - (ui.explorerOpen ? ui.sideWidth : 0) - MIN_EDITOR_W); }
  function clampW(w: number) { return Math.max(0, Math.min(w, aiMaxW())); }
  function persistWidth(w: number) { try { preferences.setItem(AI_WIDTH_KEY, String(w)); } catch { /* width stays session-only */ } }
  function onHandleDown(e: React.PointerEvent<HTMLDivElement>) { e.preventDefault(); e.currentTarget.focus(); e.currentTarget.setPointerCapture(e.pointerId); const rendered = e.currentTarget.parentElement?.getBoundingClientRect().width ?? ui.aiWidth; dragRef.current = { x: e.clientX, w: rendered }; }
  function onHandleMove(e: React.PointerEvent<HTMLDivElement>) { const d = dragRef.current; if (!d) return; patchUi({ aiWidth: clampW(d.w + (d.x - e.clientX)) }); }
  function onHandleUp() { if (!dragRef.current) return; dragRef.current = null; persistWidth(ui.aiWidth); }
  function onHandleKey(e: React.KeyboardEvent) { if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return; e.preventDefault(); const w = clampW(ui.aiWidth + (e.key === "ArrowLeft" ? 16 : -16)); patchUi({ aiWidth: w }); persistWidth(w); }

  const hasContent = !!note?.content.trim();
  const needNote = ui.aiAction !== "chat";
  const msgs = chats[`${note?.id ?? "global"}:${ui.aiAction}`] ?? [];

  if (!ui.aiOpen) return null;

  return (
    <>
      <aside aria-label="AI 助手" className={cn("flex flex-col border-l border-border bg-card", isDesktop ? "relative h-full shrink-0" : "fixed top-11 bottom-0 left-11 right-0 z-[70]")} style={isDesktop ? { width: ui.aiWidth, maxWidth: `max(${MIN_AI_W}px, calc(100vw - 2.75rem - ${ui.explorerOpen ? `${ui.sideWidth}px` : "0px"} - ${MIN_EDITOR_W}px))` } : undefined}>
        {isDesktop && (
          <div role="separator" aria-orientation="vertical" aria-label="拖动调节 AI 面板宽度" tabIndex={0}
            onPointerDown={onHandleDown} onPointerMove={onHandleMove} onPointerUp={onHandleUp}
            onDoubleClick={() => { patchUi({ aiWidth: 400 }); persistWidth(400); }} onKeyDown={onHandleKey}
            className="absolute inset-y-0 -left-1 z-10 w-2 cursor-col-resize touch-none hover:bg-primary/30 focus-visible:bg-primary/40 focus-visible:outline-none" />
        )}
        <div className="flex items-center gap-1.5 border-b border-border px-2 py-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                aria-label="选择功能"
                title={AI_ACTION_HINT[ui.aiAction]}
                className="flex min-w-0 items-center gap-1 rounded-md bg-primary px-2.5 py-1.5 text-xs font-medium text-primary-foreground transition-opacity hover:opacity-90"
              >
                <SparklesIcon className="size-3.5 shrink-0" />
                <span className="truncate">{AI_ACTION_LABEL[ui.aiAction]}</span>
                <ChevronDownIcon className="size-3.5 shrink-0 opacity-80" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-52">
              <DropdownMenuLabel className="text-[11px] font-normal text-muted-foreground">选择功能</DropdownMenuLabel>
              {ACTIONS.map((a) => (
                <DropdownMenuItem key={a} onClick={() => patchUi({ aiAction: a })}>
                  <span className="min-w-0 flex-1">{AI_ACTION_LABEL[a]}</span>
                  {ui.aiAction === a && <CheckIcon className="text-primary" />}
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => patchUi({ aiAction: "chat" })}>
                <MessageCircleIcon />
                <span className="min-w-0 flex-1">自由对话</span>
                {ui.aiAction === "chat" && <CheckIcon className="text-primary" />}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <div className="min-w-0 flex-1" />

          <Button size="sm" variant="outline" className="shrink-0 gap-1.5 px-2 text-xs"
            onClick={() => setSettingsOpen(true)} aria-haspopup="dialog"
            title={`当前模型：${modelLabel}`}>
            <CpuIcon className="size-3.5 text-primary" />大模型管理
          </Button>
          <Button size="icon-sm" variant="ghost" onClick={() => patchUi({ aiOpen: false })} aria-label="关闭 AI 助手" title="关闭"><XIcon /></Button>
        </div>
        <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto scrollbar-thin px-4 py-3">
          {!hasContent && needNote && (<Empty text="这篇笔记还没有内容。先写点什么，再让 AI 帮你总结、纠错或考察；也可以直接切到自由对话聊点别的。" />)}
          {hasContent && !chatMode && (
            <>
              {status === "idle" && <Empty text="点击下方「生成」开始。" />}
              {status === "error" && (<div className="rounded-lg border border-destructive/30 bg-accent px-4 py-3 text-sm text-destructive">{errMsg || "AI 处理失败，请稍后重试。"}</div>)}
              {(status === "streaming" || status === "done") && (
                <>
                  <MarkdownPreview content={output} notes={data.notes} baseId={note?.baseId} onNavigate={(id) => selectNote(id)} />
                  {status === "streaming" && (<span className="ai-thinking mt-2 inline-flex gap-1 text-primary"><span>●</span><span>●</span><span>●</span></span>)}
                </>
              )}
            </>
          )}
          {chatMode && (
            <div className="flex flex-col gap-3">
              {msgs.length === 0 && !chatBusy && (<Empty text={ui.aiAction === "chat" ? "想聊什么都可以：学习、写作、技术、生活……在下方输入即可开始。" : "正在准备对话…"} />)}
              {msgs.map((m, i) => m.role === "user" ? (m.auto ? null : (
                <div key={i} className="ml-auto max-w-[85%] whitespace-pre-wrap rounded-lg rounded-br-sm bg-primary px-3 py-2 text-sm text-primary-foreground">{m.content}</div>
              )) : (
                <div key={i} className="rounded-lg rounded-bl-sm border border-border bg-card px-3 py-2">
                  <div className="mb-1 flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
                    {ui.aiAction === "chat" ? <SparklesIcon className="size-3.5 text-primary" /> : <GraduationCapIcon className="size-3.5 text-primary" />}
                    {ui.aiAction === "chat" ? "AI" : "老师"}
                  </div>
                  {m.content ? (<MarkdownPreview content={m.content} notes={data.notes} baseId={note?.baseId} onNavigate={(id) => selectNote(id)} />) : (<span className="ai-thinking inline-flex gap-1 text-primary"><span>●</span><span>●</span><span>●</span></span>)}
                </div>
              ))}
              {chatErr && (<div className="rounded-lg border border-destructive/30 bg-accent px-4 py-3 text-sm text-destructive">{chatErr}</div>)}
            </div>
          )}
        </div>
        <div className="border-t border-border px-4 py-3">
          {chatMode ? (
            <div className="flex flex-col gap-2">
              <div className="flex items-end gap-2">
                <Button size="icon-sm" variant="outline" onClick={restartChat} disabled={chatBusy} aria-label={ui.aiAction === "chat" ? "清空对话" : "重新开始"} title={ui.aiAction === "chat" ? "清空对话" : "重新开始"}><RotateCcwIcon /></Button>
                <textarea value={draft} onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); sendChat(draft); } }}
                  rows={2} disabled={chatBusy || (!hasContent && needNote)}
                  placeholder={ui.aiAction === "quiz" ? "写下你的答案，Enter 发送…" : ui.aiAction === "explain" ? "哪里没学会？向老师追问…" : "随便问点什么，Enter 发送…"}
                  aria-label={ui.aiAction === "quiz" ? "你的回答" : ui.aiAction === "explain" ? "向老师提问" : "自由对话输入"}
                  className="max-h-32 min-h-10 flex-1 resize-none rounded-md border border-border bg-background px-3 py-2 text-sm outline-none placeholder:text-muted-foreground focus:border-primary/50 disabled:opacity-60 scrollbar-thin" />
                {chatBusy ? (<Button size="icon-sm" variant="outline" onClick={stopChat} aria-label="停止生成" title="停止生成"><CircleStopIcon /></Button>) : (<Button size="icon-sm" onClick={() => sendChat(draft)} disabled={!draft.trim() || (!hasContent && needNote)} aria-label="发送" title="发送（Enter）"><SendIcon /></Button>)}
              </div>
              <p className="text-center text-[11px] text-muted-foreground">{ui.aiAction === "quiz" ? "共 5 题 · 答完老师会判定、解析并评分" : ui.aiAction === "explain" ? "老师会结合你的笔记讲解，随时追问不懂的地方" : "可以聊任何话题；选中笔记时 AI 也会参考它"}</p>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {status === "streaming" ? (<Button variant="outline" className="w-full" onClick={stop}><CircleStopIcon /> 停止生成</Button>) : (
                <>
                  <Button className="w-full" disabled={!hasContent} onClick={() => start(ui.aiAction)}>
                    {status === "done" || status === "error" ? <RotateCcwIcon /> : <SparklesIcon />}
                    {status === "done" || status === "error" ? "重新生成" : `生成${AI_ACTION_LABEL[ui.aiAction]}`}
                  </Button>
                  {status === "done" && output && (
                    <div className={cn("grid gap-2", ui.aiAction === "correct" ? "grid-cols-2" : "grid-cols-3")}>
                      <Button variant="outline" size="sm" onClick={copy}><CopyIcon /> 复制</Button>
                      <Button variant="outline" size="sm" onClick={append}><ArrowDownToLineIcon /> 插入</Button>
                      {ui.aiAction !== "correct" && (<Button variant="outline" size="sm" onClick={replace}><ReplaceIcon /> 替换</Button>)}
                    </div>
                  )}
                </>
              )}
              <div className="mt-1 flex items-end gap-2 border-t border-border pt-2">
                <MessageCircleIcon className="mb-2 size-4 shrink-0 text-muted-foreground" />
                <textarea value={freeDraft} onChange={(e) => setFreeDraft(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); sendFree(freeDraft); } }}
                  rows={1} disabled={chatBusy} placeholder="随时和 AI 聊点别的，Enter 发送…" aria-label="自由对话快捷输入"
                  className="max-h-24 min-h-9 flex-1 resize-none rounded-md border border-border bg-background px-3 py-1.5 text-sm outline-none placeholder:text-muted-foreground focus:border-primary/50 disabled:opacity-60 scrollbar-thin" />
                <Button size="icon-sm" variant="outline" onClick={() => sendFree(freeDraft)} disabled={!freeDraft.trim() || chatBusy} aria-label="发送自由对话" title="发送（Enter）"><SendIcon /></Button>
              </div>
            </div>
          )}
          {!chatMode && <p className="mt-2 text-center text-[11px] text-muted-foreground">AI 生成内容仅供参考，请自行核对。</p>}
        </div>
      </aside>
      <AiSettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} />
    </>
  );
}

function Empty({ text }: { text: string }) {
  return (
    <div className="flex h-full min-h-40 flex-col items-center justify-center gap-3 text-center text-sm text-muted-foreground">
      <SparklesIcon className="size-8 opacity-30" />
      <p className="max-w-xs">{text}</p>
    </div>
  );
}
