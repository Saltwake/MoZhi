import { parseWikiTitles, resolveNote } from "./links.js";
import { BASE_COLORS, type Base, type Note } from "./types.js";

type GNode = {
  id: string;
  title: string;
  baseId: string;
  tags: string[];
  degree: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: string;
};
type GEdge = { a: number; b: number };
export type Graph = { nodes: GNode[]; edges: GEdge[] };

function hashColor(s: string): string {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return BASE_COLORS[h % BASE_COLORS.length];
}

function degreeColor(degree: number, max: number): string {
  const t = max > 0 ? degree / max : 0;
  if (t < 0.34) return "#2f7d6e";
  if (t < 0.67) return "#c08a2e";
  return "#bf3b2b";
}

export function buildGraph(
  notes: Note[],
  bases: Base[],
  scope = "all",
  query = "",
  showIsolated = true,
  colorBy: "base" | "degree" | "tag" = "base",
  prev: Graph | null = null,
): Graph {
  const baseColor = new Map(bases.map((b) => [b.id, b.color]));
  let list = scope === "all" ? notes : notes.filter((n) => n.baseId === scope);
  const q = query.trim().toLowerCase();
  if (q) list = list.filter((n) => n.title.toLowerCase().includes(q) || n.tags.some((t) => t.toLowerCase().includes(q)));

  const index = new Map(list.map((n, i) => [n.id, i]));
  const edges: GEdge[] = [];
  const seen = new Set<string>();
  const degree = new Array(list.length).fill(0);
  for (let i = 0; i < list.length; i++) {
    for (const title of parseWikiTitles(list[i].content)) {
      const target = resolveNote(list, title, list[i].baseId);
      if (!target) continue;
      const j = index.get(target.id);
      if (j === undefined || j === i) continue;
      const key = i < j ? `${i}-${j}` : `${j}-${i}`;
      if (seen.has(key)) continue;
      seen.add(key);
      edges.push({ a: i, b: j });
      degree[i]++;
      degree[j]++;
    }
  }

  const keep = list.map((_, i) => showIsolated || degree[i] > 0 || !!q);
  const remap = new Map<number, number>();
  const nodes: GNode[] = [];
  const maxDeg = Math.max(1, ...degree);
  const prevPos = new Map(prev?.nodes.map((n) => [n.id, n]) ?? []);
  list.forEach((n, i) => {
    if (!keep[i]) return;
    remap.set(i, nodes.length);
    const old = prevPos.get(n.id);
    const color =
      colorBy === "base" ? (baseColor.get(n.baseId) ?? "#8b8577")
        : colorBy === "degree" ? degreeColor(degree[i], maxDeg)
          : hashColor(n.tags[0] ?? n.title);
    nodes.push({
      id: n.id,
      title: n.title || "未命名笔记",
      baseId: n.baseId,
      tags: n.tags,
      degree: degree[i],
      x: old?.x ?? (Math.random() - 0.5) * 400,
      y: old?.y ?? (Math.random() - 0.5) * 400,
      vx: 0,
      vy: 0,
      color,
    });
  });
  const mappedEdges: GEdge[] = [];
  for (const e of edges) {
    const a = remap.get(e.a);
    const b = remap.get(e.b);
    if (a !== undefined && b !== undefined) mappedEdges.push({ a, b });
  }
  return { nodes, edges: mappedEdges };
}
