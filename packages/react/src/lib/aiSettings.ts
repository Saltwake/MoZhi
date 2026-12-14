import { preferences } from "../runtime";
export type AiModelConfig = {
  id: string;
  name: string;
  baseUrl: string;
  apiKey: string;
  model: string;
};

export type AiSettings = {
  models: AiModelConfig[];
  activeId: string;
};

export const BUILTIN_ID = "builtin";

const KEY = "mozhi-ai-models";
const LEGACY_KEY = "mozhi-ai-provider";

export const MODEL_PRESETS: { name: string; baseUrl: string }[] = [
  { name: "DeepSeek", baseUrl: "https://api.deepseek.com/v1" },
  { name: "Kimi·Moonshot", baseUrl: "https://api.moonshot.cn/v1" },
  { name: "通义千问", baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1" },
  { name: "智谱 GLM", baseUrl: "https://open.bigmodel.cn/api/paas/v4" },
  { name: "硅基流动", baseUrl: "https://api.siliconflow.cn/v1" },
  { name: "OpenAI", baseUrl: "https://api.openai.com/v1" },
  { name: "本地 Ollama", baseUrl: "http://localhost:11434/v1" },
];

export function newId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `m-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function isLocalUrl(url: string): boolean {
  try {
    const h = new URL(url).hostname;
    return h === "localhost" || h === "127.0.0.1" || h === "[::1]" || h === "0.0.0.0";
  } catch {
    return false;
  }
}

export function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

export function modelReady(m: AiModelConfig): boolean {
  return !!m.baseUrl.trim() && !!m.model.trim() && (!!m.apiKey.trim() || isLocalUrl(m.baseUrl.trim()));
}

export function defaultSettings(): AiSettings {
  return { models: [], activeId: BUILTIN_ID };
}

export function activeModel(s: AiSettings): AiModelConfig | null {
  return s.models.find((m) => m.id === s.activeId) ?? null;
}

const listeners = new Set<() => void>();

export function subscribeAiSettings(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function saveSettings(s: AiSettings): void {
  preferences.setItem(KEY, JSON.stringify(s));
  listeners.forEach((fn) => fn());
}

export function loadSettings(): AiSettings {
  try {
    const raw = preferences.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AiSettings>;
      const models = (Array.isArray(parsed.models) ? parsed.models : [])
        .filter((m): m is AiModelConfig => !!m && typeof m.id === "string" && typeof m.baseUrl === "string" && typeof m.model === "string")
        .map((m) => ({
          id: m.id,
          name: typeof m.name === "string" ? m.name : "",
          baseUrl: m.baseUrl,
          apiKey: typeof m.apiKey === "string" ? m.apiKey : "",
          model: m.model,
        }));
      const activeId =
        typeof parsed.activeId === "string" && (parsed.activeId === BUILTIN_ID || models.some((m) => m.id === parsed.activeId))
          ? parsed.activeId
          : BUILTIN_ID;
      return { models, activeId };
    }
    const legacyRaw = preferences.getItem(LEGACY_KEY);
    if (legacyRaw) {
      const p = JSON.parse(legacyRaw) as { mode?: string; baseUrl?: string; apiKey?: string; model?: string };
      if (p.mode === "custom" && typeof p.baseUrl === "string" && typeof p.model === "string" && p.baseUrl.trim() && p.model.trim()) {
        const migrated: AiSettings = {
          models: [{
            id: newId(),
            name: p.model.trim(),
            baseUrl: p.baseUrl,
            apiKey: typeof p.apiKey === "string" ? p.apiKey : "",
            model: p.model,
          }],
          activeId: "",
        };
        migrated.activeId = migrated.models[0].id;
        saveSettings(migrated);
        return migrated;
      }
    }
    return defaultSettings();
  } catch {
    return defaultSettings();
  }
}