import runtimeCode from "./runtime-code.js";
import type { EmbedOptions, FrameBridge, MozhiWindow } from "./options.js";
export type { EmbedOptions, NotebookOptions, EditorOptions, GraphOptions } from "./options.js";

/** Fully local, same-origin document. The host's CSS, portals and keyboard events stay separate. */
export function mountMozhi(container: HTMLElement, options: EmbedOptions) {
  if (options.mode === "notebook" && !options.workspaceId?.trim()) {
    throw new Error("请为嵌入的笔记本指定 workspaceId");
  }
  const frame = document.createElement("iframe");
  frame.title = options.title ?? ({ notebook: "墨知笔记", editor: "墨知编辑器", graph: "墨知知识图谱" })[options.mode];
  frame.style.cssText = "display:block;width:100%;height:100%;border:0;color-scheme:normal";
  container.appendChild(frame);
  const child = frame.contentWindow as MozhiWindow | null;
  if (!child) { frame.remove(); throw new Error("请先将容器加入页面"); }
  const channel: FrameBridge = { options };
  child.__mozhiBridge = channel;
  const doc = child.document;
  doc.documentElement.lang = "zh-CN";
  const root = doc.createElement("div");
  root.id = "root";
  doc.body.append(root);
  const script = doc.createElement("script");
  if (options.nonce) script.nonce = options.nonce;
  script.textContent = runtimeCode;
  doc.body.append(script);
  if (!channel.update) {
    frame.remove();
    throw new Error("墨知启动失败，请检查浏览器控制台及页面 CSP 配置");
  }
  return {
    update(next: EmbedOptions) {
      if (next.mode !== options.mode ||
        (next.mode === "notebook" && options.mode === "notebook" && next.workspaceId !== options.workspaceId)) {
        throw new Error("切换组件类型或工作区前，请先销毁并重新挂载");
      }
      if (next.title) frame.title = next.title;
      channel.update?.(next);
    },
    destroy() {
      channel.dispose?.();
      delete child.__mozhiBridge;
      frame.remove();
    },
  };
}

/** Register once in a browser entry. No network location or global registration is assumed. */
export function registerMozhi(tag = "mozhi-notebook") {
  if (customElements.get(tag)) return;
  customElements.define(tag, class extends HTMLElement {
    static observedAttributes = ["workspace-id", "theme", "ai-endpoint"];
    private instance?: ReturnType<typeof mountMozhi>;
    private initialized = false;
    connectedCallback() {
      this.initialized = true;
      if (!this.style.display) this.style.display = "block";
      if (!this.style.height) this.style.height = "640px";
      this.renderNotebook();
    }
    disconnectedCallback() { this.initialized = false; this.instance?.destroy(); this.instance = undefined; }
    attributeChangedCallback() { if (this.isConnected && this.initialized) this.renderNotebook(); }
    private renderNotebook() {
      this.instance?.destroy();
      this.instance = undefined;
      const workspaceId = this.getAttribute("workspace-id");
      if (!workspaceId?.trim()) return;
      const theme = this.getAttribute("theme");
      this.instance = mountMozhi(this, {
        mode: "notebook", workspaceId,
        theme: theme === "light" || theme === "dark" || theme === "system" ? theme : undefined,
        aiEndpoint: this.getAttribute("ai-endpoint") ?? undefined,
        onNoteChange: detail => this.dispatchEvent(new CustomEvent("note-change", { detail })),
      });
    }
  });
}
