import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  ArrowRightIcon,
  CircleIcon,
  ClipboardPasteIcon,
  CopyIcon,
  CopyPlusIcon,
  DiamondIcon,
  DownloadIcon,
  FolderOpenIcon,
  EraserIcon,
  FileCodeIcon,
  Grid3x3Icon,
  ImageIcon,
  LockIcon,
  MagnetIcon,
  Maximize2Icon,
  MinusIcon,
  MousePointer2Icon,
  PenLineIcon,
  Redo2Icon,
  RotateCcwIcon,
  RotateCwIcon,
  SaveIcon,
  ScissorsIcon,
  SettingsIcon,
  SquareIcon,
  Trash2Icon,
  Undo2Icon,
  UnlockIcon,
  XIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { features } from "../runtime";
import { useStore } from "../lib/store";
import {
  getAttachment,
  saveAttachment,
  updateAttachmentData,
} from "../lib/attachments";
import {
  cloneScene,
  drawScene,
  emptyScene,
  hitTest,
  isAspectLocked,
  isBoxType,
  isLineType,
  labelAnchor,
  localBounds,
  normalizeShape,
  parseScene,
  prepareBackdrop,
  rotatePoint,
  sceneBounds,
  sceneToPngBlob,
  sceneToSvg,
  serializeScene,
  shapeBounds,
  shapeCenter,
  shapeId,
  TRANSPARENT,
  type Point,
  type Scene,
  type Shape,
  type ShapeType,
} from "../lib/drawing";

import { editablePng, openDrawingFile } from "../lib/drawingFile";

type Tool = "select" | "erase" | ShapeType;
type Corner = "nw" | "ne" | "sw" | "se";
type Gesture =
  | { mode: "move"; id: string; start: Point; orig: Shape; moved?: boolean }
  | { mode: "resize"; id: string; corner: Corner; orig: Shape }
  | { mode: "endpoint"; id: string; which: "start" | "end"; orig: Shape }
  | { mode: "rotate"; id: string; center: Point; startAngle: number; orig: Shape }
  | { mode: "pan"; startClient: Point; origOffset: Point }
  | { mode: "create-box"; id: string; start: Point }
  | { mode: "create-line"; id: string; start: Point }
  | { mode: "pen"; id: string }
  | { mode: "erase-partial"; last: Point; changed: boolean }
  | { mode: "erase-whole"; changed: boolean }
  | null;

type Bounds = { x: number; y: number; w: number; h: number };
type Guide = {
  v: { x: number; y0: number; y1: number }[];
  h: { y: number; x0: number; x1: number }[];
};
const EMPTY_GUIDE: Guide = { v: [], h: [] };

const SWATCHES = ["#23262e", "#bf3b2b", "#2f7d6e", "#c08a2e", "#5b7db1", "#9a6bb0", "#4a8f9c", "#ffffff"];
const TOOLS: { tool: Tool; label: string; Icon: typeof SquareIcon; key: string }[] = [
  { tool: "select", label: "选择 / 移动 (V)", Icon: MousePointer2Icon, key: "v" },
  { tool: "rect", label: "矩形 (R)", Icon: SquareIcon, key: "r" },
  { tool: "ellipse", label: "椭圆 (O)", Icon: CircleIcon, key: "o" },
  { tool: "diamond", label: "菱形 (D)", Icon: DiamondIcon, key: "d" },
  { tool: "arrow", label: "箭头 (A)", Icon: ArrowRightIcon, key: "a" },
  { tool: "line", label: "直线 (L)", Icon: MinusIcon, key: "l" },
  { tool: "pen", label: "画笔 (P)", Icon: PenLineIcon, key: "p" },
  { tool: "erase", label: "橡皮擦 (E)", Icon: EraserIcon, key: "e" },
];
const RAIL_TOOLS: Tool[] = ["select", "pen", "erase"];
const LIB_ITEMS: { type: ShapeType; label: string }[] = [
  { type: "rect", label: "矩形" },
  { type: "rounded", label: "圆角矩形" },
  { type: "square", label: "正方形" },
  { type: "ellipse", label: "椭圆" },
  { type: "circle", label: "圆形" },
  { type: "diamond", label: "菱形" },
  { type: "triangle", label: "三角形" },
  { type: "parallelogram", label: "平行四边形" },
  { type: "hexagon", label: "六边形" },
  { type: "star", label: "星形" },
  { type: "cloud", label: "云" },
  { type: "cube", label: "正方体" },
  { type: "cuboid", label: "长方体" },
  { type: "cylinder", label: "圆柱" },
  { type: "cone", label: "圆锥" },
  { type: "arrow", label: "箭头" },
  { type: "doubleArrow", label: "双箭头" },
  { type: "line", label: "直线" },
  { type: "dashed", label: "虚线" },
  { type: "dashedArrow", label: "虚线箭头" },
  { type: "dashedDoubleArrow", label: "虚线双箭头" },
];

const GRID = 20;
const SNAP = 10;
const ERASER_RADIUS_PX: Record<"sm" | "md" | "lg", number> = { sm: 8, md: 14, lg: 22 };

function sampleSegment(a: Point, b: Point, step: number): Point[] {
  const dist = Math.hypot(b.x - a.x, b.y - a.y);
  const n = Math.max(1, Math.ceil(dist / Math.max(0.5, step)));
  const out: Point[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  }
  return out;
}

/** Split a pen stroke by erasing points that fall inside the eraser samples. */
function erasePenBySamples(shape: Shape, samples: Point[], radius: number): Shape[] {
  const pts = shape.points ?? [];
  if (pts.length === 0) return [];
  const pad = (shape.strokeWidth ?? 2) / 2;
  const hitR = radius + pad;
  const keep = pts.map((p) => !samples.some((s) => Math.hypot(p.x - s.x, p.y - s.y) <= hitR));
  const frags: Shape[] = [];
  let buf: Point[] = [];
  const flush = () => {
    if (buf.length >= 2) {
      frags.push({
        ...shape,
        id: shapeId(),
        x: buf[0].x,
        y: buf[0].y,
        points: buf.map((p) => ({ ...p })),
      });
    }
    buf = [];
  };
  for (let i = 0; i < pts.length; i++) {
    if (keep[i]) buf.push(pts[i]);
    else flush();
  }
  flush();
  return frags;
}

function normRot(d: number): number {
  return ((((d + 180) % 360) + 360) % 360) - 180;
}

function candidates(b: Bounds) {
  return {
    xs: [b.x, b.x + b.w / 2, b.x + b.w],
    ys: [b.y, b.y + b.h / 2, b.y + b.h],
  };
}

/** draw.io-style smart alignment: match the moving box's edges/centers against every other shape. */
function snapMove(ob: Bounds, dx: number, dy: number, others: Bounds[], thr: number) {
  const moving = candidates({ ...ob, x: ob.x + dx, y: ob.y + dy });
  let bestX: number | null = null;
  let bestY: number | null = null;
  for (const o of others) {
    const c = candidates(o);
    for (const cx of c.xs) {
      for (const mx of moving.xs) {
        const d = cx - mx;
        if (Math.abs(d) <= thr && (bestX === null || Math.abs(d) < Math.abs(bestX))) bestX = d;
      }
    }
    for (const cy of c.ys) {
      for (const my of moving.ys) {
        const d = cy - my;
        if (Math.abs(d) <= thr && (bestY === null || Math.abs(d) < Math.abs(bestY))) bestY = d;
      }
    }
  }
  const ndx = bestX !== null ? dx + bestX : dx;
  const ndy = bestY !== null ? dy + bestY : dy;
  const nb = { ...ob, x: ob.x + ndx, y: ob.y + ndy };
  const nc = candidates(nb);
  const vMap = new Map<number, { y0: number; y1: number }>();
  const hMap = new Map<number, { x0: number; x1: number }>();
  for (const o of others) {
    const oc = candidates(o);
    for (const cx of oc.xs) {
      if (nc.xs.some((mx) => Math.abs(mx - cx) < 0.01)) {
        const y0 = Math.min(nb.y, o.y) - 16;
        const y1 = Math.max(nb.y + nb.h, o.y + o.h) + 16;
        const prev = vMap.get(cx);
        if (prev) { prev.y0 = Math.min(prev.y0, y0); prev.y1 = Math.max(prev.y1, y1); }
        else vMap.set(cx, { y0, y1 });
      }
    }
    for (const cy of oc.ys) {
      if (nc.ys.some((my) => Math.abs(my - cy) < 0.01)) {
        const x0 = Math.min(nb.x, o.x) - 16;
        const x1 = Math.max(nb.x + nb.w, o.x + o.w) + 16;
        const prev = hMap.get(cy);
        if (prev) { prev.x0 = Math.min(prev.x0, x0); prev.x1 = Math.max(prev.x1, x1); }
        else hMap.set(cy, { x0, x1 });
      }
    }
  }
  return {
    dx: ndx,
    dy: ndy,
    matchedX: bestX !== null,
    matchedY: bestY !== null,
    guides: {
      v: [...vMap].map(([x, r]) => ({ x, ...r })),
      h: [...hMap].map(([y, r]) => ({ y, ...r })),
    } as Guide,
  };
}

function snapPoint(pt: Point, others: Bounds[], thr: number) {
  const r = snapMove({ x: pt.x, y: pt.y, w: 0, h: 0 }, 0, 0, others, thr);
  return { x: pt.x + r.dx, y: pt.y + r.dy, matchedX: r.matchedX, matchedY: r.matchedY, guides: r.guides };
}

