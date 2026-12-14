export type ModelListFailureCode =
  | "invalid-url"
  | "unauthorized"
  | "not-found"
  | "http"
  | "timeout"
  | "network"
  | "empty"
  | "bad-format";

export type ModelListResult =
  | { ok: true; ids: string[] }
  | { ok: false; code: ModelListFailureCode; message: string };

const TIMEOUT_MS = 12000;

type RawEntry = { id: string; created: number | null; order: number };

function extractEntries(json: unknown): RawEntry[] {
  const entries: RawEntry[] = [];
  const seen = new Set<string>();
  const push = (idRaw: unknown, createdRaw: unknown) => {
    if (typeof idRaw !== "string") return;
    const id = idRaw.trim();
    if (!id || seen.has(id)) return;
    seen.add(id);
    entries.push({
      id,
      created: typeof createdRaw === "number" && Number.isFinite(createdRaw) ? createdRaw : null,
      order: entries.length,
    });
  };

  if (json && typeof json === "object") {
    const obj = json as Record<string, unknown>;
    const list = Array.isArray(obj.data) ? obj.data : Array.isArray(obj.models) ? obj.models : null;
    if (list) {
      for (const item of list) {
        if (typeof item === "string") {
          push(item, null);
        } else if (item && typeof item === "object") {
          const rec = item as Record<string, unknown>;
          push(rec.id ?? rec.name ?? rec.model, rec.created ?? rec.created_at);
        }
      }
    }
  }
  return entries;
}

function sortNewestFirst(entries: RawEntry[]): string[] {
  const hasCreated = entries.some((e) => e.created !== null);
  const sorted = hasCreated
    ? [...entries].sort((a, b) => {
        const ac = a.created;
        const bc = b.created;
        if (ac === null && bc === null) return a.order - b.order;
        if (ac === null) return 1;
        if (bc === null) return -1;
        return bc - ac || a.order - b.order;
      })
    : entries;
  return sorted.map((e) => e.id);
}

/**
 * Reads the provider's OpenAI-compatible `GET {baseUrl}/models` endpoint.
 * Providers that expose it (DeepSeek, Moonshot, 智谱, 硅基流动, OpenAI, Ollama…)
 * let us list the models the given key can actually use, newest first when the
 * response carries a `created` timestamp.
 */
export async function fetchModelIds(
  baseUrl: string,
  apiKey: string,
  externalSignal?: AbortSignal,
): Promise<ModelListResult> {
  const base = baseUrl.trim().replace(/\/+$/, "");
  let parsed: URL;
  try {
    parsed = new URL(base);
  } catch {
    return { ok: false, code: "invalid-url", message: "接口地址格式不正确，请填写完整的 http(s) 地址" };
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return { ok: false, code: "invalid-url", message: "接口地址需要以 http:// 或 https:// 开头" };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  const onExternalAbort = () => controller.abort();
  externalSignal?.addEventListener("abort", onExternalAbort, { once: true });

  try {
    const headers: Record<string, string> = {};
    if (apiKey.trim()) headers.Authorization = `Bearer ${apiKey.trim()}`;
    const res = await fetch(`${base}/models`, {
      method: "GET",
      headers,
      signal: controller.signal,
    });
    if (!res.ok) {
      if (res.status === 401 || res.status === 403) {
        return { ok: false, code: "unauthorized", message: `API Key 无效或没有权限（HTTP ${res.status}），请检查后重试` };
      }
      if (res.status === 404) {
        return { ok: false, code: "not-found", message: "该服务没有模型列表接口，请手动填写模型 ID" };
      }
      return { ok: false, code: "http", message: `获取模型列表失败（HTTP ${res.status}），可稍后重试或手动填写` };
    }
    let json: unknown;
    try {
      json = await res.json();
    } catch {
      return { ok: false, code: "bad-format", message: "接口返回格式无法识别，请手动填写模型 ID" };
    }
    const ids = sortNewestFirst(extractEntries(json));
    if (!ids.length) {
      return { ok: false, code: "empty", message: "接口返回的模型列表为空，请手动填写模型 ID" };
    }
    return { ok: true, ids };
  } catch {
    if (externalSignal?.aborted) return { ok: false, code: "network", message: "" };
    if (controller.signal.aborted) {
      return { ok: false, code: "timeout", message: "获取超时，请检查网络后重试" };
    }
    return { ok: false, code: "network", message: "无法访问该接口：可能网络不通，或该服务不允许浏览器直接请求，请手动填写模型 ID" };
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener("abort", onExternalAbort);
  }
}