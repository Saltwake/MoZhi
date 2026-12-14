import type { Note } from "./types.js";

const WIKI_RE = /\[\[([^[\]|]+)(?:\|([^[\]]+))?\]\]/g;

export function parseWikiTitles(content: string): string[] {
  const out = new Set<string>();
  for (const m of content.matchAll(WIKI_RE)) out.add(m[1].trim());
  return [...out];
}

export function resolveNote(
  notes: Note[],
  title: string,
  baseId?: string,
): Note | undefined {
  const t = title.trim();
  const inBase = baseId ? notes.filter((n) => n.baseId === baseId) : notes;
  return (
    inBase.find((n) => n.title === t) ?? notes.find((n) => n.title === t)
  );
}

export function findBacklinks(notes: Note[], note: Note): Note[] {
  return notes.filter(
    (n) =>
      n.id !== note.id &&
      parseWikiTitles(n.content).includes(note.title.trim()),
  );
}

export function stripMarkdown(content: string): string {
  return content
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[\[([^[\]|]+)(?:\|([^[\]]+))?\]\]/g, (_m, a, b) => b ?? a)
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/[*_~>#-]/g, "")
    .replace(/\|/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function excerpt(content: string, len = 90): string {
  const text = stripMarkdown(content);
  return text.length > len ? text.slice(0, len) + "…" : text;
}

export function countWords(content: string): number {
  const text = stripMarkdown(content);
  const cjk = (text.match(/[\u4e00-\u9fff]/g) ?? []).length;
  const latin = (text.match(/[A-Za-z0-9]+/g) ?? []).length;
  return cjk + latin;
}

export function readingMinutes(content: string): number {
  return Math.max(1, Math.round(countWords(content) / 400));
}

export type SearchHit = { note: Note; score: number };

export function searchNotes(notes: Note[], query: string): SearchHit[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const hits: SearchHit[] = [];
  for (const note of notes) {
    const title = note.title.toLowerCase();
    const body = note.content.toLowerCase();
    const tags = note.tags.join(" ").toLowerCase();
    let score = 0;
    if (title === q) score += 100;
    if (title.includes(q)) score += 40;
    if (tags.includes(q)) score += 20;
    const bodyIdx = body.indexOf(q);
    if (bodyIdx >= 0) score += 10 + Math.max(0, 10 - Math.floor(bodyIdx / 200));
    if (score > 0) hits.push({ note, score });
  }
  return hits.sort((a, b) => b.score - a.score || b.note.updatedAt - a.note.updatedAt);
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function highlight(text: string, query: string, caseSensitive = false): string {
  const q = query.trim();
  const safe = escapeHtml(text);
  if (!q) return safe;
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return safe.replace(
    new RegExp(`(${escaped})`, caseSensitive ? "g" : "gi"),
    '<mark class="hl">$1</mark>',
  );
}

export function relativeTime(ts: number): string {
  const diff = Date.now() - ts;
  const min = Math.floor(diff / 60000);
  if (min < 1) return "刚刚";
  if (min < 60) return `${min} 分钟前`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr} 小时前`;
  const day = Math.floor(hr / 24);
  if (day === 1) return "昨天";
  if (day < 30) return `${day} 天前`;
  const d = new Date(ts);
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
}

export function formatDate(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}