function LibPreview({ type }: { type: ShapeType }) {
  const ink = "#23262e";
  return (
    <svg viewBox="0 0 40 28" className="h-7 w-10" fill="none" stroke={ink} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      {type === "rect" && <rect x="5" y="5" width="30" height="18" rx="1" />}
      {type === "rounded" && <rect x="5" y="5" width="30" height="18" rx="7" />}
      {type === "square" && <rect x="11" y="5" width="18" height="18" rx="1" />}
      {type === "ellipse" && <ellipse cx="20" cy="14" rx="15" ry="9" />}
      {type === "circle" && <circle cx="20" cy="14" r="9.5" />}
      {type === "diamond" && <path d="M20 3 L36 14 L20 25 L4 14 Z" />}
      {type === "triangle" && <path d="M20 4 L36 24 L4 24 Z" />}
      {type === "parallelogram" && <path d="M12 5 L36 5 L28 23 L4 23 Z" />}
      {type === "hexagon" && <path d="M12 4 L28 4 L36 14 L28 24 L12 24 L4 14 Z" />}
      {type === "cylinder" && (<><path d="M6 8 L6 19 C6 24 34 24 34 19 L34 8" /><ellipse cx="20" cy="8" rx="14" ry="4.5" /></>)}
      {type === "cube" && (<><path d="M7 10 L13 4 L33 4 L33 18 L27 24 L7 24 Z" /><path d="M7 10 L27 10 L27 24 M27 10 L33 4" /></>)}
      {type === "cuboid" && (<><path d="M4 12 L9 7 L36 7 L36 18 L31 23 L4 23 Z" /><path d="M4 12 L31 12 L31 23 M31 12 L36 7" /></>)}
      {type === "cone" && (<><path d="M20 3 L8 21 A12 4 0 0 0 32 21 Z" /><ellipse cx="20" cy="21" rx="12" ry="4" /></>)}
      {type === "star" && <path d="M20 3 L24 10.3 L35.2 10.6 L26.4 15.4 L29.4 22.9 L20 18.6 L10.6 22.9 L13.6 15.4 L4.8 10.6 L16 10.3 Z" />}
      {type === "cloud" && <path d="M10 21 C4 21 3 13 9 12 C10 5 19 4 22 9 C27 3 36 7 34 13 C39 14 39 21 31 21 Z" />}
      {type === "arrow" && (<><line x1="5" y1="14" x2="33" y2="14" /><path d="M27 8 L34 14 L27 20" /></>)}
      {type === "doubleArrow" && (<><line x1="7" y1="14" x2="33" y2="14" /><path d="M13 8 L6 14 L13 20" /><path d="M27 8 L34 14 L27 20" /></>)}
      {type === "line" && <line x1="5" y1="14" x2="35" y2="14" />}
      {type === "dashed" && <line x1="5" y1="14" x2="35" y2="14" strokeDasharray="5 4" />}
      {type === "dashedArrow" && (<><line x1="5" y1="14" x2="31" y2="14" strokeDasharray="5 4" /><path d="M27 8 L34 14 L27 20" /></>)}
      {type === "dashedDoubleArrow" && (<><line x1="9" y1="14" x2="31" y2="14" strokeDasharray="5 4" /><path d="M13 8 L6 14 L13 20" /><path d="M27 8 L34 14 L27 20" /></>)}
    </svg>
  );
}

function MenuItem({ icon: Icon, label, onClick, danger, disabled }: {
  icon: typeof Trash2Icon;
  label: string;
  onClick: () => void;
  danger?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      role="menuitem"
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-[13px] transition-colors disabled:opacity-40",
        danger ? "text-destructive hover:bg-destructive/10" : "text-foreground hover:bg-accent",
      )}
    >
      <Icon className="size-4 shrink-0" /> {label}
    </button>
  );
}

