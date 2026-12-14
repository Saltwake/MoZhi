import { notebook } from "../runtime";
import type { AiAction } from "@mozhi/core";
import { readSSE } from "./sse";
import { loadSettings, activeModel, modelReady, isLocalUrl, type AiModelConfig } from "./aiSettings";
import { AI_SYSTEM, AI_PROMPTS, chatPrompt, isChatAction, type ChatMsg } from "./aiPrompts";

export type AiEvent =
  | { type: "delta"; text: string }
  | { type: "done"; text: string }
  | { type: "meta"; model: string }
  | { type: "error"; code: string; message: string };

const ERROR_TEXT: Record<string, string> = {
  ai_not_configured: "AI 服务尚未配置，暂时无法使用",
  ai_rate_limited: "请求过于频繁，请稍后再试",
  ai_access_denied: "AI 服务鉴权失败，请联系站点管理员",
  ai_service_unavailable: "AI 服务暂时不可用，请稍后重试",
  ai_request_rejected: "AI 服务拒绝了本次请求",
  ai_conflict: "AI 服务正忙，请稍后重试",
  content_too_long: "内容过长，请精简后再试（上限约 12000 字）",
  invalid_input: "输入内容无效",
  method_not_allowed: "请求方式不被允许",
  network: "网络异常，请检查连接后重试",
  ai_custom_incomplete: "当前模型未配置完整，请在「大模型管理」中补全接口地址、API Key 与模型",
  ai_custom_unauthorized: "自定义 AI 鉴权失败，请检查 API Key 是否正确",
  ai_local_unreachable: "无法连接本地 AI 服务：请确认已启动，并允许本站跨域访问（Ollama 可设置 OLLAMA_ORIGINS 后重启）",
};

export function errorText(code: string): string {
  return ERROR_TEXT[code] ?? "AI 处理失败，请稍后重试";
}

export const AI_ACTION_LABEL: Record<AiAction, string> = {
  summary: "总结知识点",
  polish: "优化润色",
  outline: "提炼大纲",
  correct: "纠错",
  quiz: "提问考察",
  explain: "讲解",
  chat: "自由对话",
};

export const AI_ACTION_HINT: Record<AiAction, string> = {
  summary: "把这篇笔记提炼成条理清晰的知识点摘要",
  polish: "理顺逻辑、润色语言，改写成更完整的文章",
  outline: "提取结构，生成一份可继续写作的提纲",
  correct: "检查错别字、语病与知识性错误，给出修改建议",
  quiz: "老师逐题提问（共 5 题），答完判定、解析并评分",
  explain: "像老师一样讲透笔记，哪里没学会随时追问",
  chat: "不限笔记内容，随时和 AI 聊任何话题",
};

