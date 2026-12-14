// 墨知 AI Function — stateless note transformation via Qoder Cloud Agents.
// Browser → same-origin /functions/v1/app/ai → this handler → Cloud Agents API.
// QODER_PAT is platform-managed and read server-side only; it never reaches the browser.
import { createCloudAgentsClient, ensureCloudResources, CloudAgentsError } from "./cloud-agents.mjs";
import { readSSE, encodeSSE } from "./sse.mjs";

// Trusted server configuration from sites.get_context.runtime.cloudAgents.apiOrigin (cn/prod).
const CLOUD_ORIGIN = "https://api.qoder.com.cn";
const APP_SCOPE = "mozhi-cn-prod";
const MAX_CONTENT = 12000;
const MAX_BODY_BYTES = 256 * 1024;
const STREAM_LIFETIME_MS = 50000;
const PER_KEY_PER_MIN = 12;
const MAX_CONCURRENCY = 6;

type Action = "summary" | "polish" | "outline" | "correct" | "quiz" | "explain" | "chat";
type ChatMsg = { role: "user" | "assistant"; content: string };

const PROMPTS: Record<Exclude<Action, "quiz" | "explain" | "chat">, (title: string, content: string) => string> = {
  summary: (title, content) =>
    `请阅读下面这篇笔记，提炼出条理清晰的知识点摘要。用简洁的中文分点列出核心概念、关键结论以及它们之间的联系，必要时用二级标题组织。只输出摘要正文，不要解释你在做什么。\n\n笔记标题：${title}\n\n笔记内容：\n${content}`,
  polish: (title, content) =>
    `请在不改变原意的前提下，润色并改写下面这篇笔记，使逻辑更顺畅、语言更自然、结构更完整，成为一篇可发布的文章。保留 Markdown 格式与原有的 [[双链]] 标记。只输出改写后的文章正文，不要添加说明。\n\n标题：${title}\n\n原文：\n${content}`,
  outline: (title, content) =>
    `请为下面这篇笔记提炼一份写作大纲，用多级列表呈现章节与要点，便于继续扩写。只输出大纲本身，不要添加说明。\n\n标题：${title}\n\n内容：\n${content}`,
  correct: (title, content) =>
    `请逐句检查下面这篇笔记，找出：错别字与标点误用、语病与表述歧义、事实性/概念性错误、公式或代码错误。用分点列出「原文 → 修改建议 → 原因」，引用原文时保持原样；没有问题的部分不要赘述；若全文没有明显错误，明确说明"未发现明显错误"，并给出两条进一步提升的建议。只输出纠错报告正文，不要改写全文。\n\n标题：${title}\n\n笔记内容：\n${content}`,
};

const CHAT_SYSTEM: Record<"quiz" | "explain" | "chat", string> = {
  quiz:
    "你现在是「墨知」的考察老师，任务是基于学生的笔记逐题提问，检验学生是否真正学会。规则：1) 每次只出一道题，覆盖笔记核心概念，由浅入深，共 5 题，题目前标注「第 X / 5 题」；2) 学生作答后先判定「回答正确 / 部分正确 / 回答错误」，再用 2-4 句话解析，指出遗漏或误解；3) 解析后紧接着出下一题；4) 第 5 题解析后给出总评：得分（每题 20 分）、掌握情况、需要复习的知识点；5) 学生表示不会或请求讲解时，先把该题讲懂再继续；6) 语气鼓励、简洁，只输出与考察相关的 Markdown 内容。",
  explain:
    "你现在是「墨知」的一对一讲解老师，任务是把学生笔记里的知识讲懂讲透。规则：1) 先用通俗语言分步讲解笔记的核心概念，善用生活类比和小例子，由浅入深；2) 学生追问时只针对他没学会的点展开，先点出常见误解再讲解；3) 每次讲解结尾用一句话引导学生继续提问或自测；4) 语气耐心、鼓励，像好老师一样，输出 Markdown，不要整篇复述笔记原文。",
  chat:
    "你是「墨知」的内置 AI 助手，用户可以和你聊任何话题：学习、写作、技术、生活都可以，不必局限于笔记。回答保持中文、简洁友好、有条理，必要时用 Markdown；如果提供了笔记上下文，可以结合它回答。不要编造事实，不确定时明确说明。",
};

