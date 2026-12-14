import { marked, type TokenizerAndRendererExtension } from "marked";
import DOMPurify from "dompurify";
import { getAttachment } from "./attachments";

let titleSet = new Set<string>();

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const wikilink: TokenizerAndRendererExtension = {
  name: "wikilink",
  level: "inline",
  start(src: string) {
    const i = src.indexOf("[[");
    return i < 0 ? undefined : i;
  },
  tokenizer(src: string) {
    const m = /^\[\[([^[\]|]+)(?:\|([^[\]]+))?\]\]/.exec(src);
    if (m) {
      return {
        type: "wikilink",
        raw: m[0],
        title: m[1].trim(),
        alias: (m[2] ?? m[1]).trim(),
      };
    }
    return undefined;
  },
  renderer(token) {
    const t = token as unknown as { title: string; alias: string };
    const exists = titleSet.has(t.title);
    const cls = exists ? "wikilink" : "wikilink wikilink-missing";
    return `<a class="${cls}" data-wiki="${escapeHtml(t.title)}" href="#">${escapeHtml(t.alias)}</a>`;
  },
};

marked.use({ gfm: true, breaks: true, extensions: [wikilink] });

let hookAdded = false;
function ensureHook() {
  if (hookAdded) return;
  hookAdded = true;
  DOMPurify.addHook("afterSanitizeAttributes", (node) => {
    if (node.tagName === "A" && !node.hasAttribute("data-wiki")) {
      const href = node.getAttribute("href") ?? "";
      // Turn bare domains like "example.com" into absolute, openable URLs.
      if (
        href &&
        !/^[a-z][a-z0-9+.-]*:/i.test(href) &&
        !href.startsWith("//") &&
        !href.startsWith("#") &&
        !href.startsWith("/")
      ) {
        node.setAttribute("href", `https://${href}`);
      }
      node.setAttribute("target", "_blank");
      node.setAttribute("rel", "noopener noreferrer");
    }
  });
}

const ATTACHMENT_IMG_RE = /!\[([^\]]*)\]\(attachment:([\w-]+)\)/g;
const ATTACHMENT_LINK_RE = /\[([^\]]+)\]\(attachment:([\w-]+)\)/g;

function resolveAttachments(content: string): string {
  // Images first, so the remaining attachment links are non-image downloads.
  const withImages = content.replace(ATTACHMENT_IMG_RE, (match, alt: string, id: string) => {
    const att = getAttachment(id);
    if (!att) return match;
    if (att.sceneId) {
      return `<img src="${att.dataUrl}" alt="${escapeHtml(alt || "画图")}" data-draw-scene="${att.sceneId}" class="mozhi-draw" />`;
    }
    return `![${alt}](${att.dataUrl})`;
  });
  return withImages.replace(ATTACHMENT_LINK_RE, (match, text: string, id: string) => {
    const att = getAttachment(id);
    if (!att) return match;
    return `<a data-attachment="${id}" class="att-download" href="#">${escapeHtml(text)}</a>`;
  });
}

export function renderMarkdown(content: string, titles: Iterable<string>): string {
  titleSet = new Set(titles);
  ensureHook();
  const raw = marked.parse(resolveAttachments(content), { async: false }) as string;
  return DOMPurify.sanitize(raw, {
    ADD_ATTR: ["data-wiki", "data-draw-scene", "target", "rel"],
    ALLOW_DATA_ATTR: true,
    FORBID_TAGS: ["style", "form", "iframe"],
  });
}

export function renderInline(text: string): string {
  const raw = marked.parseInline(text, { async: false }) as string;
  return DOMPurify.sanitize(raw);
}