export async function streamAi(
  params: { action: AiAction; title: string; content: string; messages?: ChatMsg[] },
  onEvent: (e: AiEvent) => void,
  signal: AbortSignal,
): Promise<void> {
  // Images (pasted photos, diagrams) carry no text worth summarizing and can be
  // huge base64 payloads — drop them before sending to the model.
  const cleanContent = params.content
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/<img\b[^>]*>/gi, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  const custom = activeModel(loadSettings());
  if (custom) {
    if (!modelReady(custom)) {
      onEvent({ type: "error", code: "ai_custom_incomplete", message: errorText("ai_custom_incomplete") });
      return;
    }
    return streamCustom(custom, params, cleanContent, onEvent, signal);
  }
  let res: Response;
  try {
    res = await fetch(notebook?.aiEndpoint ?? "/functions/v1/app/ai", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({
        action: params.action,
        title: params.title,
        content: cleanContent,
        messages: params.messages,
        requestId:
          typeof crypto !== "undefined" && "randomUUID" in crypto
            ? crypto.randomUUID()
            : String(Date.now()),
      }),
      signal,
    });
  } catch {
    if (signal.aborted) return;
    onEvent({ type: "error", code: "network", message: errorText("network") });
    return;
  }

  const ct = res.headers.get("content-type") ?? "";
  if (!res.ok || !ct.includes("text/event-stream")) {
    let code = "ai_service_unavailable";
    try {
      const j = (await res.json()) as { error?: string; code?: string };
      code = j.error ?? j.code ?? code;
    } catch {
      /* keep default */
    }
    if (!signal.aborted) onEvent({ type: "error", code, message: errorText(code) });
    return;
  }

  try {
    for await (const frame of readSSE(res.body!, { signal })) {
      if (signal.aborted) return;
      let payload: { text?: string; code?: string; message?: string; model?: string };
      try {
        payload = JSON.parse(frame.data);
      } catch {
        continue;
      }
      if (frame.event === "delta" && typeof payload.text === "string") {
        onEvent({ type: "delta", text: payload.text });
      } else if (frame.event === "meta" && typeof payload.model === "string") {
        onEvent({ type: "meta", model: payload.model });
      } else if (frame.event === "done") {
        onEvent({ type: "done", text: payload.text ?? "" });
        return;
      } else if (frame.event === "error") {
        const code = payload.code ?? "ai_service_unavailable";
        onEvent({ type: "error", code, message: payload.message ?? errorText(code) });
        return;
      }
    }
    if (!signal.aborted) {
      onEvent({ type: "error", code: "ai_service_unavailable", message: errorText("ai_service_unavailable") });
    }
  } catch {
    if (!signal.aborted) {
      onEvent({ type: "error", code: "network", message: errorText("network") });
    }
  }
}

async function streamCustom(
  p: AiModelConfig,
  params: { action: AiAction; title: string; messages?: ChatMsg[] },
  content: string,
  onEvent: (e: AiEvent) => void,
  signal: AbortSignal,
): Promise<void> {
  const base = p.baseUrl.trim().replace(/\/+$/, "");
  const url = /\/chat\/completions$/.test(base) ? base : `${base}/chat/completions`;
  onEvent({ type: "meta", model: p.model.trim() });
  const userPrompt = isChatAction(params.action)
    ? chatPrompt(params.action, params.title, content, params.messages ?? [])
    : AI_PROMPTS[params.action](params.title, content);
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (p.apiKey.trim()) headers.Authorization = `Bearer ${p.apiKey.trim()}`;
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model: p.model.trim(),
        stream: true,
        messages: [
          { role: "system", content: AI_SYSTEM },
          { role: "user", content: userPrompt },
        ],
      }),
      signal,
    });
  } catch {
    if (!signal.aborted) {
      const local = isLocalUrl(p.baseUrl);
      const code = local ? "ai_local_unreachable" : "network";
      onEvent({ type: "error", code, message: errorText(code) });
    }
    return;
  }
  if (!res.ok) {
    const code = res.status === 401 || res.status === 403 ? "ai_custom_unauthorized" : "ai_service_unavailable";
    if (!signal.aborted) onEvent({ type: "error", code, message: errorText(code) });
    return;
  }

  const ct = res.headers.get("content-type") ?? "";
  if (!ct.includes("text/event-stream")) {
    try {
      const j = (await res.json()) as { choices?: { message?: { content?: string } }[] };
      const text = j.choices?.[0]?.message?.content ?? "";
      if (!signal.aborted) onEvent({ type: "done", text });
    } catch {
      if (!signal.aborted) onEvent({ type: "error", code: "ai_service_unavailable", message: errorText("ai_service_unavailable") });
    }
    return;
  }

  let acc = "";
  try {
    for await (const frame of readSSE(res.body!, { signal })) {
      if (signal.aborted) return;
      if (frame.data === "[DONE]") {
        onEvent({ type: "done", text: acc });
        return;
      }
      let j: { choices?: { delta?: { content?: string } }[] };
      try {
        j = JSON.parse(frame.data);
      } catch {
        continue;
      }
      const delta = j.choices?.[0]?.delta?.content;
      if (typeof delta === "string" && delta) {
        acc += delta;
        onEvent({ type: "delta", text: delta });
      }
    }
    if (!signal.aborted) onEvent({ type: "done", text: acc });
  } catch {
    if (!signal.aborted) onEvent({ type: "error", code: "network", message: errorText("network") });
  }
}