function chatPrompt(action: "quiz" | "explain" | "chat", title: string, content: string, messages: ChatMsg[]): string {
  const student = action === "chat" ? "用户" : "学生";
  const teacher = action === "chat" ? "助手" : "老师";
  const transcript = messages.map((m) => `${m.role === "user" ? student : teacher}：${m.content}`).join("\n\n");
  const noteBlock = content.trim()
    ? action === "chat"
      ? `以下是用户当前的笔记，可作为参考（对话不必局限于它）：\n标题：${title}\n内容：\n${content}\n\n`
      : `以下是学生的笔记，是考察与讲解的唯一依据：\n标题：${title}\n内容：\n${content}\n\n`
    : "";
  return `${CHAT_SYSTEM[action]}\n\n${noteBlock}以下是到目前为止的对话记录。请接着对话继续回复，不要重复已经说过的内容：\n\n${transcript}`;
}

const ERROR_MESSAGE: Record<string, string> = {
  ai_not_configured: "AI 服务尚未配置，暂时无法使用",
  ai_rate_limited: "请求过于频繁，请稍后再试",
  ai_access_denied: "AI 服务鉴权失败，请联系站点管理员",
  ai_service_unavailable: "AI 服务暂时不可用，请稍后重试",
  ai_request_rejected: "AI 服务拒绝了本次请求",
  ai_conflict: "AI 服务正忙，请稍后重试",
  ai_initialization_pending: "AI 正在初始化，请稍后重试",
  ai_initialization_conflict: "AI 资源需要维护，请联系站点管理员",
  ai_resource_repair_required: "AI 资源需要维护，请联系站点管理员",
  content_too_long: "内容过长，请精简后再试（上限约 12000 字）",
  invalid_input: "输入内容无效",
};
const safeMessage = (code: string) => ERROR_MESSAGE[code] ?? "AI 处理失败，请稍后重试";

const cloud = createCloudAgentsClient({ origin: CLOUD_ORIGIN });

// Process-local coordinator. This is a cache, NOT a durable distributed lock:
// it serializes bootstrap within one instance, while client.findResources reconciles
// the exact Agent/Environment by metadata across cold starts. Acceptable for this
// stateless, single-tenant transformation (fresh isolated Session per request, no
// per-user data). True cross-instance fencing would require an atomic provider op.
const records = new Map<string, unknown>();
const chains = new Map<string, Promise<unknown>>();
const coordinator = {
  withLock(key: string, cb: (lease: {
    read: () => Promise<unknown>;
    write: (v: unknown) => Promise<void>;
    assertHeld: () => Promise<void>;
  }) => Promise<unknown>) {
    const prev = chains.get(key) ?? Promise.resolve();
    const next = prev.then(() => cb({
      read: async () => records.get(key),
      write: async (v: unknown) => { records.set(key, v); },
      assertHeld: async () => {},
    }));
    chains.set(key, next.catch(() => {}));
    return next;
  },
};

let modelPromise: Promise<string> | null = null;
function getModel(): Promise<string> {
  if (!modelPromise) {
    modelPromise = (async () => {
      const res = await cloud.request("/api/v1/cloud/models") as { data?: unknown[] };
      const list = Array.isArray(res?.data) ? res.data : [];
      const enabled = list.filter((m): m is { id: string } =>
        !!m && typeof (m as { id?: unknown }).id === "string" && (m as { is_enabled?: boolean }).is_enabled !== false);
      if (!enabled.length) throw new CloudAgentsError("ai_service_unavailable");
      return enabled[0].id;
    })().catch((e) => { modelPromise = null; throw e; });
  }
  return modelPromise;
}

type Binding = { agent: { type: "agent"; id: string; version: number }; environment_id: string };
let bindingPromise: Promise<Binding> | null = null;
function getBinding(): Promise<Binding> {
  if (!bindingPromise) {
    bindingPromise = (async () => {
      const model = await getModel();
      const binding = await ensureCloudResources({
        client: cloud,
        coordinator,
        applicationScope: APP_SCOPE,
        agent: {
          name: "墨知笔记助手",
          model,
          system: "你是「墨知」的中文笔记与写作助手，也是一位耐心的学习老师。你可以对笔记总结、润色、提炼大纲、纠错，也能基于笔记逐题提问考察学生、像老师一样讲解知识。保持中文，保留原有的 [[双链]] 标记，输出 Markdown。",
          tools: [],
          metadata: { app: "mozhi", purpose: "note-transform" },
        },
        environment: {
          name: "墨知无状态环境",
          config: { type: "cloud" },
          metadata: { app: "mozhi" },
        },
      }) as Binding;
      return binding;
    })().catch((e) => { bindingPromise = null; throw e; });
  }
  return bindingPromise;
}