export function DrawingBoard() {
  const { data, ui, patchUi, updateNote, createNote } = useStore();
  const open = ui.drawingOpen;
  const noteId = ui.drawingNoteId;
  const sceneId = ui.drawingSceneId;
  const note = data.notes.find((n) => n.id === noteId);

  const fileRef = useRef<HTMLInputElement>(null);
  const loadVersion = useRef(0);
  const [includeSource, setIncludeSource] = useState(true);
  const [opening, setOpening] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<Scene>(emptyScene());
  const startSceneRef = useRef<Scene>(emptyScene());
  const gestureRef = useRef<Gesture>(null);
  const guidesRef = useRef<Guide>(EMPTY_GUIDE);
  const viewRef = useRef({ scale: 1, ox: 0, oy: 0 });
  const sizeRef = useRef({ w: 800, h: 600, dpr: 1 });
  const selectedRef = useRef<string | null>(null);
  const toolRef = useRef<Tool>("select");
  const gridRef = useRef(true);
  const rafRef = useRef(0);
  const sceneAttIdRef = useRef<string | null>(null);

  const [scene, setScene] = useState<Scene>(emptyScene());
  const [tool, setTool] = useState<Tool>("select");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [eraserMode, setEraserMode] = useState<"partial" | "whole">("partial");
  const [eraserSize, setEraserSize] = useState<"sm" | "md" | "lg">("md");
  const eraserHoverRef = useRef<Point | null>(null);
  const eraserModeRef = useRef<"partial" | "whole">("partial");
  const eraserSizeRef = useRef<"sm" | "md" | "lg">("md");
  const [stroke, setStroke] = useState("#23262e");
  const [fill, setFill] = useState(TRANSPARENT);
  const [strokeWidth, setStrokeWidth] = useState(2.5);
  const [fontSize, setFontSize] = useState(22);
  const [rot, setRot] = useState(0);
  const [grid, setGrid] = useState(true);
  const [snap, setSnap] = useState(true);
  const [zoom, setZoom] = useState(1);
  const [, setHistVer] = useState(0);
  const [edit, setEdit] = useState<{ id: string; value: string; created: boolean; sx: number; sy: number } | null>(null);
  const editRef = useRef<{ id: string; value: string; created: boolean } | null>(null);
  const editInputRef = useRef<HTMLTextAreaElement>(null);
  const [libDrag, setLibDrag] = useState<{ type: ShapeType; x: number; y: number } | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; id: string | null } | null>(null);
  const clipboardRef = useRef<Shape[] | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const pastRef = useRef<Scene[]>([]);
  const futureRef = useRef<Scene[]>([]);

  selectedRef.current = selectedId;
  toolRef.current = tool;
  gridRef.current = grid;
  eraserModeRef.current = eraserMode;
  eraserSizeRef.current = eraserSize;

  const render = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const { w, h, dpr } = sizeRef.current;
    const view = viewRef.current;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "#f6f3ec";
    ctx.fillRect(0, 0, w, h);
    ctx.save();
    ctx.translate(view.ox, view.oy);
    ctx.scale(view.scale, view.scale);

    if (gridRef.current) {
      const x0 = -view.ox / view.scale;
      const y0 = -view.oy / view.scale;
      const x1 = x0 + w / view.scale;
      const y1 = y0 + h / view.scale;
      ctx.strokeStyle = "rgba(35,38,46,0.07)";
      ctx.lineWidth = 1 / view.scale;
      ctx.beginPath();
      for (let x = Math.floor(x0 / GRID) * GRID; x < x1; x += GRID) {
        ctx.moveTo(x, y0);
        ctx.lineTo(x, y1);
      }
      for (let y = Math.floor(y0 / GRID) * GRID; y < y1; y += GRID) {
        ctx.moveTo(x0, y);
        ctx.lineTo(x1, y);
      }
      ctx.stroke();
    }

    const ed = editRef.current;
    const liveScene = ed
      ? { ...sceneRef.current, shapes: sceneRef.current.shapes.map((s) => (s.id === ed.id ? { ...s, text: ed.value } : s)) }
      : sceneRef.current;
    drawScene(ctx, liveScene);

    for (const s of sceneRef.current.shapes) {
      if (!s.locked) continue;
      const b = shapeBounds(s);
      const u = 1 / view.scale;
      const lx = b.x + b.w + 8 * u;
      const ly = b.y - 8 * u;
      ctx.strokeStyle = "rgba(35,38,46,0.55)";
      ctx.lineWidth = 1.5 * u;
      ctx.strokeRect(lx - 4 * u, ly - 3 * u, 8 * u, 6 * u);
      ctx.beginPath();
      ctx.arc(lx, ly - 3 * u, 3 * u, Math.PI, 0);
      ctx.stroke();
    }

    const guides = guidesRef.current;
    if (guides.v.length || guides.h.length) {
      ctx.strokeStyle = "#5b7db1";
      ctx.lineWidth = 1 / view.scale;
      ctx.setLineDash([4 / view.scale, 3 / view.scale]);
      ctx.beginPath();
      for (const g of guides.v) { ctx.moveTo(g.x, g.y0); ctx.lineTo(g.x, g.y1); }
      for (const g of guides.h) { ctx.moveTo(g.x0, g.y); ctx.lineTo(g.x1, g.y); }
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // In-place text caret, drawn in the shape's rotated frame so it follows rotation.
    if (ed) {
      const s = sceneRef.current.shapes.find((x) => x.id === ed.id);
      if (s) {
        const el = editInputRef.current;
        const value = ed.value;
        const caret = Math.min(el?.selectionStart ?? value.length, value.length);
        const fs = s.fontSize ?? (s.type === "text" ? 20 : 16);
        const c = shapeCenter(s);
        ctx.save();
        if (s.rot) {
          ctx.translate(c.x, c.y);
          ctx.rotate((s.rot * Math.PI) / 180);
          ctx.translate(-c.x, -c.y);
        }
        ctx.font = `${fs}px "Songti SC", "Noto Serif SC", "Microsoft YaHei", serif`;
        ctx.fillStyle = s.stroke;
        const lines = value.split("\n");
        const upto = value.slice(0, caret).split("\n");
        const li = upto.length - 1;
        const blink = Math.floor(performance.now() / 530) % 2 === 0;
        if (blink) {
          let cx: number;
          let cy: number;
          if (s.type === "text") {
            ctx.textAlign = "left";
            cx = s.x + ctx.measureText(lines[li].slice(0, upto[li].length)).width;
            cy = s.y + li * fs * 1.3 - fs * 0.1;
          } else {
            ctx.textAlign = "center";
            const a = labelAnchor(s);
            const lineW = ctx.measureText(lines[li]).width;
            const preW = ctx.measureText(upto[li]).width;
            cx = a.x - lineW / 2 + preW;
            cy = a.y + (li - (lines.length - 1) / 2) * fs * 1.3 - fs * 0.6;
          }
          ctx.fillRect(cx, cy, 1.5 / view.scale, fs * 1.2);
        }
        ctx.restore();
      }
    }

    const sel = sceneRef.current.shapes.find((s) => s.id === selectedRef.current);
    if (sel && !(ed && ed.id === sel.id)) {
      const b = localBounds(sel);
      const c = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
      const u = 1 / view.scale;
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.rotate(((sel.rot ?? 0) * Math.PI) / 180);
      ctx.translate(-c.x, -c.y);
      const pad = 2 * u;
      // No dashed selection rectangle (scheme A); keep clear resize / rotate handles.
      ctx.strokeStyle = "#5b7db1";
      ctx.lineWidth = 1.5 * u;
      const hs = 8 * u;
      const handle = (x: number, y: number) => {
        ctx.fillStyle = "#ffffff";
        ctx.strokeStyle = "#5b7db1";
        ctx.lineWidth = 1.5 * u;
        ctx.fillRect(x - hs / 2, y - hs / 2, hs, hs);
        ctx.strokeRect(x - hs / 2, y - hs / 2, hs, hs);
      };
      if (isLineType(sel.type)) {
        handle(sel.x, sel.y);
        handle(sel.x2 ?? sel.x, sel.y2 ?? sel.y);
      } else if (sel.type !== "pen" && sel.type !== "text") {
        handle(b.x, b.y);
        handle(b.x + b.w, b.y);
        handle(b.x, b.y + b.h);
        handle(b.x + b.w, b.y + b.h);
      }
      // rotation handle: stem + round knob above the top edge
      const ry = b.y - 24 * u;
      ctx.beginPath();
      ctx.moveTo(c.x, b.y - pad);
      ctx.lineTo(c.x, ry);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(c.x, ry, 5 * u, 0, Math.PI * 2);
      ctx.fillStyle = "#ffffff";
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    const eh = eraserHoverRef.current;
    if (toolRef.current === "erase" && eraserModeRef.current === "partial" && eh) {
      const eu = 1 / view.scale;
      const er = ERASER_RADIUS_PX[eraserSizeRef.current] / view.scale;
      ctx.beginPath();
      ctx.arc(eh.x, eh.y, er, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(35, 38, 46, 0.06)";
      ctx.fill();
      ctx.strokeStyle = "rgba(35, 38, 46, 0.45)";
      ctx.lineWidth = 1.25 * eu;
      ctx.setLineDash([4 * eu, 3 * eu]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();
    if (editRef.current) {
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = 0;
        render();
      });
    }
  }, []);

  const scheduleRender = useCallback(() => {
    if (rafRef.current) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = 0;
      render();
    });
  }, [render]);

  const fitView = useCallback(() => {
    const b = sceneBounds(sceneRef.current);
    const { w, h } = sizeRef.current;
    if (!b || (!b.w && !b.h)) {
      viewRef.current = { scale: 1, ox: w / 2 - 200, oy: h / 2 - 150 };
    } else {
      const scale = Math.min(2, Math.max(0.01, Math.min((w - 80) / Math.max(1, b.w), (h - 80) / Math.max(1, b.h))));
      viewRef.current = {
        scale,
        ox: w / 2 - (b.x + b.w / 2) * scale,
        oy: h / 2 - (b.y + b.h / 2) * scale,
      };
    }
    setZoom(viewRef.current.scale);
    scheduleRender();
  }, [scheduleRender]);

  // Load scene when opened.
  useEffect(() => {
    if (!open) return;
    setOpening(false);
    const version = ++loadVersion.current;
    pastRef.current = [];
    futureRef.current = [];
    setHistVer((v) => v + 1);
    setSelectedId(null);
    editRef.current = null;
    setEdit(null);
    setTool("select");
    sceneAttIdRef.current = null;
    let cancelled = false;
    void (async () => {
      let next = emptyScene();
      if (sceneId) {
        const att = getAttachment(sceneId);
        if (att) {
          try {
            const json = await (await fetch(att.dataUrl)).text();
            const parsed = parseScene(json);
            if (parsed) {
              await prepareBackdrop(parsed);
              if (cancelled || version !== loadVersion.current) return;
              next = parsed;
              sceneAttIdRef.current = sceneId;
            }
          } catch {
            /* fall back to empty */
          }
        }
      }
      if (cancelled || version !== loadVersion.current) return;
      sceneRef.current = next;
      setScene(next);
      requestAnimationFrame(() => fitView());
    })();
    return () => {
      loadVersion.current++;
      cancelled = true;
    };
  }, [open, sceneId, fitView]);

  // Canvas sizing.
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
      scheduleRender();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);
    return () => ro.disconnect();
  }, [open, scheduleRender]);

  useEffect(() => {
    if (open) scheduleRender();
  }, [open, scene, selectedId, grid, zoom, scheduleRender]);

  useEffect(() => () => { if (rafRef.current) cancelAnimationFrame(rafRef.current); }, []);

  const snapVal = useCallback((v: number) => (snap ? Math.round(v / SNAP) * SNAP : v), [snap]);

  const toWorld = useCallback((clientX: number, clientY: number): Point => {
    const canvas = canvasRef.current;
    const view = viewRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: (clientX - rect.left - view.ox) / view.scale,
      y: (clientY - rect.top - view.oy) / view.scale,
    };
  }, []);

  const commit = useCallback((next: Scene) => {
    pastRef.current.push(cloneScene(sceneRef.current));
    if (pastRef.current.length > 80) pastRef.current.shift();
    futureRef.current = [];
    sceneRef.current = next;
    setScene(next);
    setHistVer((v) => v + 1);
    scheduleRender();
  }, [scheduleRender]);

  const pushHistory = useCallback((before: Scene) => {
    pastRef.current.push(cloneScene(before));
    if (pastRef.current.length > 80) pastRef.current.shift();
    futureRef.current = [];
    setScene(cloneScene(sceneRef.current));
    setHistVer((v) => v + 1);
    scheduleRender();
  }, [scheduleRender]);

  const undo = useCallback(() => {
    if (!pastRef.current.length) return;
    futureRef.current.push(cloneScene(sceneRef.current));
    const prev = pastRef.current.pop()!;
    sceneRef.current = prev;
    setScene(prev);
    setSelectedId(null);
    setHistVer((v) => v + 1);
    scheduleRender();
  }, [scheduleRender]);

  const redo = useCallback(() => {
    if (!futureRef.current.length) return;
    pastRef.current.push(cloneScene(sceneRef.current));
    const next = futureRef.current.pop()!;
    sceneRef.current = next;
    setScene(next);
    setSelectedId(null);
    setHistVer((v) => v + 1);
    scheduleRender();
  }, [scheduleRender]);

  const deleteSelected = useCallback(() => {
    const id = selectedRef.current;
    if (!id) return;
    const src = sceneRef.current.shapes.find((s) => s.id === id);
    if (!src || src.locked) return;
    commit({ ...sceneRef.current, shapes: sceneRef.current.shapes.filter((s) => s.id !== id) });
    setSelectedId(null);
  }, [commit]);

  const duplicateSelected = useCallback(() => {
    const id = selectedRef.current;
    if (!id) return;
    const src = sceneRef.current.shapes.find((s) => s.id === id);
    if (!src) return;
    const copy: Shape = { ...cloneScene({ shapes: [src], background: "" }).shapes[0], id: shapeId(), x: src.x + 16, y: src.y + 16 };
    copy.locked = false;
    if (copy.x2 !== undefined) copy.x2 += 16;
    if (copy.y2 !== undefined) copy.y2 += 16;
    if (copy.points) copy.points = copy.points.map((pt) => ({ x: pt.x + 16, y: pt.y + 16 }));
    commit({ ...sceneRef.current, shapes: [...sceneRef.current.shapes, copy] });
    setSelectedId(copy.id);
  }, [commit]);

  const copySelected = useCallback(() => {
    const src = sceneRef.current.shapes.find((s) => s.id === selectedRef.current);
    if (!src) return;
    clipboardRef.current = [cloneScene({ shapes: [src], background: "" }).shapes[0]];
    toast.success("已复制，Ctrl+V 或右键粘贴");
  }, []);

  const cutSelected = useCallback(() => {
    const id = selectedRef.current;
    const src = sceneRef.current.shapes.find((s) => s.id === id);
    if (!src || src.locked) return;
    clipboardRef.current = [cloneScene({ shapes: [src], background: "" }).shapes[0]];
    commit({ ...sceneRef.current, shapes: sceneRef.current.shapes.filter((s) => s.id !== id) });
    setSelectedId(null);
    toast.success("已剪切");
  }, [commit]);

  const pasteShapes = useCallback((at?: Point) => {
    const clip = clipboardRef.current;
    if (!clip?.length) return;
    const b0 = shapeBounds(clip[0]);
    const target = at ?? { x: b0.x + 24, y: b0.y + 24 };
    const dx = target.x - b0.x;
    const dy = target.y - b0.y;
    const copies = clip.map((s) => {
      const c = cloneScene({ shapes: [s], background: "" }).shapes[0];
      c.id = shapeId();
      c.locked = false;
      c.x += dx;
      c.y += dy;
      if (c.x2 !== undefined) c.x2 += dx;
      if (c.y2 !== undefined) c.y2 += dy;
      if (c.points) c.points = c.points.map((pt) => ({ x: pt.x + dx, y: pt.y + dy }));
      return c;
    });
    commit({ ...sceneRef.current, shapes: [...sceneRef.current.shapes, ...copies] });
    setSelectedId(copies[copies.length - 1].id);
  }, [commit]);

  const toggleLock = useCallback((id: string) => {
    const shapes = sceneRef.current.shapes.map((s) => (s.id === id ? { ...s, locked: !s.locked } : s));
    commit({ ...sceneRef.current, shapes });
    const now = shapes.find((s) => s.id === id);
    if (now?.locked) setSelectedId(null);
    toast(now?.locked ? "已锁定，不会被拖动或误删" : "已解锁");
  }, [commit]);

  function downloadBlob(blob: Blob, name: string) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function copyAsImage() {
    const src = sceneRef.current.shapes.find((s) => s.id === selectedRef.current);
    if (!src) return;
    let blob: Blob;
    try {
      blob = await sceneToPngBlob({ shapes: [src], background: TRANSPARENT });
    } catch {
      toast.error("复制图像失败");
      return;
    }
    try {
      if (typeof ClipboardItem === "undefined" || !navigator.clipboard?.write) throw new Error("unsupported");
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      toast.success("已复制为图像");
    } catch {
      downloadBlob(blob, `图形-${Date.now()}.png`);
      toast("当前浏览器不支持复制图像，已改为下载 PNG");
    }
  }

  async function copyAsSvg() {
    const src = sceneRef.current.shapes.find((s) => s.id === selectedRef.current);
    if (!src) return;
    const svg = sceneToSvg({ shapes: [src], background: TRANSPARENT });
    try {
      await navigator.clipboard.writeText(svg);
      toast.success("已复制为 SVG");
    } catch {
      downloadBlob(new Blob([svg], { type: "image/svg+xml" }), `图形-${Date.now()}.svg`);
      toast("当前浏览器不支持复制文本，已改为下载 SVG");
    }
  }

  function onContextMenu(e: React.MouseEvent<HTMLCanvasElement>) {
    e.preventDefault();
    const p = toWorld(e.clientX, e.clientY);
    const hit = [...sceneRef.current.shapes].reverse().find((s) => hitTest(s, p, 6 / viewRef.current.scale));
    if (hit) setSelectedId(hit.id);
    setMenu({
      x: Math.max(8, Math.min(e.clientX, window.innerWidth - 216)),
      y: Math.max(8, Math.min(e.clientY, window.innerHeight - 360)),
      id: hit?.id ?? null,
    });
    scheduleRender();
  }

  useEffect(() => {
    if (!menu) return;
    const close = (e: PointerEvent) => {
      if (menuRef.current && e.target instanceof Node && menuRef.current.contains(e.target)) return;
      setMenu(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenu(null);
    };
    window.addEventListener("pointerdown", close, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", close, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [menu]);

  const nudgeSelected = useCallback((dx: number, dy: number) => {
    const id = selectedRef.current;
    if (!id) return;
    if (sceneRef.current.shapes.find((s) => s.id === id)?.locked) return;
    const shapes = sceneRef.current.shapes.map((s) => {
      if (s.id !== id) return s;
      const n = { ...s, x: s.x + dx, y: s.y + dy };
      if (n.x2 !== undefined) n.x2 += dx;
      if (n.y2 !== undefined) n.y2 += dy;
      if (n.points) n.points = n.points.map((pt) => ({ x: pt.x + dx, y: pt.y + dy }));
      return n;
    });
    commit({ ...sceneRef.current, shapes });
  }, [commit]);

  function newShape(type: ShapeType, p: Point): Shape {
    const base = { id: shapeId(), stroke, fill, strokeWidth, fontSize, rot };
    if (isBoxType(type)) {
      return { ...base, type, x: p.x, y: p.y, w: 0, h: 0 };
    }
    if (isLineType(type)) {
      return { ...base, type, x: p.x, y: p.y, x2: p.x, y2: p.y, fill: TRANSPARENT };
    }
    if (type === "pen") {
      return { ...base, type, x: p.x, y: p.y, points: [p], fill: TRANSPARENT };
    }
    return { ...base, type: "text", x: p.x, y: p.y, text: "", fill: TRANSPARENT };
  }

  /** Which selection handle (if any) is under the pointer; compares in the shape's local frame. */
  function handleHits(s: Shape, p: Point, tol: number):
    | { kind: "rotate" }
    | { kind: "corner"; corner: Corner }
    | { kind: "endpoint"; which: "start" | "end" }
    | null {
    const b = localBounds(s);
    const c = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
    const lp = rotatePoint(p, c, -(s.rot ?? 0));
    const u = 1 / viewRef.current.scale;
    if (Math.hypot(lp.x - c.x, lp.y - (b.y - 24 * u)) < tol) return { kind: "rotate" };
    if (isLineType(s.type)) {
      if (Math.hypot(lp.x - s.x, lp.y - s.y) < tol) return { kind: "endpoint", which: "start" };
      if (Math.hypot(lp.x - (s.x2 ?? s.x), lp.y - (s.y2 ?? s.y)) < tol) return { kind: "endpoint", which: "end" };
      return null;
    }
    if (s.type === "pen" || s.type === "text") return null;
    const corners: { corner: Corner; x: number; y: number }[] = [
      { corner: "nw", x: b.x, y: b.y },
      { corner: "ne", x: b.x + b.w, y: b.y },
      { corner: "sw", x: b.x, y: b.y + b.h },
      { corner: "se", x: b.x + b.w, y: b.y + b.h },
    ];
    const hit = corners.find((k) => Math.hypot(lp.x - k.x, lp.y - k.y) < tol);
    return hit ? { kind: "corner", corner: hit.corner } : null;
  }

  /** Single-click in-place editing: a hidden textarea captures keys / IME, the canvas draws text + caret. */
  function openEditor(shape: Shape, created = false, historyBase?: Scene) {
    startSceneRef.current = cloneScene(historyBase ?? sceneRef.current);
    setSelectedId(shape.id);
    const value = shape.text ?? "";
    const canvas = canvasRef.current;
    const view = viewRef.current;
    let sx = 0;
    let sy = 0;
    if (canvas) {
      const rect = canvas.getBoundingClientRect();
      const a = shape.type === "text" ? { x: shape.x, y: shape.y } : labelAnchor(shape);
      const aw = rotatePoint(a, shapeCenter(shape), shape.rot ?? 0);
      sx = aw.x * view.scale + view.ox + rect.left;
      sy = aw.y * view.scale + view.oy + rect.top;
    }
    editRef.current = { id: shape.id, value, created };
    setEdit({ id: shape.id, value, created, sx, sy });
    requestAnimationFrame(() => {
      const el = editInputRef.current;
      if (el && editRef.current?.id === shape.id) {
        el.value = value;
        el.focus();
        el.setSelectionRange(value.length, value.length);
      }
    });
    scheduleRender();
  }

  function onEditInput() {
    const el = editInputRef.current;
    const cur = editRef.current;
    if (!el || !cur) return;
    editRef.current = { ...cur, value: el.value };
    setEdit((prev) => (prev ? { ...prev, value: el.value } : prev));
    scheduleRender();
  }

  function commitEditor(cancel = false) {
    const cur = editRef.current;
    if (!cur) return;
    editRef.current = null;
    setEdit(null);
    if (cancel) {
      sceneRef.current = cloneScene(startSceneRef.current);
      setSelectedId(null);
      setScene(cloneScene(sceneRef.current));
      scheduleRender();
      return;
    }
    const value = editInputRef.current?.value ?? cur.value;
    const target = sceneRef.current.shapes.find((s) => s.id === cur.id);
    if (!target) return;
    if (cur.created && !value.trim()) {
      sceneRef.current = { ...sceneRef.current, shapes: sceneRef.current.shapes.filter((s) => s.id !== cur.id) };
      setSelectedId(null);
    } else {
      sceneRef.current = {
        ...sceneRef.current,
        shapes: sceneRef.current.shapes.map((s) => (s.id === cur.id ? { ...s, text: value } : s)),
      };
    }
    if (serializeScene(startSceneRef.current) !== serializeScene(sceneRef.current)) {
      pushHistory(startSceneRef.current);
    } else {
      setScene(cloneScene(sceneRef.current));
      scheduleRender();
    }
    setTool("select");
  }

  function onPointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    if (e.button !== 0) return;
    if (editRef.current) commitEditor();
    setMenu(null);
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    const p = toWorld(e.clientX, e.clientY);
    const sp = { x: snapVal(p.x), y: snapVal(p.y) };
    startSceneRef.current = cloneScene(sceneRef.current);
    const shapes = sceneRef.current.shapes;

    if (tool === "select") {
      const sel = shapes.find((s) => s.id === selectedRef.current);
      if (sel && !sel.locked) {
        const tol = 8 / viewRef.current.scale;
        const hh = handleHits(sel, p, tol);
        const orig = cloneScene({ shapes: [sel], background: "" }).shapes[0];
        if (hh?.kind === "rotate") {
          const c = shapeCenter(sel);
          gestureRef.current = { mode: "rotate", id: sel.id, center: c, startAngle: Math.atan2(p.y - c.y, p.x - c.x), orig };
          return;
        }
        if (hh?.kind === "endpoint") {
          gestureRef.current = { mode: "endpoint", id: sel.id, which: hh.which, orig };
          return;
        }
        if (hh?.kind === "corner") {
          gestureRef.current = { mode: "resize", id: sel.id, corner: hh.corner, orig: normalizeShape(orig) };
          return;
        }
      }
      const hit = [...shapes].reverse().find((s) => !s.locked && hitTest(s, p, 6 / viewRef.current.scale));
      if (hit) {
        setSelectedId(hit.id);
        gestureRef.current = { mode: "move", id: hit.id, start: p, orig: cloneScene({ shapes: [hit], background: "" }).shapes[0], moved: false };
      } else {
        setSelectedId(null);
        gestureRef.current = { mode: "pan", startClient: { x: e.clientX, y: e.clientY }, origOffset: { x: viewRef.current.ox, y: viewRef.current.oy } };
      }
      scheduleRender();
      return;
    }

    if (tool === "erase") {
      eraserHoverRef.current = p;
      const radius = ERASER_RADIUS_PX[eraserSizeRef.current] / viewRef.current.scale;
      if (eraserModeRef.current === "partial") {
        gestureRef.current = { mode: "erase-partial", last: p, changed: false };
        const samples = sampleSegment(p, p, radius);
        const nextShapes: Shape[] = [];
        let changed = false;
        for (const s of shapes) {
          if (s.locked || s.type !== "pen") { nextShapes.push(s); continue; }
          const frags = erasePenBySamples(s, samples, radius);
          if (frags.length === 1 && (frags[0].points?.length ?? 0) === (s.points?.length ?? 0)) {
            nextShapes.push(s);
          } else {
            changed = true;
            nextShapes.push(...frags);
            if (selectedRef.current === s.id) setSelectedId(null);
          }
        }
        if (changed) {
          sceneRef.current = { ...sceneRef.current, shapes: nextShapes };
          (gestureRef.current as { mode: "erase-partial"; last: Point; changed: boolean }).changed = true;
          setScene(cloneScene(sceneRef.current));
        }
        scheduleRender();
        return;
      }
      // whole-delete mode
      gestureRef.current = { mode: "erase-whole", changed: false };
      const hit = [...shapes].reverse().find((s) => !s.locked && hitTest(s, p, radius));
      if (hit) {
        sceneRef.current = { ...sceneRef.current, shapes: shapes.filter((s) => s.id !== hit.id) };
        if (selectedRef.current === hit.id) setSelectedId(null);
        (gestureRef.current as { mode: "erase-whole"; changed: boolean }).changed = true;
        setScene(cloneScene(sceneRef.current));
      }
      scheduleRender();
      return;
    }

    const shape = newShape(tool, sp);
    sceneRef.current = { ...sceneRef.current, shapes: [...shapes, shape] };
    // Scheme A: do not auto-select newly created shapes (no selection chrome after draw).
    if (tool === "pen") gestureRef.current = { mode: "pen", id: shape.id };
    else if (isLineType(tool)) gestureRef.current = { mode: "create-line", id: shape.id, start: sp };
    else gestureRef.current = { mode: "create-box", id: shape.id, start: sp };
    scheduleRender();
  }

  function onPointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    const g = gestureRef.current;
    const p = toWorld(e.clientX, e.clientY);
    const shapes = sceneRef.current.shapes;

    if (!g) {
      const canvas = canvasRef.current;
      if (tool === "erase") {
        eraserHoverRef.current = p;
        scheduleRender();
        if (canvas) canvas.style.cursor = "none";
        return;
      }
      if (canvas && tool === "select") {
        let cur = "default";
        const sel = shapes.find((s) => s.id === selectedRef.current);
        if (sel && !sel.locked) {
          const hh = handleHits(sel, p, 8 / viewRef.current.scale);
          if (hh?.kind === "rotate") cur = "grab";
          else if (hh?.kind === "corner") cur = hh.corner === "nw" || hh.corner === "se" ? "nwse-resize" : "nesw-resize";
        }
        if (cur === "default" && [...shapes].reverse().some((s) => !s.locked && hitTest(s, p, 6 / viewRef.current.scale))) cur = "move";
        canvas.style.cursor = cur;
      }
      return;
    }

    if (g.mode === "erase-partial") {
      eraserHoverRef.current = p;
      const radius = ERASER_RADIUS_PX[eraserSizeRef.current] / viewRef.current.scale;
      const samples = sampleSegment(g.last, p, Math.max(0.5, radius / 2));
      const nextShapes: Shape[] = [];
      let changed = g.changed;
      for (const s of shapes) {
        if (s.locked || s.type !== "pen") { nextShapes.push(s); continue; }
        const frags = erasePenBySamples(s, samples, radius);
        if (frags.length === 1 && (frags[0].points?.length ?? 0) === (s.points?.length ?? 0)) {
          nextShapes.push(s);
        } else {
          changed = true;
          nextShapes.push(...frags);
          if (selectedRef.current === s.id) setSelectedId(null);
        }
      }
      g.last = p;
      g.changed = changed;
      if (changed) {
        sceneRef.current = { ...sceneRef.current, shapes: nextShapes };
      }
      scheduleRender();
      return;
    }

    if (g.mode === "erase-whole") {
      eraserHoverRef.current = p;
      const radius = ERASER_RADIUS_PX[eraserSizeRef.current] / viewRef.current.scale;
      const hit = [...shapes].reverse().find((s) => !s.locked && hitTest(s, p, radius));
      if (hit) {
        sceneRef.current = { ...sceneRef.current, shapes: shapes.filter((s) => s.id !== hit.id) };
        if (selectedRef.current === hit.id) setSelectedId(null);
        g.changed = true;
        scheduleRender();
      } else {
        scheduleRender();
      }
      return;
    }

    if (g.mode === "pan") {
      viewRef.current = {
        ...viewRef.current,
        ox: g.origOffset.x + (e.clientX - g.startClient.x),
        oy: g.origOffset.y + (e.clientY - g.startClient.y),
      };
      scheduleRender();
      return;
    }
    const idx = shapes.findIndex((s) => "id" in g && s.id === (g as { id: string }).id);
    if (idx < 0) return;
    const s = { ...shapes[idx] };
    const snapOn = snap && !e.altKey;
    const thr = 6 / viewRef.current.scale;
    const others = shapes.filter((x) => x.id !== (g as { id: string }).id).map(shapeBounds);
    if (!snapOn) guidesRef.current = EMPTY_GUIDE;

    if (g.mode === "move") {
      let dx = p.x - g.start.x;
      let dy = p.y - g.start.y;
      if (Math.hypot(dx, dy) > 3 / viewRef.current.scale) g.moved = true;
      const o = g.orig;
      if (snapOn) {
        const r = snapMove(shapeBounds(o), dx, dy, others, thr);
        dx = r.dx;
        dy = r.dy;
        if (!r.matchedX) dx = snapVal(o.x + dx) - o.x;
        if (!r.matchedY) dy = snapVal(o.y + dy) - o.y;
        guidesRef.current = r.guides;
      }
      s.x = o.x + dx;
      s.y = o.y + dy;
      if (o.x2 !== undefined) s.x2 = o.x2 + dx;
      if (o.y2 !== undefined) s.y2 = o.y2 + dy;
      if (o.points) s.points = o.points.map((pt) => ({ x: pt.x + dx, y: pt.y + dy }));
    } else if (g.mode === "resize") {
      // Resize in the shape's local frame, keeping the opposite corner pinned in world space.
      const o = g.orig;
      const rotR = o.rot ?? 0;
      const ob = localBounds(o);
      const fixedLocal = {
        x: g.corner === "nw" || g.corner === "sw" ? ob.x + ob.w : ob.x,
        y: g.corner === "nw" || g.corner === "ne" ? ob.y + ob.h : ob.y,
      };
      const fixedWorld = rotatePoint(fixedLocal, { x: ob.x + ob.w / 2, y: ob.y + ob.h / 2 }, rotR);
      let px = p.x;
      let py = p.y;
      if (snapOn) {
        const r = snapPoint(p, others, thr);
        px = r.matchedX ? r.x : snapVal(p.x);
        py = r.matchedY ? r.y : snapVal(p.y);
        guidesRef.current = r.guides;
      }
      const q = rotatePoint({ x: px, y: py }, fixedWorld, -rotR);
      let dx = q.x - fixedLocal.x;
      let dy = q.y - fixedLocal.y;
      if (isAspectLocked(o.type)) {
        const m = Math.max(Math.abs(dx), Math.abs(dy));
        dx = Math.sign(dx || 1) * m;
        dy = Math.sign(dy || 1) * m;
      }
      const nx = Math.min(fixedLocal.x, fixedLocal.x + dx);
      const ny = Math.min(fixedLocal.y, fixedLocal.y + dy);
      const nw = Math.abs(dx);
      const nh = Math.abs(dy);
      const nc = { x: nx + nw / 2, y: ny + nh / 2 };
      const rc = rotatePoint(nc, fixedLocal, rotR);
      const shiftX = fixedWorld.x + (rc.x - fixedLocal.x) - nc.x;
      const shiftY = fixedWorld.y + (rc.y - fixedLocal.y) - nc.y;
      s.x = nx + shiftX;
      s.y = ny + shiftY;
      s.w = nw;
      s.h = nh;
    } else if (g.mode === "endpoint") {
      const o = g.orig;
      const rotR = o.rot ?? 0;
      const oc = shapeCenter(o);
      const otherLocal = g.which === "start" ? { x: o.x2 ?? o.x, y: o.y2 ?? o.y } : { x: o.x, y: o.y };
      const otherWorld = rotatePoint(otherLocal, oc, rotR);
      let px = p.x;
      let py = p.y;
      if (snapOn) {
        const r = snapPoint(p, others, thr);
        px = r.matchedX ? r.x : snapVal(p.x);
        py = r.matchedY ? r.y : snapVal(p.y);
        guidesRef.current = r.guides;
      }
      const movedLocal = rotatePoint({ x: px, y: py }, otherWorld, -rotR);
      const nc = { x: (movedLocal.x + otherLocal.x) / 2, y: (movedLocal.y + otherLocal.y) / 2 };
      const rc = rotatePoint(nc, otherLocal, rotR);
      const sx = otherWorld.x + (rc.x - otherLocal.x) - nc.x;
      const sy = otherWorld.y + (rc.y - otherLocal.y) - nc.y;
      if (g.which === "start") {
        s.x = movedLocal.x + sx; s.y = movedLocal.y + sy;
        s.x2 = otherLocal.x + sx; s.y2 = otherLocal.y + sy;
      } else {
        s.x = otherLocal.x + sx; s.y = otherLocal.y + sy;
        s.x2 = movedLocal.x + sx; s.y2 = movedLocal.y + sy;
      }
    } else if (g.mode === "rotate") {
      const ang = Math.atan2(p.y - g.center.y, p.x - g.center.x);
      let deg = (g.orig.rot ?? 0) + ((ang - g.startAngle) * 180) / Math.PI;
      if (e.shiftKey) deg = Math.round(deg / 15) * 15;
      s.rot = Math.round(normRot(deg) * 10) / 10;
      setRot(s.rot);
    } else if (g.mode === "create-box") {
      let px = p.x;
      let py = p.y;
      if (snapOn) {
        const r = snapPoint(p, others, thr);
        px = r.matchedX ? r.x : snapVal(p.x);
        py = r.matchedY ? r.y : snapVal(p.y);
        guidesRef.current = r.guides;
      }
      s.w = px - g.start.x;
      s.h = py - g.start.y;
      if (isAspectLocked(s.type)) {
        const m = Math.max(Math.abs(s.w), Math.abs(s.h));
        s.w = Math.sign(s.w || 1) * m;
        s.h = Math.sign(s.h || 1) * m;
      }
    } else if (g.mode === "create-line") {
      let px = p.x;
      let py = p.y;
      if (snapOn) {
        const r = snapPoint(p, others, thr);
        px = r.matchedX ? r.x : snapVal(p.x);
        py = r.matchedY ? r.y : snapVal(p.y);
        guidesRef.current = r.guides;
      }
      s.x2 = px;
      s.y2 = py;
    } else if (g.mode === "pen") {
      s.points = [...(s.points ?? []), p];
    }
    const nextShapes = shapes.slice();
    nextShapes[idx] = s;
    sceneRef.current = { ...sceneRef.current, shapes: nextShapes };
    scheduleRender();
  }

  function onPointerUp() {
    const g = gestureRef.current;
    gestureRef.current = null;
    guidesRef.current = EMPTY_GUIDE;
    if (!g || g.mode === "pan") {
      scheduleRender();
      return;
    }
    if (g.mode === "erase-partial" || g.mode === "erase-whole") {
      if (g.changed && serializeScene(startSceneRef.current) !== serializeScene(sceneRef.current)) {
        pushHistory(startSceneRef.current);
      } else {
        setScene(cloneScene(sceneRef.current));
        scheduleRender();
      }
      return;
    }
    if (g.mode === "create-box") {
      sceneRef.current = {
        ...sceneRef.current,
        shapes: sceneRef.current.shapes.map((s) => (s.id === g.id ? normalizeShape(s) : s)),
      };
    }
    // discard degenerate new shapes
    if (g.mode === "create-box" || g.mode === "create-line") {
      const s = sceneRef.current.shapes.find((x) => x.id === g.id);
      if (s) {
        const b = shapeBounds(s);
        if (b.w < 3 && b.h < 3) {
          sceneRef.current = { ...sceneRef.current, shapes: sceneRef.current.shapes.filter((x) => x.id !== g.id) };
        }
      }
    }
    if (g.mode === "pen") {
      const s = sceneRef.current.shapes.find((x) => x.id === g.id);
      if (s && (s.points?.length ?? 0) < 2) {
        sceneRef.current = { ...sceneRef.current, shapes: sceneRef.current.shapes.filter((x) => x.id !== g.id) };
      }
    }
    if (serializeScene(startSceneRef.current) !== serializeScene(sceneRef.current)) {
      pushHistory(startSceneRef.current);
    } else {
      setScene(cloneScene(sceneRef.current));
      scheduleRender();
    }
    // Scheme A: clear selection after creating/drawing so no selection chrome remains.
    if (g.mode === "pen" || g.mode === "create-box" || g.mode === "create-line") {
      setSelectedId(null);
    }
    if (g.mode === "create-box" || g.mode === "create-line") setTool("select");
    // A plain click (no drag) on a shape starts typing right inside it.
    if (g.mode === "move" && !g.moved) {
      const s = sceneRef.current.shapes.find((x) => x.id === g.id);
      if (s && !s.locked) openEditor(s);
    }
  }

  function onDoubleClick(e: React.MouseEvent<HTMLCanvasElement>) {
    if (tool !== "select" || editRef.current) return;
    const p = toWorld(e.clientX, e.clientY);
    const hit = [...sceneRef.current.shapes].reverse().find((s) => !s.locked && hitTest(s, p, 6 / viewRef.current.scale));
    if (hit) {
      openEditor(hit);
    } else {
      const shape = newShape("text", { x: snapVal(p.x), y: snapVal(p.y) });
      const base = cloneScene(sceneRef.current);
      sceneRef.current = { ...sceneRef.current, shapes: [...sceneRef.current.shapes, shape] };
      setScene(cloneScene(sceneRef.current));
      openEditor(shape, true, base);
    }
  }

  function onWheel(e: React.WheelEvent<HTMLCanvasElement>) {
    e.preventDefault();
    const view = viewRef.current;
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const factor = e.deltaY < 0 ? 1.1 : 1 / 1.1;
    const scale = Math.min(4, Math.max(0.2, view.scale * factor));
    const wx = (mx - view.ox) / view.scale;
    const wy = (my - view.oy) / view.scale;
    viewRef.current = { scale, ox: mx - wx * scale, oy: my - wy * scale };
    setZoom(scale);
    scheduleRender();
  }

  /** Drag a shape from the library onto the canvas; a plain click arms the draw tool. */
  function onLibPointerDown(e: React.PointerEvent, type: ShapeType) {
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    let moved = false;
    const onMove = (ev: PointerEvent) => {
      if (!moved && Math.hypot(ev.clientX - startX, ev.clientY - startY) > 6) moved = true;
      if (moved) setLibDrag({ type, x: ev.clientX, y: ev.clientY });
    };
    const onUp = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      setLibDrag(null);
      if (!moved) {
        setTool(type);
        return;
      }
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      if (ev.clientX < rect.left || ev.clientX > rect.right || ev.clientY < rect.top || ev.clientY > rect.bottom) return;
      const p = toWorld(ev.clientX, ev.clientY);
      const sp = { x: snapVal(p.x), y: snapVal(p.y) };
      const base = sceneRef.current;
      const shape = newShape(type, sp);
      if (isBoxType(type)) {
        const side = isAspectLocked(type) ? 90 : 0;
        shape.w = side || 120;
        shape.h = side || 80;
        shape.x = sp.x - shape.w / 2;
        shape.y = sp.y - shape.h / 2;
      } else if (isLineType(type)) {
        shape.x = sp.x - 60;
        shape.x2 = sp.x + 60;
        shape.y2 = sp.y;
      }
      commit({ ...base, shapes: [...base.shapes, shape] });
      setSelectedId(shape.id);
      setTool("select");
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  // Keyboard shortcuts.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (editRef.current) return;
      const tgt = e.target as HTMLElement;
      if (tgt.tagName === "INPUT" || tgt.tagName === "TEXTAREA") return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "z") { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
      if (mod && e.key.toLowerCase() === "y") { e.preventDefault(); redo(); return; }
      if (mod && e.key.toLowerCase() === "d") { e.preventDefault(); duplicateSelected(); return; }
      if (mod && e.key.toLowerCase() === "c") { e.preventDefault(); copySelected(); return; }
      if (mod && e.key.toLowerCase() === "x") { e.preventDefault(); cutSelected(); return; }
      if (mod && e.key.toLowerCase() === "v") { e.preventDefault(); pasteShapes(); return; }
      if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); deleteSelected(); return; }
      if (e.key === "Escape") { setSelectedId(null); scheduleRender(); return; }
      if (e.key.startsWith("Arrow") && selectedRef.current) {
        e.preventDefault();
        const step = e.shiftKey ? (snap ? SNAP : 10) : 1;
        if (e.key === "ArrowLeft") nudgeSelected(-step, 0);
        else if (e.key === "ArrowRight") nudgeSelected(step, 0);
        else if (e.key === "ArrowUp") nudgeSelected(0, -step);
        else if (e.key === "ArrowDown") nudgeSelected(0, step);
        return;
      }
      const t = TOOLS.find((x) => x.key === e.key.toLowerCase());
      if (t && !mod) { setTool(t.tool); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, undo, redo, deleteSelected, duplicateSelected, nudgeSelected, copySelected, cutSelected, pasteShapes, scheduleRender, snap]);

  const selectedShape = scene.shapes.find((s) => s.id === selectedId);
  const menuShape = menu?.id ? scene.shapes.find((s) => s.id === menu.id) : undefined;
  const activeStroke = selectedShape?.stroke ?? stroke;
  const activeFill = selectedShape?.fill ?? fill;
  const activeWidth = selectedShape?.strokeWidth ?? strokeWidth;
  const activeFont = selectedShape?.fontSize ?? fontSize;
  const activeRot = selectedShape?.rot ?? rot;

  function applyStyle(patch: Partial<Pick<Shape, "stroke" | "fill" | "strokeWidth" | "fontSize" | "rot">>) {
    if (patch.stroke !== undefined) setStroke(patch.stroke);
    if (patch.fill !== undefined) setFill(patch.fill);
    if (patch.strokeWidth !== undefined) setStrokeWidth(patch.strokeWidth);
    if (patch.fontSize !== undefined) setFontSize(patch.fontSize);
    if (patch.rot !== undefined) setRot(patch.rot);
    const id = selectedRef.current;
    if (!id) return;
    const shapes = sceneRef.current.shapes.map((s) => (s.id === id ? { ...s, ...patch } : s));
    commit({ ...sceneRef.current, shapes });
  }

  function clearAll() {
    if (!sceneBounds(sceneRef.current)) return;
    commit({ ...sceneRef.current, shapes: [], backdrop: undefined });
    setSelectedId(null);
  }

  async function openFile(file: File) {
    const version = ++loadVersion.current;
    setOpening(true);
    try {
      const next = await openDrawingFile(file);
      if (version !== loadVersion.current) return;
      if (sceneBounds(sceneRef.current) && !window.confirm("打开新图会替换当前画布。可以撤销，原笔记中的画图会保留。继续吗？")) return;
      commitEditor();
      gestureRef.current = null;
      setSelectedId(null);
      setTool("select");
      setMenu(null);
      commit(next);
      fitView();
      toast.success(next.shapes.length ? "画图已打开，可继续编辑" : "已作为底图打开，可在上面继续绘制");
    } catch (error) {
      if (version === loadVersion.current) toast.error(error instanceof Error && !(error instanceof DOMException) ? error.message : "图片无法打开，请检查文件");
    } finally {
      if (version === loadVersion.current) setOpening(false);
    }
  }

  async function exportPng() {
    try {
      const blob = await (includeSource ? editablePng(sceneRef.current) : sceneToPngBlob(sceneRef.current));
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `画图-${Date.now()}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      toast.error(sceneBounds(sceneRef.current) ? "无法导出画图，请尝试减小尺寸" : "画布还是空的，先画点什么吧");
    }
  }

  async function saveToNote() {
    const sc = sceneRef.current;
    if (!sceneBounds(sc)) {
      toast.error("画布还是空的，先画点什么吧");
      return;
    }
    let targetNoteId = noteId;
    if (!targetNoteId) {
      if (!ui.activeBaseId) {
        toast.error("请先选择或新建一个知识库");
        return;
      }
      targetNoteId = createNote(ui.activeBaseId, ui.folderFilter, "画图");
    }
    try {
      const pngBlob = await sceneToPngBlob(sc);
      let pngId = sc.pngId;
      let attId = sceneAttIdRef.current;
      if (pngId && attId) {
        await updateAttachmentData(pngId, pngBlob);
        const jsonBlob = new Blob([serializeScene(sc)], { type: "application/json" });
        await updateAttachmentData(attId, jsonBlob);
        toast.success("画图已更新");
      } else {
        const sceneAtt = await saveAttachment(
          new Blob([serializeScene(sc)], { type: "application/json" }),
          "画图.json",
        );
        attId = sceneAtt.id;
        const pngAtt = await saveAttachment(pngBlob, "画图.png", { sceneId: attId });
        pngId = pngAtt.id;
        const finalScene: Scene = { ...sc, pngId };
        await updateAttachmentData(attId, new Blob([serializeScene(finalScene)], { type: "application/json" }));
        sceneRef.current = finalScene;
        const target = data.notes.find((n) => n.id === targetNoteId);
        const prevContent = target?.content ?? "";
        updateNote(targetNoteId, {
          content: `${prevContent.replace(/\s+$/, "")}\n\n![画图](attachment:${pngId})\n`,
        });
        toast.success("画图已插入笔记");
      }
      patchUi({ drawingOpen: false, drawingSceneId: null });
    } catch {
      toast.error("保存画图失败，请重试");
    }
  }

  const [panelOpen, setPanelOpen] = useState(false);

  if (!open) return null;

  const cursor = tool === "select" ? "default" : tool === "erase" ? (eraserMode === "partial" ? "none" : "pointer") : "crosshair";

  return (
    <div className="fixed inset-y-0 left-11 right-0 z-50 flex flex-col bg-background paper-grain md:left-(--side-left) md:right-(--ai-w)">
      <div className={cn("absolute top-2 z-10 flex flex-col items-center gap-1 rounded-lg border border-border bg-card/80 p-1 shadow-sm backdrop-blur transition-[right] duration-200", panelOpen ? "right-2 sm:right-[16.5rem]" : "right-2")}>
        <Button size="icon-sm" variant="ghost" onClick={() => patchUi({ drawingOpen: false, drawingSceneId: null })} aria-label="关闭画图" title="关闭画图"><XIcon /></Button>
        <Button size="icon-sm" variant={panelOpen ? "secondary" : "ghost"} onClick={() => setPanelOpen((v) => !v)} aria-label="设置" aria-pressed={panelOpen} title="样式设置"><SettingsIcon /></Button>
        <span className="h-px w-full bg-border" />
        <input ref={fileRef} type="file" hidden accept=".json,.png,.jpg,.jpeg,.webp" aria-label="选择画图文件"
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (file) void openFile(file);
          }} />
        <Button size="icon-sm" variant="outline" onClick={() => fileRef.current?.click()} disabled={opening}
          aria-label="打开" title="打开（墨知 JSON、PNG、JPG、WebP）"><FolderOpenIcon /></Button>
        {features.export && <Button size="icon-sm" variant="outline" onClick={exportPng} aria-label="导出 PNG"
          title={includeSource ? "导出 PNG（含可编辑画图数据）" : "导出 PNG（仅图片）"}><DownloadIcon /></Button>}
        <Button size="icon-sm" onClick={saveToNote} aria-label="插入到笔记" title="插入到笔记"><SaveIcon /></Button>
      </div>
      <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
        {/* tool rail + shape library */}
        <div className="flex shrink-0 flex-col border-b border-border bg-card/50 sm:w-28 sm:border-r sm:border-b-0">
          <div className="flex gap-1 overflow-x-auto p-2 pr-12 scrollbar-none sm:flex-col sm:items-center sm:overflow-visible sm:p-2 sm:pr-2">
            {TOOLS.filter((t) => RAIL_TOOLS.includes(t.tool)).map(({ tool: t, label, Icon }) => (
              <button
                key={t}
                title={label}
                aria-label={label}
                aria-pressed={tool === t}
                onClick={() => setTool(t)}
                className={cn(
                  "flex size-9 shrink-0 items-center justify-center rounded-md transition-colors",
                  tool === t ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-accent hover:text-foreground",
                )}
              >
                <Icon className="size-4" />
              </button>
            ))}
            <span className="mx-1 hidden h-px w-auto bg-border sm:my-1 sm:block sm:w-full" />
            <button title="撤销 (Ctrl+Z)" aria-label="撤销" onClick={undo} disabled={!pastRef.current.length} className="flex size-9 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent disabled:opacity-30"><Undo2Icon className="size-4" /></button>
            <button title="重做 (Ctrl+Shift+Z)" aria-label="重做" onClick={redo} disabled={!futureRef.current.length} className="flex size-9 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent disabled:opacity-30"><Redo2Icon className="size-4" /></button>
            <button title="清空画布" aria-label="清空画布" onClick={clearAll} className="flex size-9 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent"><Trash2Icon className="size-4" /></button>
          </div>
          {tool === "erase" && (
            <div className="space-y-2 border-t border-border p-2">
              <div className="text-center text-[10px] font-semibold tracking-widest text-muted-foreground">橡皮擦</div>
              <div className="flex flex-col gap-1">
                <button
                  type="button"
                  aria-label="局部擦除"
                  aria-pressed={eraserMode === "partial"}
                  onClick={() => setEraserMode("partial")}
                  className={cn(
                    "rounded-md px-2 py-1.5 text-left text-[11px] leading-snug transition-colors",
                    eraserMode === "partial" ? "bg-primary text-primary-foreground" : "bg-accent/60 text-muted-foreground hover:bg-accent hover:text-foreground",
                  )}
                >
                  局部擦除
                  <span className="mt-0.5 block text-[10px] opacity-80">只擦掉画笔经过的部分</span>
                </button>
                <button
                  type="button"
                  aria-label="整条删除"
                  aria-pressed={eraserMode === "whole"}
                  onClick={() => setEraserMode("whole")}
                  className={cn(
                    "rounded-md px-2 py-1.5 text-left text-[11px] leading-snug transition-colors",
                    eraserMode === "whole" ? "bg-primary text-primary-foreground" : "bg-accent/60 text-muted-foreground hover:bg-accent hover:text-foreground",
                  )}
                >
                  整条删除
                  <span className="mt-0.5 block text-[10px] opacity-80">点击或划过整条图形</span>
                </button>
              </div>
              {eraserMode === "partial" && (
                <div>
                  <div className="mb-1 text-[10px] text-muted-foreground">擦除半径</div>
                  <div className="flex gap-1">
                    {([
                      ["sm", "小"],
                      ["md", "中"],
                      ["lg", "大"],
                    ] as const).map(([size, label]) => (
                      <button
                        key={size}
                        type="button"
                        aria-label={"擦除半径" + label}
                        aria-pressed={eraserSize === size}
                        onClick={() => setEraserSize(size)}
                        className={cn(
                          "flex-1 rounded-md py-1 text-[11px] transition-colors",
                          eraserSize === size ? "bg-secondary text-secondary-foreground" : "text-muted-foreground hover:bg-accent",
                        )}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {eraserMode === "partial" && (
                <p className="text-[10px] leading-relaxed text-muted-foreground">几何图形请用「整条删除」。局部擦除只作用于画笔笔迹。</p>
              )}
            </div>
          )}
          <div className="min-h-0 flex-1 overflow-x-auto border-t border-border p-2 pr-12 scrollbar-none sm:overflow-x-visible sm:overflow-y-auto sm:p-2 sm:pr-2 sm:scrollbar-thin">
            <div className="mb-1.5 hidden text-center text-[10px] font-semibold tracking-widest text-muted-foreground sm:block">图形库</div>
            <div className="flex gap-1 sm:grid sm:grid-cols-2">
              {LIB_ITEMS.map(({ type, label }) => (
                <button
                  key={type}
                  title={`${label}：拖到画布放置，或点击后在画布绘制`}
                  aria-label={label}
                  onPointerDown={(e) => onLibPointerDown(e, type)}
                  className={cn(
                    "flex shrink-0 cursor-grab touch-none items-center justify-center rounded-md border border-transparent py-0.5 hover:border-border hover:bg-accent active:cursor-grabbing",
                    tool === type && "border-primary/40 bg-accent",
                  )}
                >
                  <LibPreview type={type} />
                </button>
              ))}
            </div>
            <p className="mt-2 hidden text-[10px] leading-relaxed text-muted-foreground sm:block">拖到画布放置，或点击后在画布绘制</p>
          </div>
        </div>

        {/* canvas */}
        <div ref={wrapRef} className="relative min-h-[42vh] flex-1 overflow-hidden sm:min-h-0">
          <canvas
            ref={canvasRef}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onContextMenu={onContextMenu}
            onDoubleClick={onDoubleClick}
            onWheel={onWheel}
            style={{ cursor, touchAction: "none" }}
            className="block"
          />
          <div className="pointer-events-none absolute left-2 top-2 max-w-[50%] truncate rounded-md bg-card/80 px-2 py-1 text-[11px] text-muted-foreground backdrop-blur">
            {note ? `插入到「${note.title || "未命名笔记"}」` : "流程图 · 示意图 · 自由绘制"}
          </div>
          {edit && (
            <textarea
              key={edit.id}
              ref={editInputRef}
              defaultValue={edit.value}
              onInput={onEditInput}
              onBlur={() => commitEditor()}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); commitEditor(); }
                else if (e.key === "Escape") { e.preventDefault(); commitEditor(true); }
              }}
              aria-label="图形文字输入"
              style={{ position: "fixed", left: edit.sx, top: edit.sy, fontSize: Math.max(12, activeFont * viewRef.current.scale) }}
              className="z-10 h-[1.4em] w-0.5 resize-none overflow-hidden border-0 bg-transparent p-0 opacity-0 outline-none"
            />
          )}
          <div className="pointer-events-none absolute bottom-2 left-2 rounded-md bg-card/80 px-2 py-1 text-[11px] text-muted-foreground backdrop-blur">
            {scene.backdrop && "底图 · "}{scene.shapes.length} 个对象 · {Math.round(zoom * 100)}% · 滚轮缩放 · 空白处拖拽平移
          </div>
        </div>

        {/* properties */}
        {panelOpen && (
        <div className="flex max-h-[40vh] min-h-0 flex-col gap-4 overflow-y-auto border-t border-border bg-card/50 p-3 scrollbar-thin sm:max-h-none sm:w-64 sm:shrink-0 sm:border-l sm:border-t-0">
          <div className="text-xs font-semibold tracking-widest text-muted-foreground">样式</div>

          <div>
            <div className="mb-1.5 flex items-center justify-between text-xs text-muted-foreground"><span>线条颜色</span></div>
            <div className="flex flex-wrap items-center gap-1.5">
              {SWATCHES.map((c) => (
                <button key={c} onClick={() => applyStyle({ stroke: c })} aria-label={`线条颜色 ${c}`} className={cn("size-6 rounded-full border-2", activeStroke === c ? "border-foreground" : "border-border")} style={{ background: c }} />
              ))}
              <label className="relative flex size-6 cursor-pointer items-center justify-center overflow-hidden rounded-full border-2 border-border" title="自定义颜色">
                <span className="absolute inset-0" style={{ background: "conic-gradient(#bf3b2b,#c08a2e,#2f7d6e,#5b7db1,#9a6bb0,#bf3b2b)" }} />
                <input type="color" value={activeStroke} onChange={(e) => applyStyle({ stroke: e.target.value })} className="absolute inset-0 cursor-pointer opacity-0" />
              </label>
            </div>
          </div>

          <div>
            <div className="mb-1.5 text-xs text-muted-foreground">填充颜色</div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button onClick={() => applyStyle({ fill: TRANSPARENT })} aria-label="无填充" className={cn("flex size-6 items-center justify-center rounded-full border-2 text-[10px]", activeFill === TRANSPARENT ? "border-foreground" : "border-border")} style={{ background: "repeating-conic-gradient(#ddd 0% 25%, #fff 0% 50%) 50% / 8px 8px" }}>∅</button>
              {SWATCHES.map((c) => (
                <button key={c} onClick={() => applyStyle({ fill: c })} aria-label={`填充颜色 ${c}`} className={cn("size-6 rounded-full border-2", activeFill === c ? "border-foreground" : "border-border")} style={{ background: c }} />
              ))}
              <label className="relative flex size-6 cursor-pointer items-center justify-center overflow-hidden rounded-full border-2 border-border" title="自定义填充">
                <span className="absolute inset-0" style={{ background: "conic-gradient(#bf3b2b,#c08a2e,#2f7d6e,#5b7db1,#9a6bb0,#bf3b2b)" }} />
                <input type="color" value={activeFill === TRANSPARENT ? "#ffffff" : activeFill} onChange={(e) => applyStyle({ fill: e.target.value })} className="absolute inset-0 cursor-pointer opacity-0" />
              </label>
            </div>
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between text-xs text-muted-foreground"><span>线条粗细</span><span>{activeWidth}px</span></div>
            <Slider value={[activeWidth]} min={1} max={16} step={0.5} onValueChange={([v]) => applyStyle({ strokeWidth: v })} />
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between text-xs text-muted-foreground"><span>文字大小</span><span>{activeFont}px</span></div>
            <Slider value={[activeFont]} min={12} max={72} step={1} onValueChange={([v]) => applyStyle({ fontSize: v })} />
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between text-xs text-muted-foreground"><span>旋转</span><span>{Math.round(activeRot)}°</span></div>
            <Slider value={[activeRot]} min={-180} max={180} step={1} onValueChange={([v]) => applyStyle({ rot: v })} />
            <div className="mt-2 flex gap-1.5">
              <Button size="xs" variant="outline" title="逆时针旋转 90°" onClick={() => applyStyle({ rot: normRot(activeRot - 90) })}><RotateCcwIcon /> 90°</Button>
              <Button size="xs" variant="outline" title="顺时针旋转 90°" onClick={() => applyStyle({ rot: normRot(activeRot + 90) })}><RotateCwIcon /> 90°</Button>
              <Button size="xs" variant="outline" onClick={() => applyStyle({ rot: 0 })}>回正</Button>
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">也可选中图形后拖动顶部圆点自由旋转，按住 Shift 吸附 15°。</p>
          </div>

          <div className="text-xs font-semibold tracking-widest text-muted-foreground">视图</div>
          <div>
            <div className="mb-1 flex items-center justify-between text-xs text-muted-foreground"><span>缩放</span><span>{Math.round(zoom * 100)}%</span></div>
            <Slider value={[zoom]} min={0.2} max={4} step={0.05} onValueChange={([v]) => { viewRef.current = { ...viewRef.current, scale: v }; setZoom(v); scheduleRender(); }} />
            <div className="mt-2 flex gap-1.5">
              <Button size="xs" variant="outline" onClick={() => { const v = Math.max(0.2, viewRef.current.scale / 1.2); viewRef.current = { ...viewRef.current, scale: v }; setZoom(v); scheduleRender(); }}><ZoomOutIcon /> 缩小</Button>
              <Button size="xs" variant="outline" onClick={() => { const v = Math.min(4, viewRef.current.scale * 1.2); viewRef.current = { ...viewRef.current, scale: v }; setZoom(v); scheduleRender(); }}><ZoomInIcon /> 放大</Button>
              <Button size="xs" variant="outline" onClick={fitView}><Maximize2Icon /> 适配</Button>
            </div>
          </div>

          <label className="flex items-center justify-between text-sm">
            <span className="flex items-center gap-2 text-muted-foreground"><Grid3x3Icon className="size-4" /> 网格</span>
            <Switch checked={grid} onCheckedChange={(v) => { setGrid(v); scheduleRender(); }} />
          </label>
          <div>
            <label className="flex items-center justify-between text-sm">
              <span className="flex items-center gap-2 text-muted-foreground"><MagnetIcon className="size-4" /> 对齐吸附</span>
              <Switch checked={snap} onCheckedChange={setSnap} />
            </label>
            <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
              拖动时自动对齐其他图形的边缘与中心，显示蓝色参考线；未命中时吸附 10px 网格。按住 Alt 临时关闭。
            </p>
          </div>

          {features.export && <div>
            <label className="flex items-center justify-between text-sm">
              PNG 保留可编辑图形
              <Switch checked={includeSource} onCheckedChange={setIncludeSource} />
            </label>
            <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
              开启后会保留原始底图、文字和被遮挡的图形。只分享可见画面时，请关闭此项。
            </p>
          </div>}

          <p className="mt-auto text-[11px] leading-relaxed text-muted-foreground">
            从左侧图形库拖到画布放置；单击图形直接在中间输入文字（Enter 完成，Shift+Enter 换行，Esc 取消）；拖四角缩放，拖顶部圆点旋转（Shift 吸附 15°），箭头/直线拖端点；右键图形打开菜单（删除 / 剪切 / 复制 / 粘贴 / 复制为图像 / SVG / 锁定）；双击空白处添加独立文字；Ctrl+C/X/V 复制剪切粘贴，Ctrl+D 副本，方向键微调，Delete 删除，Ctrl+Z 撤销。
          </p>
        </div>
        )}
      </div>

      {menu && (
        <div
          ref={menuRef}
          role="menu"
          aria-label="图形菜单"
          className="fixed z-[70] w-52 rounded-lg border border-border bg-popover py-1 shadow-xl"
          style={{ left: menu.x, top: menu.y }}
          onContextMenu={(e) => e.preventDefault()}
        >
          {menu.id ? (
            <>
              <MenuItem danger icon={Trash2Icon} label="删除" disabled={menuShape?.locked} onClick={() => { deleteSelected(); setMenu(null); }} />
              <div className="my-1 h-px bg-border" />
              <MenuItem icon={ScissorsIcon} label="剪切" disabled={menuShape?.locked} onClick={() => { cutSelected(); setMenu(null); }} />
              <MenuItem icon={CopyIcon} label="复制" onClick={() => { copySelected(); setMenu(null); }} />
              <MenuItem icon={ImageIcon} label="复制为图像" onClick={() => { void copyAsImage(); setMenu(null); }} />
              <MenuItem icon={FileCodeIcon} label="复制为 SVG" onClick={() => { void copyAsSvg(); setMenu(null); }} />
              <div className="my-1 h-px bg-border" />
              <MenuItem icon={CopyPlusIcon} label="创建副本" onClick={() => { duplicateSelected(); setMenu(null); }} />
              <MenuItem icon={menuShape?.locked ? UnlockIcon : LockIcon} label={menuShape?.locked ? "解锁" : "锁定"} onClick={() => { toggleLock(menu.id!); setMenu(null); }} />
              <div className="my-1 h-px bg-border" />
              <MenuItem icon={ClipboardPasteIcon} label="粘贴" disabled={!clipboardRef.current?.length} onClick={() => { pasteShapes(toWorld(menu.x, menu.y)); setMenu(null); }} />
            </>
          ) : (
            <>
              <MenuItem icon={ClipboardPasteIcon} label="粘贴" disabled={!clipboardRef.current?.length} onClick={() => { pasteShapes(toWorld(menu.x, menu.y)); setMenu(null); }} />
              <MenuItem danger icon={Trash2Icon} label="清空画布" onClick={() => { clearAll(); setMenu(null); }} />
            </>
          )}
        </div>
      )}

      {libDrag && (
        <div className="pointer-events-none fixed z-[60]" style={{ left: libDrag.x - 20, top: libDrag.y - 14 }}>
          <div className="scale-150 opacity-80"><LibPreview type={libDrag.type} /></div>
        </div>
      )}
    </div>
  );
}