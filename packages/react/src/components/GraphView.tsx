import { useCallback, useEffect, useRef, useState } from "react";
import {
  CrosshairIcon,
  EyeIcon,
  EyeOffIcon,
  NetworkIcon,
  OrbitIcon,
  PauseIcon,
  PlayIcon,
  RefreshCwIcon,
  SearchIcon,
  SettingsIcon,
  SlidersHorizontalIcon,
  XIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { useStore } from "../lib/store";
import { graphOnly, useOptions } from "../runtime";
import { buildGraph, type Graph } from "@mozhi/core";

const EMPTY_BASES: import("@mozhi/core").Base[] = [];

export function GraphView() {
  const { data: stored, ui, patchUi, selectNote } = useStore();
  const options = useOptions();
  const data = options?.mode === "graph" ? { notes: options.notes, bases: options.bases ?? EMPTY_BASES } : stored;
  const open = graphOnly || ui.graphOpen;

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const graphRef = useRef<Graph>({ nodes: [], edges: [] });
  const viewRef = useRef({ scale: 1, ox: 0, oy: 0 });
  const sizeRef = useRef({ w: 800, h: 600, dpr: 1 });
  const hoverRef = useRef<number>(-1);
  const dragRef = useRef<{ node: number; moved: boolean } | { pan: true; sx: number; sy: number; ox: number; oy: number; moved: boolean } | null>(null);
  const alphaRef = useRef(1);
  const rafRef = useRef(0);

  const [scope, setScope] = useState<string>(ui.activeBaseId ?? "all");
  const [query, setQuery] = useState("");
  const [linkDistance, setLinkDistance] = useState(110);
  const [charge, setCharge] = useState(2600);
  const [gravity, setGravity] = useState(0.03);
  const [nodeSize, setNodeSize] = useState(9);
  const [zoom, setZoom] = useState(1);
  const [showLabels, setShowLabels] = useState(true);
  const [showIsolated, setShowIsolated] = useState(true);
  const [colorBy, setColorBy] = useState<"base" | "degree" | "tag">("base");
  const [paused, setPaused] = useState(false);
  const [graphStats, setGraphStats] = useState({ n: 0, e: 0 });

  const paramsRef = useRef({ linkDistance, charge, gravity, nodeSize, showLabels, paused });
  paramsRef.current = { linkDistance, charge, gravity, nodeSize, showLabels, paused };

  const bases = data.bases;
  const activeNoteId = ui.activeNoteId;

  // Rebuild graph when data / scope / query / display options change.
  useEffect(() => {
    if (!open) return;
    const g = buildGraph(data.notes, bases, scope, query, showIsolated, colorBy, graphRef.current);
    graphRef.current = g;
    setGraphStats({ n: g.nodes.length, e: g.edges.length });
    alphaRef.current = 1;
  }, [open, data.notes, bases, scope, query, showIsolated, colorBy]);

  const fit = useCallback(() => {
    const { nodes } = graphRef.current;
    const { w, h } = sizeRef.current;
    if (!nodes.length) {
      viewRef.current = { scale: 1, ox: w / 2, oy: h / 2 };
      setZoom(1);
      return;
    }
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const n of nodes) {
      minX = Math.min(minX, n.x); minY = Math.min(minY, n.y);
      maxX = Math.max(maxX, n.x); maxY = Math.max(maxY, n.y);
    }
    const bw = Math.max(1, maxX - minX);
    const bh = Math.max(1, maxY - minY);
    const scale = Math.min(2, Math.max(0.2, Math.min((w - 120) / bw, (h - 120) / bh)));
    viewRef.current = {
      scale,
      ox: w / 2 - (minX + bw / 2) * scale,
      oy: h / 2 - (minY + bh / 2) * scale,
    };
    setZoom(scale);
  }, []);

  const render = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const { w, h, dpr } = sizeRef.current;
    const view = viewRef.current;
    const { nodes, edges } = graphRef.current;
    const { nodeSize: ns, showLabels: labels } = paramsRef.current;
    const hover = hoverRef.current;
    const neighbors = new Set<number>();
    if (hover >= 0) {
      neighbors.add(hover);
      for (const e of edges) {
        if (e.a === hover) neighbors.add(e.b);
        if (e.b === hover) neighbors.add(e.a);
      }
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "#f6f3ec";
    ctx.fillRect(0, 0, w, h);
    ctx.save();
    ctx.translate(view.ox, view.oy);
    ctx.scale(view.scale, view.scale);

    // edges
    for (const e of edges) {
      const a = nodes[e.a];
      const b = nodes[e.b];
      const hot = hover >= 0 && (e.a === hover || e.b === hover);
      const dim = hover >= 0 && !hot;
      ctx.strokeStyle = hot ? "rgba(191,59,43,0.8)" : dim ? "rgba(35,38,46,0.06)" : "rgba(35,38,46,0.18)";
      ctx.lineWidth = (hot ? 2.2 : 1.2) / view.scale;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }

    // nodes
    nodes.forEach((n, i) => {
      const r = ns + Math.min(10, n.degree * 1.6);
      const dim = hover >= 0 && !neighbors.has(i);
      const isActive = n.id === activeNoteId;
      ctx.globalAlpha = dim ? 0.25 : 1;
      ctx.beginPath();
      ctx.arc(n.x, n.y, r, 0, Math.PI * 2);
      ctx.fillStyle = n.color;
      ctx.fill();
      ctx.lineWidth = (isActive ? 3 : 1.5) / view.scale;
      ctx.strokeStyle = isActive ? "#bf3b2b" : "rgba(35,38,46,0.55)";
      ctx.stroke();
      if (i === hover) {
        ctx.beginPath();
        ctx.arc(n.x, n.y, r + 4 / view.scale, 0, Math.PI * 2);
        ctx.strokeStyle = "rgba(191,59,43,0.5)";
        ctx.lineWidth = 2 / view.scale;
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      if (labels || i === hover || isActive) {
        const fs = Math.max(11, 12) / view.scale;
        ctx.font = `${i === hover ? "700 " : ""}${fs}px "Songti SC","Noto Serif SC","Microsoft YaHei",serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        ctx.fillStyle = dim ? "rgba(35,38,46,0.3)" : "#23262e";
        const label = n.title.length > 16 ? n.title.slice(0, 16) + "…" : n.title;
        ctx.fillText(label, n.x, n.y + r + 3 / view.scale);
      }
    });
    ctx.restore();
  }, [activeNoteId]);

  const step = useCallback(() => {
    const { nodes, edges } = graphRef.current;
    const { linkDistance: ld, charge: ch, gravity: gv, paused } = paramsRef.current;
    if (paused || alphaRef.current < 0.005 || nodes.length === 0) return;
    const alpha = alphaRef.current;
    const dragNode = dragRef.current && "node" in dragRef.current ? dragRef.current.node : -1;
    // repulsion
    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i];
      for (let j = i + 1; j < nodes.length; j++) {
        const b = nodes[j];
        let dx = a.x - b.x;
        let dy = a.y - b.y;
        let d2 = dx * dx + dy * dy;
        if (d2 < 0.01) { dx = Math.random() - 0.5; dy = Math.random() - 0.5; d2 = 0.01; }
        const d = Math.sqrt(d2);
        const f = (ch * alpha) / d2;
        const fx = (dx / d) * f;
        const fy = (dy / d) * f;
        a.vx += fx; a.vy += fy;
        b.vx -= fx; b.vy -= fy;
      }
    }
    // springs
    for (const e of edges) {
      const a = nodes[e.a];
      const b = nodes[e.b];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.max(0.01, Math.hypot(dx, dy));
      const f = (d - ld) * 0.02 * alpha;
      const fx = (dx / d) * f;
      const fy = (dy / d) * f;
      a.vx += fx; a.vy += fy;
      b.vx -= fx; b.vy -= fy;
    }
    // gravity + integrate
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      n.vx += -n.x * gv * alpha;
      n.vy += -n.y * gv * alpha;
      if (i === dragNode) { n.vx = 0; n.vy = 0; continue; }
      n.vx *= 0.82;
      n.vy *= 0.82;
      n.x += n.vx;
      n.y += n.vy;
    }
    alphaRef.current *= 0.985;
  }, []);

  // Animation loop.
  useEffect(() => {
    if (!open) return;
    let running = true;
    const loop = () => {
      if (!running) return;
      step();
      render();
      rafRef.current = requestAnimationFrame(loop);
    };
    rafRef.current = requestAnimationFrame(loop);
    return () => {
      running = false;
      cancelAnimationFrame(rafRef.current);
    };
  }, [open, step, render]);

  // Sizing.
  useEffect(() => {
    if (!open) return;
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;
    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = wrap.clientWidth;
      const h = wrap.clientHeight;
      sizeRef.current = { w, h, dpr };
      canvas.width = Math.max(1, Math.floor(w * dpr));
      canvas.height = Math.max(1, Math.floor(h * dpr));
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);
    // center initially
    viewRef.current = { scale: 1, ox: wrap.clientWidth / 2, oy: wrap.clientHeight / 2 };
    const t = setTimeout(fit, 600);
    return () => { ro.disconnect(); clearTimeout(t); };
  }, [open, fit]);

  const toWorld = useCallback((cx: number, cy: number) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const v = viewRef.current;
    return { x: (cx - rect.left - v.ox) / v.scale, y: (cy - rect.top - v.oy) / v.scale };
  }, []);

  const pick = useCallback((cx: number, cy: number): number => {
    const p = toWorld(cx, cy);
    const { nodes } = graphRef.current;
    const ns = paramsRef.current.nodeSize;
    for (let i = nodes.length - 1; i >= 0; i--) {
      const n = nodes[i];
      const r = ns + Math.min(10, n.degree * 1.6) + 4;
      if (Math.hypot(p.x - n.x, p.y - n.y) <= r) return i;
    }
    return -1;
  }, [toWorld]);

  function onPointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    const i = pick(e.clientX, e.clientY);
    if (i >= 0) {
      dragRef.current = { node: i, moved: false };
      alphaRef.current = Math.max(alphaRef.current, 0.5);
    } else {
      dragRef.current = { pan: true, sx: e.clientX, sy: e.clientY, ox: viewRef.current.ox, oy: viewRef.current.oy, moved: false };
    }
  }

  function onPointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    const d = dragRef.current;
    if (!d) {
      const i = pick(e.clientX, e.clientY);
      if (i !== hoverRef.current) {
        hoverRef.current = i;
        canvasRef.current!.style.cursor = i >= 0 ? "pointer" : "grab";
      }
      return;
    }
    if ("node" in d) {
      const p = toWorld(e.clientX, e.clientY);
      const n = graphRef.current.nodes[d.node];
      n.x = p.x; n.y = p.y; n.vx = 0; n.vy = 0;
      d.moved = true;
      alphaRef.current = Math.max(alphaRef.current, 0.3);
    } else {
      viewRef.current = { ...viewRef.current, ox: d.ox + (e.clientX - d.sx), oy: d.oy + (e.clientY - d.sy) };
      if (Math.abs(e.clientX - d.sx) + Math.abs(e.clientY - d.sy) > 3) d.moved = true;
    }
  }

  function onPointerUp(e: React.PointerEvent<HTMLCanvasElement>) {
    const d = dragRef.current;
    dragRef.current = null;
    if (d && "node" in d && !d.moved) {
      const n = graphRef.current.nodes[d.node];
      if (n) {
        selectNote(n.id);
        if (!graphOnly) patchUi({ graphOpen: false });
      }
    }
    void e;
  }

  function onWheel(e: React.WheelEvent<HTMLCanvasElement>) {
    e.preventDefault();
    const v = viewRef.current;
    const rect = canvasRef.current!.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
    const scale = Math.min(4, Math.max(0.15, v.scale * factor));
    const wx = (mx - v.ox) / v.scale;
    const wy = (my - v.oy) / v.scale;
    viewRef.current = { scale, ox: mx - wx * scale, oy: my - wy * scale };
    setZoom(scale);
  }

  const scopeBases = bases.slice().sort((a, b) => a.order - b.order);
  const [panelOpen, setPanelOpen] = useState(false);

  if (!open) return null;

  return (
    <div className={graphOnly ? "fixed inset-0 flex flex-col bg-background" : "fixed inset-y-0 left-11 right-0 z-50 flex flex-col bg-background paper-grain md:left-(--side-left) md:right-(--ai-w)"}>
      <div className={cn("absolute top-2 z-10 flex flex-col items-center gap-1 rounded-lg border border-border bg-card/80 p-1 shadow-sm backdrop-blur transition-[right] duration-200", panelOpen ? "right-2 sm:right-[18.5rem]" : "right-2")}>
        {!graphOnly && <Button size="icon-sm" variant="ghost" onClick={() => patchUi({ graphOpen: false })} aria-label="关闭图谱" title="关闭图谱"><XIcon /></Button>}
        <Button size="icon-sm" variant={panelOpen ? "secondary" : "ghost"} onClick={() => setPanelOpen((v) => !v)} aria-label="设置" aria-pressed={panelOpen} title="图谱控制"><SettingsIcon /></Button>
        <span className="h-px w-full bg-border" />
        <Button size="icon-sm" variant="ghost" onClick={() => { alphaRef.current = 1; }} aria-label="重新布局" title="重新布局"><RefreshCwIcon /></Button>
      </div>
      <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
        <div ref={wrapRef} className="relative min-h-[44vh] flex-1 overflow-hidden sm:min-h-0">
          <canvas
            ref={canvasRef}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerLeave={() => { hoverRef.current = -1; dragRef.current = null; }}
            onWheel={onWheel}
            style={{ touchAction: "none", cursor: "grab" }}
            className="block"
          />
          {graphStats.n === 0 && (
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 text-center text-sm text-muted-foreground">
              <NetworkIcon className="size-10 opacity-30" />
              <p className="max-w-xs">还没有可显示的笔记。<br />写几篇笔记，用 <code className="rounded bg-secondary px-1">[[双链]]</code> 把它们连起来。</p>
            </div>
          )}
          <div className="pointer-events-none absolute bottom-2 left-2 max-w-[calc(100%-1rem)] truncate rounded-md bg-card/80 px-2 py-1 text-[11px] text-muted-foreground backdrop-blur">
            {graphStats.n} 个节点 · {graphStats.e} 条连接 · {graphOnly ? "点击节点选择笔记" : "点击节点打开笔记"} · 拖拽 / 滚轮缩放 · {Math.round(zoom * 100)}%
          </div>
        </div>

        {/* controls */}
        {panelOpen && (
        <div className="flex max-h-[42vh] shrink-0 flex-col gap-4 overflow-y-auto border-t border-border bg-card/50 p-3 scrollbar-thin sm:max-h-none sm:w-72 sm:border-l sm:border-t-0">
          <div className="flex items-center gap-1.5 text-xs font-semibold tracking-widest text-muted-foreground"><SlidersHorizontalIcon className="size-3.5" /> 图谱控制</div>

          <div className="relative">
            <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="筛选笔记标题 / 标签…" className="h-8 w-full rounded-md border border-input bg-transparent pr-2 pl-8 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/40" />
          </div>

          <label className="block text-xs text-muted-foreground">
            范围
            <select value={scope} onChange={(e) => setScope(e.target.value)} className="mt-1 h-8 w-full rounded-md border border-input bg-background px-2 text-sm text-foreground outline-none">
              <option value="all">全部知识库</option>
              {scopeBases.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </label>

          <label className="block text-xs text-muted-foreground">
            着色方式
            <select value={colorBy} onChange={(e) => setColorBy(e.target.value as "base" | "degree" | "tag")} className="mt-1 h-8 w-full rounded-md border border-input bg-background px-2 text-sm text-foreground outline-none">
              <option value="base">按知识库</option>
              <option value="degree">按连接数</option>
              <option value="tag">按标签</option>
            </select>
          </label>

          {colorBy === "base" && (
            <div className="flex flex-wrap gap-2">
              {scopeBases.map((b) => (
                <span key={b.id} className="flex items-center gap-1 text-[11px] text-muted-foreground">
                  <span className="size-2.5 rounded-full" style={{ background: b.color }} /> {b.name}
                </span>
              ))}
            </div>
          )}

          <Control label="连接距离" value={linkDistance} display={`${linkDistance}`} min={40} max={260} step={5} onChange={setLinkDistance} />
          <Control label="节点斥力" value={charge} display={`${charge}`} min={400} max={8000} step={100} onChange={setCharge} />
          <Control label="向心力" value={gravity} display={gravity.toFixed(3)} min={0} max={0.15} step={0.005} onChange={setGravity} />
          <Control label="节点大小" value={nodeSize} display={`${nodeSize}`} min={4} max={22} step={1} onChange={setNodeSize} />
          <Control label="缩放" value={zoom} display={`${Math.round(zoom * 100)}%`} min={0.15} max={4} step={0.05} onChange={(v) => { viewRef.current = { ...viewRef.current, scale: v }; setZoom(v); }} />

          <div className="flex gap-1.5">
            <Button size="xs" variant="outline" onClick={() => { const v = Math.max(0.15, viewRef.current.scale / 1.2); viewRef.current = { ...viewRef.current, scale: v }; setZoom(v); }}><ZoomOutIcon /> 缩小</Button>
            <Button size="xs" variant="outline" onClick={() => { const v = Math.min(4, viewRef.current.scale * 1.2); viewRef.current = { ...viewRef.current, scale: v }; setZoom(v); }}><ZoomInIcon /> 放大</Button>
            <Button size="xs" variant="outline" onClick={fit}><CrosshairIcon /> 适配</Button>
          </div>

          <label className="flex items-center justify-between text-sm">
            <span className="flex items-center gap-2 text-muted-foreground">{showLabels ? <EyeIcon className="size-4" /> : <EyeOffIcon className="size-4" />} 显示标题</span>
            <Switch checked={showLabels} onCheckedChange={setShowLabels} />
          </label>
          <label className="flex items-center justify-between text-sm">
            <span className="flex items-center gap-2 text-muted-foreground"><OrbitIcon className="size-4" /> 显示孤立笔记</span>
            <Switch checked={showIsolated} onCheckedChange={setShowIsolated} />
          </label>
          <label className="flex items-center justify-between text-sm">
            <span className="flex items-center gap-2 text-muted-foreground">{paused ? <PlayIcon className="size-4" /> : <PauseIcon className="size-4" />} {paused ? "继续布局" : "暂停布局"}</span>
            <Switch checked={paused} onCheckedChange={setPaused} />
          </label>

          <Button size="sm" variant="outline" onClick={() => { alphaRef.current = 1; }}><RefreshCwIcon /> 重新布局</Button>
          <p className="mt-auto text-[11px] leading-relaxed text-muted-foreground">
            节点是一篇笔记，连线来自 <code className="rounded bg-secondary px-1">[[双链]]</code>。连接越多的笔记节点越大。
          </p>
        </div>
        )}
      </div>
    </div>
  );
}

function Control({ label, value, display, min, max, step, onChange }: {
  label: string; value: number; display: string; min: number; max: number; step: number; onChange: (v: number) => void;
}) {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between text-xs text-muted-foreground"><span>{label}</span><span>{display}</span></div>
      <Slider value={[value]} min={min} max={max} step={step} onValueChange={([v]) => onChange(v)} />
    </div>
  );
}