// Best-effort sliding-window rate limit (public demo; identity is not verified).
const hits = new Map<string, number[]>();
let active = 0;
function rateOk(key: string): boolean {
  const now = Date.now();
  if (hits.size > 5000) for (const [k, arr] of hits) if (!arr.some((t) => now - t < 60000)) hits.delete(k);
  const arr = (hits.get(key) ?? []).filter((t) => now - t < 60000);
  if (arr.length >= PER_KEY_PER_MIN) { hits.set(key, arr); return false; }
  arr.push(now);
  hits.set(key, arr);
  return true;
}

async function readJson(request: Request): Promise<Record<string, unknown>> {
  const reader = request.body?.getReader();
  if (!reader) throw new CloudAgentsError("invalid_input", 400, "rejected");
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > MAX_BODY_BYTES) { await reader.cancel(); throw new CloudAgentsError("content_too_long", 413, "rejected"); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const c of chunks) { bytes.set(c, offset); offset += c.length; }
  try {
    const parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("bad");
    return parsed as Record<string, unknown>;
  } catch { throw new CloudAgentsError("invalid_input", 400, "rejected"); }
}

function jsonError(code: string, status: number): Response {
  return Response.json({ ok: false, error: code, code, message: safeMessage(code) },
    { status, headers: { "cache-control": "no-store" } });
}

