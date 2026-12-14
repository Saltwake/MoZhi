import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { CloudIcon, KeyRoundIcon, PencilIcon, PlusIcon, RefreshCwIcon, SparklesIcon, Trash2Icon, XIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  activeModel,
  BUILTIN_ID,
  hostOf,
  isLocalUrl,
  loadSettings,
  MODEL_PRESETS,
  newId,
  saveSettings,
  type AiModelConfig,
  type AiSettings,
} from "../lib/aiSettings";
import { fetchModelIds } from "../lib/aiModels";

type FormState = { id: string | null; name: string; baseUrl: string; apiKey: string; model: string };

type ModelListState = { status: "idle" | "loading" | "ready" | "error"; ids: string[]; message: string; code?: string };

const IDLE_MODEL_LIST: ModelListState = { status: "idle", ids: [], message: "" };

function normalizeUrl(url: string): string {
  return url.trim().replace(/\/+$/, "");
}

export function AiSettingsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const [s, setS] = useState<AiSettings>(loadSettings);
  const [form, setForm] = useState<FormState | null>(null);
  const [removed, setRemoved] = useState<AiModelConfig | null>(null);
  const [modelList, setModelList] = useState<ModelListState>(IDLE_MODEL_LIST);
  const listSeq = useRef(0);
  const lastFetched = useRef("");
  const siteOrigin = typeof window !== "undefined" ? window.location.origin : "";

  useEffect(() => {
    if (open) {
      setS(loadSettings());
      setForm(null);
      setRemoved(null);
      setModelList(IDLE_MODEL_LIST);
      lastFetched.current = "";
    }
  }, [open]);

  async function loadModels(baseUrl: string, apiKey: string, seq: number) {
    setModelList({ status: "loading", ids: [], message: "" });
    const result = await fetchModelIds(baseUrl, apiKey);
    if (seq !== listSeq.current) return;
    setModelList(
      result.ok
        ? { status: "ready", ids: result.ids, message: `已获取 ${result.ids.length} 个可用模型，点击即可选用` }
        : { status: "error", ids: [], message: result.message, code: result.code },
    );
  }

  useEffect(() => {
    if (!form) {
      setModelList(IDLE_MODEL_LIST);
      return;
    }
    const baseUrl = form.baseUrl.trim();
    const apiKey = form.apiKey.trim();
    if (!baseUrl) {
      setModelList(IDLE_MODEL_LIST);
      return;
    }
    if (!apiKey && !isLocalUrl(baseUrl)) {
      lastFetched.current = "";
      setModelList({ status: "idle", ids: [], message: "填写 API Key 后会自动获取该服务可用的模型" });
      return;
    }
    const sig = `${baseUrl}\n${apiKey}`;
    if (sig === lastFetched.current) return;
    const seq = ++listSeq.current;
    const timer = setTimeout(() => {
      lastFetched.current = sig;
      void loadModels(baseUrl, apiKey, seq);
    }, 700);
    return () => clearTimeout(timer);
  }, [form?.baseUrl, form?.apiKey, form !== null]);

  function refreshModels() {
    if (!form) return;
    const baseUrl = form.baseUrl.trim();
    const apiKey = form.apiKey.trim();
    if (!baseUrl || (!apiKey && !isLocalUrl(baseUrl))) return;
    lastFetched.current = `${baseUrl}\n${apiKey}`;
    const seq = ++listSeq.current;
    void loadModels(baseUrl, apiKey, seq);
  }

  function pickModel(id: string) {
    if (!form) return;
    const preset = MODEL_PRESETS.find((p) => p.baseUrl === normalizeUrl(form.baseUrl));
    setForm({ ...form, model: id, name: form.name.trim() ? form.name : (preset?.name ?? "") });
  }

  function closeForm() {
    setForm(null);
    setRemoved(null);
  }

  function openForm(next: FormState) {
    lastFetched.current = "";
    setModelList(IDLE_MODEL_LIST);
    setForm(next);
    setRemoved(null);
  }

  function mutate(next: AiSettings) {
    saveSettings(next);
    setS(next);
  }

  function useModel(id: string) {
    if (id === s.activeId) return;
    setRemoved(null);
    mutate({ ...s, activeId: id });
    const m = s.models.find((x) => x.id === id);
    toast.success(m ? `已切换到「${m.name.trim() || m.model}」` : "已切换到内置云端 AI");
  }

  function removeModel(id: string) {
    const target = s.models.find((m) => m.id === id);
    if (!target) return;
    mutate({
      models: s.models.filter((m) => m.id !== id),
      activeId: s.activeId === id ? BUILTIN_ID : s.activeId,
    });
    setRemoved(target);
  }

  function undoRemove() {
    if (!removed) return;
    mutate({ models: [...s.models, removed], activeId: removed.id });
    setRemoved(null);
  }

  function applyPreset(pr: { name: string; baseUrl: string }) {
    setForm((f) => {
      if (!f) return f;
      const sameProvider = normalizeUrl(f.baseUrl) === pr.baseUrl;
      const previousPreset = MODEL_PRESETS.find((p) => p.name === f.name.trim());
      return {
        ...f,
        baseUrl: pr.baseUrl,
        model: sameProvider ? f.model : "",
        name: f.name.trim() && !previousPreset ? f.name : pr.name,
      };
    });
  }

  function saveForm() {
    if (!form) return;
    const baseUrl = form.baseUrl.trim();
    const model = form.model.trim();
    if (!baseUrl || !model) { toast.error("请填写接口地址与模型 ID"); return; }
    if (!form.apiKey.trim() && !isLocalUrl(baseUrl)) { toast.error("请填写 API Key（本地 Ollama 可留空）"); return; }
    const entry: AiModelConfig = { id: form.id ?? newId(), name: form.name.trim(), baseUrl, apiKey: form.apiKey.trim(), model };
    const editing = !!form.id;
    mutate({
      models: editing ? s.models.map((m) => (m.id === form.id ? entry : m)) : [...s.models, entry],
      activeId: editing ? s.activeId : entry.id,
    });
    closeForm();
    toast.success(editing ? "模型已保存" : `已添加并切换到「${entry.name || entry.model}」`);
  }

  const active = activeModel(s);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="flex max-h-[88vh] flex-col sm:max-w-lg"
        onInteractOutside={(e) => {
          const t = e.target as HTMLElement | null;
          if (t?.closest?.("[data-sonner-toast]")) e.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 font-serif-cn">
            <span className="seal-mark flex size-7 items-center justify-center rounded-md"><SparklesIcon className="size-4" /></span>
            大模型管理
          </DialogTitle>
          <DialogDescription>在这里切换、添加或编辑模型。配置保存在当前浏览器，调用时会将请求发送至所选服务。</DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto scrollbar-thin pr-1">
          {form ? (
            <div className="space-y-3 rounded-lg border border-border bg-card/60 p-3">
              <div className="text-sm font-medium">{form.id ? "编辑模型" : "添加模型"}</div>
              <div>
                <div className="mb-1.5 text-xs text-muted-foreground">快速填入常用服务（仍需自己的 API Key）</div>
                <div className="flex flex-wrap gap-1.5">
                  {MODEL_PRESETS.map((pr) => (
                    <button
                      key={pr.name}
                      onClick={() => applyPreset(pr)}
                      className={cn(
                        "rounded-full border px-2.5 py-1 text-[11px] transition-colors",
                        normalizeUrl(form.baseUrl) === pr.baseUrl
                          ? "border-primary bg-accent text-primary"
                          : "border-border bg-background text-muted-foreground hover:border-primary/50 hover:text-foreground",
                      )}
                    >
                      {pr.name}
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid gap-3">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="m-name">名称（可选，默认用模型 ID）</Label>
                  <Input id="m-name" placeholder="如：我的 DeepSeek" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="m-base">接口地址 Base URL</Label>
                  <Input id="m-base" placeholder="https://api.deepseek.com/v1" value={form.baseUrl} onChange={(e) => setForm({ ...form, baseUrl: e.target.value })} />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="m-key">API Key</Label>
                  <Input id="m-key" type="password" placeholder="sk-…（本地 Ollama 可留空）" value={form.apiKey} onChange={(e) => setForm({ ...form, apiKey: e.target.value })} />
                </div>
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <Label htmlFor="m-model">模型 Model</Label>
                    <button
                      type="button"
                      onClick={refreshModels}
                      disabled={!form.baseUrl.trim() || (!form.apiKey.trim() && !isLocalUrl(form.baseUrl.trim())) || modelList.status === "loading"}
                      className="inline-flex items-center gap-1 text-[11px] text-primary transition-colors hover:text-primary/80 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <RefreshCwIcon className={cn("size-3", modelList.status === "loading" && "animate-spin")} />
                      {modelList.status === "loading" ? "正在获取模型…" : "获取最新模型"}
                    </button>
                  </div>
                  <Input id="m-model" placeholder="选择或填写模型 ID" value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })} />
                  {modelList.status === "ready" && (
                    <div className="max-h-36 overflow-y-auto rounded-md border border-border/60 bg-background/60 p-1.5 scrollbar-thin">
                      <div className="flex flex-wrap gap-1">
                        {modelList.ids.map((id) => (
                          <button
                            key={id}
                            type="button"
                            onClick={() => pickModel(id)}
                            className={cn(
                              "rounded-full border px-2 py-0.5 font-mono text-[10px] transition-colors",
                              form.model.trim() === id
                                ? "border-primary bg-accent text-primary"
                                : "border-border bg-background text-muted-foreground hover:border-primary/50 hover:text-foreground",
                            )}
                          >
                            {id}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  {modelList.status === "loading" && (
                    <p className="text-[11px] text-muted-foreground">正在向接口请求模型列表…</p>
                  )}
                  {modelList.status === "error" && (
                    <p className="text-[11px] text-destructive">{modelList.message}</p>
                  )}
                  {modelList.status === "error" && isLocalUrl(form.baseUrl) &&
                    (modelList.code === "network" || modelList.code === "timeout" || modelList.code === "http") && (
                    <div className="space-y-1 rounded-md border border-border bg-muted/50 px-2.5 py-2 text-[11px] leading-relaxed text-muted-foreground">
                      <p className="font-medium text-foreground">本地 Ollama 需要先启动并允许本站访问：</p>
                      <p>1. 确认终端里已运行 ollama serve，地址为 http://127.0.0.1:11434</p>
                      <p>
                        2. 允许本站跨域后重启 Ollama：
                        <code className="break-all rounded bg-background px-1">set OLLAMA_ORIGINS={siteOrigin} &amp;&amp; ollama serve</code>
                        <span className="block text-[10px] opacity-80">PowerShell 用 $env:OLLAMA_ORIGINS="{siteOrigin}"; ollama serve</span>
                      </p>
                      <p>3. 线上 HTTPS 页面访问本机服务可能被浏览器拦截，改用本地运行墨知最稳妥；也可直接手填模型名保存。</p>
                    </div>
                  )}
                  {modelList.status === "idle" && modelList.message && (
                    <p className="text-[11px] text-muted-foreground">{modelList.message}</p>
                  )}
                  {modelList.status === "ready" && (
                    <p className="text-[11px] text-muted-foreground">{modelList.message}</p>
                  )}
                </div>
              </div>
              <p className="text-xs text-muted-foreground">
                支持任何 OpenAI 兼容的 /chat/completions 流式接口（DeepSeek、Moonshot、智谱、通义、本地 Ollama 等）。选择常用服务或填入 API Key 后，会自动读取该账号可用的最新模型供你点选，也可手动填写。密钥只存于本机。
              </p>
              <div className="flex justify-end gap-2">
                <Button variant="outline" size="sm" onClick={closeForm}>取消</Button>
                <Button size="sm" onClick={saveForm}>保存模型</Button>
              </div>
            </div>
          ) : (
            <>
              <div className="space-y-1.5">
                {removed && (
                  <div className="flex items-center gap-2 rounded-lg border border-dashed border-primary/40 bg-accent/60 px-3 py-2">
                    <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">已删除「{removed.name.trim() || removed.model}」</span>
                    <Button size="xs" variant="outline" onClick={undoRemove}>撤销</Button>
                    <Button size="icon-sm" variant="ghost" onClick={() => setRemoved(null)} aria-label="关闭撤销提示"><XIcon /></Button>
                  </div>
                )}
                <div className={cn("flex items-center gap-2 rounded-lg border px-3 py-2", !active ? "border-primary bg-accent" : "border-border")}>
                  <CloudIcon className="size-4 shrink-0 text-primary" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">内置云端 AI</div>
                    <div className="truncate text-[11px] text-muted-foreground">由当前站点提供服务</div>
                  </div>
                  {!active ? (
                    <span className="shrink-0 rounded-full bg-primary px-2 py-0.5 text-[10px] text-primary-foreground">使用中</span>
                  ) : (
                    <Button size="xs" variant="outline" onClick={() => useModel(BUILTIN_ID)} aria-label="使用内置云端 AI">使用</Button>
                  )}
                </div>
                {s.models.map((m) => (
                  <div key={m.id} className={cn("flex items-center gap-2 rounded-lg border px-3 py-2", s.activeId === m.id ? "border-primary bg-accent" : "border-border")}>
                    <KeyRoundIcon className="size-4 shrink-0 text-primary" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium">{m.name.trim() || m.model}</div>
                      <div className="truncate text-[11px] text-muted-foreground">{m.model} · {hostOf(m.baseUrl)}</div>
                    </div>
                    {s.activeId === m.id ? (
                      <span className="shrink-0 rounded-full bg-primary px-2 py-0.5 text-[10px] text-primary-foreground">使用中</span>
                    ) : (
                      <Button size="xs" variant="outline" onClick={() => useModel(m.id)} aria-label={`使用模型 ${m.name || m.model}`}>使用</Button>
                    )}
                    <Button size="icon-sm" variant="ghost" onClick={() => openForm({ id: m.id, name: m.name, baseUrl: m.baseUrl, apiKey: m.apiKey, model: m.model })} aria-label={`编辑模型 ${m.name || m.model}`} title="编辑"><PencilIcon /></Button>
                    <Button size="icon-sm" variant="ghost" onClick={() => removeModel(m.id)} aria-label={`删除模型 ${m.name || m.model}`} title="删除"><Trash2Icon /></Button>
                  </div>
                ))}
                {s.models.length === 0 && (
                  <p className="px-1 text-xs text-muted-foreground">还没有自定义模型。添加后，点击「使用」即可切换。</p>
                )}
              </div>
              <Button variant="outline" className="w-full" onClick={() => openForm({ id: null, name: "", baseUrl: "", apiKey: "", model: "" })}>
                <PlusIcon /> 添加模型
              </Button>
            </>
          )}

          <div className="rounded-lg border border-border bg-accent px-3 py-2 text-xs leading-relaxed text-muted-foreground">
            <p className="mb-1 font-medium text-foreground">三个动作的原理</p>
            <p>
              总结知识点 / 优化润色 / 提炼大纲 共用当前选中的模型，区别在于发给模型的「任务指令」（prompt）：
              总结要求分点提炼概念与联系；润色要求不改原意地改写语言与结构；大纲要求输出多级列表提纲。
              笔记正文会先剔除图片再随指令一起发送，模型以流式（SSE）逐字返回，实时显示在面板中。
            </p>
          </div>
        </div>

        <DialogFooter>
          <Button onClick={() => onOpenChange(false)}>完成</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}