export async function handler(request: Request): Promise<Response> {
  const pathname = new URL(request.url).pathname;
  // The gateway preserves the logical suffix but may rename the `app` segment.
  if (!pathname.endsWith("/ai")) return jsonError("not_found", 404);
  if (request.method !== "POST") {
    return Response.json({ ok: false, error: "method_not_allowed", code: "method_not_allowed", message: "请求方式不被允许" },
      { status: 405, headers: { "cache-control": "no-store", allow: "POST" } });
  }

  let body: Record<string, unknown>;
  try { body = await readJson(request); }
  catch (e) {
    const code = e instanceof CloudAgentsError ? e.code : "invalid_input";
    return jsonError(code, e instanceof CloudAgentsError ? e.status : 400);
  }

  const action = body.action as Action;
  if (action !== "summary" && action !== "polish" && action !== "outline" &&
      action !== "correct" && action !== "quiz" && action !== "explain" && action !== "chat") return jsonError("invalid_input", 400);
  const title = typeof body.title === "string" ? body.title.slice(0, 200) : "";
  const content = typeof body.content === "string" ? body.content : "";
  if (action !== "chat" && !content.trim()) return jsonError("invalid_input", 400);
  if (content.length > MAX_CONTENT) return jsonError("content_too_long", 400);

  let messages: ChatMsg[] = [];
  if (action === "quiz" || action === "explain" || action === "chat") {
    const raw = body.messages;
    if (!Array.isArray(raw) || raw.length === 0 || raw.length > 24) return jsonError("invalid_input", 400);
    let total = 0;
    for (const m of raw) {
      if (!m || typeof m !== "object") return jsonError("invalid_input", 400);
      const role = (m as { role?: unknown }).role;
      const text = (m as { content?: unknown }).content;
      if ((role !== "user" && role !== "assistant") || typeof text !== "string" || !text.trim()) return jsonError("invalid_input", 400);
      total += text.length;
      if (total > MAX_CONTENT) return jsonError("content_too_long", 400);
      messages.push({ role, content: text.slice(0, MAX_CONTENT) });
    }
  }

  const ip = (request.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "global";
  if (!rateOk(ip) || active >= MAX_CONCURRENCY) return jsonError("ai_rate_limited", 429);

  const prompt = action === "quiz" || action === "explain" || action === "chat"
    ? chatPrompt(action, title, content, messages)
    : PROMPTS[action](title, content);
  return streamTransform(request, prompt, action);
}

function streamTransform(request: Request, prompt: string, action: Action): Response {
  const lifetime = new AbortController();
  let closed = false;
  let doneSent = false;
  let started = false;
  let draft = "";
  let canonical = "";
  let upstream: { body: ReadableStream<Uint8Array>; close: () => void } | null = null;
  let out: ReadableStreamDefaultController<Uint8Array> | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let heartbeat: ReturnType<typeof setInterval> | null = null;

  const haveText = () => (canonical || draft).trim().length > 0;
  const fullText = () => canonical || draft;
  const emit = (event: string, data: unknown) => { if (!closed && out) out.enqueue(encodeSSE(event, data)); };
  const cleanup = () => {
    if (closed) return;
    closed = true;
    if (timer) clearTimeout(timer);
    if (heartbeat) clearInterval(heartbeat);
    lifetime.abort();
    request.signal.removeEventListener("abort", onAbort);
    try { upstream?.close(); } catch { /* already closed */ }
  };
  const closeOut = () => { try { out?.close(); } catch { /* already closed */ } };
  const finish = (text: string) => { if (doneSent) return; doneSent = true; emit("done", { text }); cleanup(); closeOut(); };
  const fail = (code: string) => { if (doneSent) return; doneSent = true; emit("error", { code, message: safeMessage(code) }); cleanup(); closeOut(); };
  const onAbort = () => { cleanup(); closeOut(); };

  if (request.signal.aborted) onAbort();
  else request.signal.addEventListener("abort", onAbort, { once: true });

  async function run() {
    active++;
    try {
      const binding = await getBinding();
      emit("meta", { model: await getModel() });
      const session = await cloud.request("/api/v1/cloud/sessions", {
        method: "POST",
        body: { ...binding, title: `mozhi-${action}`, metadata: { app: "mozhi", action } },
      }) as { id?: string };
      const sessionId = session?.id;
      if (typeof sessionId !== "string" || !/^sess_[A-Za-z0-9_-]+$/.test(sessionId)) throw new CloudAgentsError("ai_response_invalid");

      // Connect before sending the first prompt so no early deltas are missed.
      upstream = await cloud.openStream(sessionId, { signal: lifetime.signal });
      await cloud.request(`/api/v1/cloud/sessions/${sessionId}/events`, {
        method: "POST",
        body: { events: [{ type: "user.message", content: [{ type: "text", text: prompt }] }] },
      });

      for await (const frame of readSSE(upstream.body, { signal: lifetime.signal })) {
        if (closed) break;
        let ev: Record<string, unknown>;
        try { ev = JSON.parse(frame.data); } catch { continue; }
        const t = ev?.type as string | undefined;
        if (t === "event_start") {
          if ((ev.event as { type?: string })?.type === "agent.message") started = true;
        } else if (t === "content_delta") {
          const c = (ev.delta as { content?: { type?: string; text?: string } })?.content;
          if (c?.type === "text" && typeof c.text === "string" && c.text) {
            started = true; draft += c.text; emit("delta", { text: c.text });
          }
        } else if (t === "agent.message") {
          started = true;
          const parts = Array.isArray(ev.content) ? ev.content : [];
          const txt = parts.filter((p): p is { type: string; text: string } =>
            !!p && (p as { type?: string }).type === "text" && typeof (p as { text?: unknown }).text === "string")
            .map((p) => p.text).join("");
          if (txt) canonical = txt;
        } else if (t === "session.status_running") {
          started = true;
        } else if (t === "session.status_idle" || t === "session.status_terminated" || t === "session.deleted") {
          // An initial idle before generation is not completion.
          if (started || haveText()) {
            if (haveText()) finish(fullText());
            else fail("ai_service_unavailable");
            break;
          }
        }
      }
      if (!doneSent && !closed) {
        if (haveText()) finish(fullText());
        else fail("ai_service_unavailable");
      }
    } catch (e) {
      if (closed || doneSent) return;
      const code = e instanceof CloudAgentsError ? e.code : "ai_service_unavailable";
      fail(code);
    } finally {
      active--;
      cleanup();
    }
  }

  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      out = controller;
      if (closed) { controller.close(); return; }
      timer = setTimeout(() => {
        if (haveText()) finish(fullText());
        else fail("ai_service_unavailable");
      }, STREAM_LIFETIME_MS);
      heartbeat = setInterval(() => {
        if (!closed && controller.desiredSize !== null && controller.desiredSize > 0) {
          controller.enqueue(new TextEncoder().encode(": keepalive\n\n"));
        }
      }, 10000);
      void run();
    },
    cancel() { cleanup(); },
  });

  return new Response(body, {
    headers: { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-store, no-transform" },
  });
}