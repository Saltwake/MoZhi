export type ShapeType =
  | "rect" | "rounded" | "square" | "ellipse" | "circle" | "diamond" | "triangle" | "parallelogram"
  | "hexagon" | "cylinder" | "cube" | "cuboid" | "cone" | "star" | "cloud"
  | "arrow" | "doubleArrow" | "line" | "dashed" | "dashedArrow" | "dashedDoubleArrow" | "pen" | "text";

export const BOX_TYPES: readonly ShapeType[] = [
  "rect", "rounded", "square", "ellipse", "circle", "diamond", "triangle",
  "parallelogram", "hexagon", "cylinder", "cube", "cuboid", "cone", "star", "cloud",
];

export function isBoxType(t: ShapeType): boolean {
  return BOX_TYPES.includes(t);
}

export function isLineType(t: ShapeType): boolean {
  return t === "line" || t === "arrow" || t === "dashed" || t === "doubleArrow" || t === "dashedArrow" || t === "dashedDoubleArrow";
}

export function isDashedLine(t: ShapeType): boolean {
  return t === "dashed" || t === "dashedArrow" || t === "dashedDoubleArrow";
}

export function hasEndHead(t: ShapeType): boolean {
  return t === "arrow" || t === "doubleArrow" || t === "dashedArrow" || t === "dashedDoubleArrow";
}

export function hasBothHeads(t: ShapeType): boolean {
  return t === "doubleArrow" || t === "dashedDoubleArrow";
}

/** Shapes whose width and height stay equal while drawing / resizing. */
export function isAspectLocked(t: ShapeType): boolean {
  return t === "square" || t === "circle" || t === "cube";
}

export type Point = { x: number; y: number };

export type Shape = {
  id: string;
  type: ShapeType;
  x: number;
  y: number;
  x2?: number;
  y2?: number;
  w?: number;
  h?: number;
  points?: Point[];
  text?: string;
  textColor?: string;
  stroke: string;
  fill: string;
  strokeWidth: number;
  fontSize?: number;
  /** Rotation in degrees around the shape's local-bounds center. */
  rot?: number;
  locked?: boolean;
};

export type Scene = {
  shapes: Shape[];
  background: string;
  /** Set after first save: the PNG attachment this scene renders into. */
  pngId?: string;
  backdrop?: { url: string; width: number; height: number };
};

export const TRANSPARENT = "transparent";

export function emptyScene(): Scene {
  return { shapes: [], background: "#fffdf8" };
}

let shapeCounter = 0;
export function shapeId(): string {
  shapeCounter += 1;
  return `s${Date.now().toString(36)}_${shapeCounter}`;
}

export function cloneScene(s: Scene): Scene {
  return { ...s, shapes: structuredClone(s.shapes) };
}

export function rotatePoint(p: Point, c: Point, deg: number): Point {
  if (!deg) return p;
  const r = (deg * Math.PI) / 180;
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  const dx = p.x - c.x;
  const dy = p.y - c.y;
  return { x: c.x + dx * cos - dy * sin, y: c.y + dx * sin + dy * cos };
}

function applyStroke(ctx: CanvasRenderingContext2D, s: Shape) {
  ctx.strokeStyle = s.stroke;
  ctx.lineWidth = s.strokeWidth;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
}

function fillIf(ctx: CanvasRenderingContext2D, s: Shape) {
  if (s.fill && s.fill !== TRANSPARENT) {
    ctx.fillStyle = s.fill;
    ctx.fill();
  }
}

function drawArrowHead(ctx: CanvasRenderingContext2D, from: Point, to: Point, size: number) {
  const ang = Math.atan2(to.y - from.y, to.x - from.x);
  const a = Math.PI / 7;
  ctx.beginPath();
  ctx.moveTo(to.x, to.y);
  ctx.lineTo(to.x - size * Math.cos(ang - a), to.y - size * Math.sin(ang - a));
  ctx.moveTo(to.x, to.y);
  ctx.lineTo(to.x - size * Math.cos(ang + a), to.y - size * Math.sin(ang + a));
  ctx.stroke();
}

// A centered rectangle inside the outline, excluding sloping sides and 3D faces.
function labelArea(s: Shape) {
  const w = Math.abs(s.w ?? 0), h = Math.abs(s.h ?? 0);
  switch (s.type) {
    case "circle": case "ellipse": return [w * .7, h * .7];
    case "diamond": return [w * .5, h * .5];
    case "triangle": return [w * .5, h * .46];
    case "parallelogram": return [w * .6, h];
    case "hexagon": return [w * .65, h * .7];
    case "star": return [w * .29, h * .29];
    case "cloud": return [w * .54, h * .48];
    case "cylinder": return [w, h - 3 * cylinderRy(s)];
    case "cone": return [w * .42, (h - 2 * coneRy(s)) * .45];
    case "cube": case "cuboid": return [w - cubeDepth(s), h - cubeDepth(s)];
    default: return [w, h];
  }
}

export const LABEL_FONT = '"Songti SC", "Noto Serif SC", "Microsoft YaHei", serif';
let measurement: CanvasRenderingContext2D | undefined;
const labelCache = new WeakMap<Shape, ReturnType<typeof fitLabel>>();

/** Keep soft wraps out of the stored text. Offsets match textarea.selectionStart. */
export function layoutLabel(s: Shape) {
  const cached = labelCache.get(s);
  if (cached) return cached;
  const layout = fitLabel(s);
  labelCache.set(s, layout);
  return layout;
}

function fitLabel(s: Shape) {
  const text = s.text ?? "";
  const requested = s.fontSize ?? 16;
  const anchor = labelAnchor(s);
  const boxed = isBoxType(s.type);
  const [w, h] = labelArea(s);
  const pad = Math.min(12 + s.strokeWidth, Math.min(w, h) * .2);
  const width = Math.max(1, w - pad), height = Math.max(1, h - pad);
  const ctx = measurement ??= document.createElement("canvas").getContext("2d")!;
  // Measure once in em units so fitting the height doesn't remeasure every glyph.
  ctx.font = `100px ${LABEL_FONT}`;
  const widths = new Map<string, number>();
  const glyphs = Array.from(text, char => {
    if (!widths.has(char)) widths.set(char, !boxed || char === "\n" ? 0 : ctx.measureText(char).width / 100);
    return { char, em: widths.get(char)! };
  });
  function wrap(fs: number) {
    const lines: { text: string; start: number }[] = [];
    let start = 0, offset = 0, used = 0;
    for (const { char, em } of glyphs) {
      if (char === "\n" || (used > 0 && (used + em) * fs > width)) {
        lines.push({ text: text.slice(start, offset), start });
        start = offset + (char === "\n" ? 1 : 0);
        used = 0;
      }
      if (char !== "\n") used += em;
      offset += char.length;
    }
    lines.push({ text: text.slice(start), start });
    return lines;
  }
  let fs = boxed ? Math.min(requested, width / Math.max(1, ...widths.values()), height / 1.3) : requested;
  let lines = wrap(fs);
  if (boxed && lines.length * fs * 1.3 > height) {
    let low = height / (lines.length * 1.3), high = fs;
    for (let i = 0; i < 12; i++) {
      const mid = (low + high) / 2;
      if (wrap(mid).length * mid * 1.3 <= height) low = mid;
      else high = mid;
    }
    fs = low;
    lines = wrap(fs);
  }
  return { fs, lines, x: anchor.x, y: anchor.y - (lines.length - 1) * fs * .65 };
}

function drawLabel(ctx: CanvasRenderingContext2D, s: Shape) {
  if (!s.text) return;
  const { fs, lines, x, y } = layoutLabel(s);
  ctx.fillStyle = s.textColor ?? s.stroke;
  ctx.font = `${fs}px ${LABEL_FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  lines.forEach((ln, i) => ctx.fillText(ln.text, x, y + i * fs * 1.3));
}

function polyPoints(s: Shape): Point[] | null {
  const x = s.x, y = s.y, w = s.w ?? 0, h = s.h ?? 0;
  switch (s.type) {
    case "diamond":
      return [{ x: x + w / 2, y }, { x: x + w, y: y + h / 2 }, { x: x + w / 2, y: y + h }, { x, y: y + h / 2 }];
    case "triangle":
      return [{ x: x + w / 2, y }, { x: x + w, y: y + h }, { x, y: y + h }];
    case "parallelogram":
      return [{ x: x + w * 0.2, y }, { x: x + w, y }, { x: x + w * 0.8, y: y + h }, { x, y: y + h }];
    case "hexagon":
      return [{ x: x + w * 0.25, y }, { x: x + w * 0.75, y }, { x: x + w, y: y + h / 2 }, { x: x + w * 0.75, y: y + h }, { x: x + w * 0.25, y: y + h }, { x, y: y + h / 2 }];
    case "star": {
      const cx = x + w / 2, cy = y + h / 2, rx = w / 2, ry = h / 2;
      const pts: Point[] = [];
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const r = i % 2 === 0 ? 1 : 0.42;
        pts.push({ x: cx + Math.cos(a) * rx * r, y: cy + Math.sin(a) * ry * r });
      }
      return pts;
    }
    default:
      return null;
  }
}

function tracePoly(ctx: CanvasRenderingContext2D, pts: Point[]) {
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath();
}

function cylinderRy(s: Shape): number {
  return Math.max(4, Math.min((s.h ?? 0) * 0.18, 20));
}

function traceCylinder(ctx: CanvasRenderingContext2D, s: Shape) {
  const x = s.x, y = s.y, w = s.w ?? 0, h = s.h ?? 0;
  const ry = cylinderRy(s);
  const cx = x + w / 2;
  ctx.beginPath();
  ctx.moveTo(x, y + ry);
  ctx.lineTo(x, y + h - ry);
  ctx.ellipse(cx, y + h - ry, w / 2, ry, 0, Math.PI, 0, true);
  ctx.lineTo(x + w, y + ry);
  ctx.ellipse(cx, y + ry, w / 2, ry, 0, 0, Math.PI, true);
  ctx.closePath();
}

function cubeDepth(s: Shape): number {
  return Math.min(Math.abs(s.w ?? 0), Math.abs(s.h ?? 0)) * 0.3;
}

function drawCube(ctx: CanvasRenderingContext2D, s: Shape) {
  const x = s.x, y = s.y, w = s.w ?? 0, h = s.h ?? 0;
  const d = cubeDepth(s);
  ctx.beginPath();
  ctx.moveTo(x, y + d);
  ctx.lineTo(x + d, y);
  ctx.lineTo(x + w, y);
  ctx.lineTo(x + w, y + h - d);
  ctx.lineTo(x + w - d, y + h);
  ctx.lineTo(x, y + h);
  ctx.closePath();
  fillIf(ctx, s);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x, y + d);
  ctx.lineTo(x + w - d, y + d);
  ctx.lineTo(x + w - d, y + h);
  ctx.moveTo(x + w - d, y + d);
  ctx.lineTo(x + w, y);
  ctx.stroke();
}

function coneRy(s: Shape): number {
  return Math.max(4, Math.min((s.h ?? 0) * 0.18, 20));
}

function drawCone(ctx: CanvasRenderingContext2D, s: Shape) {
  const x = s.x, y = s.y, w = s.w ?? 0, h = s.h ?? 0;
  const ry = coneRy(s);
  const cx = x + w / 2;
  const by = y + h - ry;
  ctx.beginPath();
  ctx.moveTo(cx, y);
  ctx.lineTo(x, by);
  ctx.ellipse(cx, by, w / 2, ry, 0, Math.PI, 0, true);
  ctx.closePath();
  fillIf(ctx, s);
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(cx, by, w / 2, ry, 0, 0, Math.PI * 2);
  ctx.stroke();
}

function cloudBeziers(s: Shape): number[][] {
  const x = s.x, y = s.y, w = s.w ?? 0, h = s.h ?? 0;
  return [
    [x + 0.25 * w, y + 0.78 * h],
    [x + 0.03 * w, y + 0.78 * h, x, y + 0.45 * h, x + 0.2 * w, y + 0.42 * h],
    [x + 0.22 * w, y + 0.12 * h, x + 0.48 * w, y + 0.08 * h, x + 0.55 * w, y + 0.28 * h],
    [x + 0.68 * w, y + 0.02 * h, x + 0.95 * w, y + 0.18 * h, x + 0.86 * w, y + 0.45 * h],
    [x + w, y + 0.5 * h, x + 0.99 * w, y + 0.78 * h, x + 0.78 * w, y + 0.78 * h],
  ];
}

function traceCloud(ctx: CanvasRenderingContext2D, s: Shape) {
  const b = cloudBeziers(s);
  ctx.beginPath();
  ctx.moveTo(b[0][0], b[0][1]);
  for (let i = 1; i < b.length; i++) ctx.bezierCurveTo(b[i][0], b[i][1], b[i][2], b[i][3], b[i][4], b[i][5]);
  ctx.closePath();
}

function drawLineShape(ctx: CanvasRenderingContext2D, s: Shape) {
  const to = { x: s.x2 ?? s.x, y: s.y2 ?? s.y };
  if (isDashedLine(s.type)) ctx.setLineDash([Math.max(8, s.strokeWidth * 4), Math.max(6, s.strokeWidth * 3)]);
  ctx.beginPath();
  ctx.moveTo(s.x, s.y);
  ctx.lineTo(to.x, to.y);
  ctx.stroke();
  ctx.setLineDash([]);
  const size = Math.max(10, s.strokeWidth * 4);
  if (hasEndHead(s.type)) drawArrowHead(ctx, { x: s.x, y: s.y }, to, size);
  if (hasBothHeads(s.type)) drawArrowHead(ctx, to, { x: s.x, y: s.y }, size);
}

function drawShapeBody(ctx: CanvasRenderingContext2D, s: Shape, extraWidth = 0) {
  applyStroke(ctx, s);
  ctx.lineWidth += extraWidth;
  const w = s.w ?? 0;
  const h = s.h ?? 0;
  if (s.type === "rect" || s.type === "rounded" || s.type === "square") {
    const r = s.type === "rounded" ? Math.min(12, Math.abs(w) / 2, Math.abs(h) / 2) : 0;
    ctx.beginPath();
    if (r > 0 && typeof ctx.roundRect === "function") ctx.roundRect(s.x, s.y, w, h, r);
    else ctx.rect(s.x, s.y, w, h);
    fillIf(ctx, s);
    ctx.stroke();
  } else if (s.type === "ellipse" || s.type === "circle") {
    ctx.beginPath();
    ctx.ellipse(s.x + w / 2, s.y + h / 2, Math.abs(w / 2), Math.abs(h / 2), 0, 0, Math.PI * 2);
    fillIf(ctx, s);
    ctx.stroke();
  } else if (polyPoints(s)) {
    tracePoly(ctx, polyPoints(s)!);
    fillIf(ctx, s);
    ctx.stroke();
  } else if (s.type === "cylinder") {
    const ry = cylinderRy(s);
    traceCylinder(ctx, s);
    fillIf(ctx, s);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(s.x + w / 2, s.y + ry, w / 2, ry, 0, 0, Math.PI * 2);
    ctx.stroke();
  } else if (s.type === "cube" || s.type === "cuboid") {
    drawCube(ctx, s);
  } else if (s.type === "cone") {
    drawCone(ctx, s);
  } else if (s.type === "cloud") {
    traceCloud(ctx, s);
    fillIf(ctx, s);
    ctx.stroke();
  } else if (isLineType(s.type)) {
    drawLineShape(ctx, s);
  } else if (s.type === "pen") {
    const pts = s.points ?? [];
    if (pts.length >= 2) {
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.stroke();
    }
  } else if (s.type === "text") {
    const fs = s.fontSize ?? 20;
    ctx.fillStyle = s.textColor ?? s.stroke;
    ctx.font = `${fs}px "Songti SC", "Noto Serif SC", "Microsoft YaHei", serif`;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    const lines = (s.text ?? "").split("\n");
    lines.forEach((ln, i) => ctx.fillText(ln, s.x, s.y + i * fs * 1.3));
  }
  if (s.type !== "text") drawLabel(ctx, s);
}

/** Editor overlay in the object's local frame. Keep arrowheads and dashes at their original size. */
export function drawSelectionHighlight(ctx: CanvasRenderingContext2D, s: Shape, unit: number) {
  ctx.save();
  if (s.type === "text") {
    const fs = s.fontSize ?? 20;
    ctx.font = `${fs}px ${LABEL_FONT}`;
    ctx.fillStyle = "rgba(239, 90, 51, 0.16)";
    (s.text ?? "").split("\n").forEach((line, i) => {
      const width = ctx.measureText(line).width;
      ctx.fillRect(s.x - 3 * unit, s.y + i * fs * 1.3, width + 6 * unit, fs * 1.25);
    });
  } else {
    drawShapeBody(ctx, { ...s, stroke: "rgba(239, 90, 51, 0.34)", fill: TRANSPARENT, text: undefined }, 7 * unit);
  }
  ctx.restore();
}

export function drawShape(ctx: CanvasRenderingContext2D, s: Shape) {
  const rot = s.rot ?? 0;
  if (rot) {
    const c = shapeCenter(s);
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.rotate((rot * Math.PI) / 180);
    ctx.translate(-c.x, -c.y);
    drawShapeBody(ctx, s);
    ctx.restore();
  } else {
    drawShapeBody(ctx, s);
  }
}

const images = new WeakMap<NonNullable<Scene["backdrop"]>, HTMLImageElement>();
export async function prepareBackdrop(scene: Scene) {
  const layer = scene.backdrop;
  if (!layer || images.has(layer)) return;
  if (!/^data:image\/(png|jpeg|webp);base64,/.test(layer.url)) throw new Error("无效的底图");
  const image = new Image();
  image.src = layer.url;
  await image.decode();
  if (image.naturalWidth * image.naturalHeight > 32000000) throw new Error("图片过大，请先缩小尺寸");
  layer.width = image.naturalWidth;
  layer.height = image.naturalHeight;
  images.set(layer, image);
}

export function drawScene(ctx: CanvasRenderingContext2D, scene: Scene) {
  if (scene.backdrop) {
    const image = images.get(scene.backdrop);
    if (image) ctx.drawImage(image, 0, 0);
  }
  for (const s of scene.shapes) drawShape(ctx, s);
}

/** Axis-aligned bounds in the shape's own (unrotated) frame. */
export function localBounds(s: Shape): { x: number; y: number; w: number; h: number } {
  if (isLineType(s.type)) {
    const x2 = s.x2 ?? s.x;
    const y2 = s.y2 ?? s.y;
    return { x: Math.min(s.x, x2), y: Math.min(s.y, y2), w: Math.abs(x2 - s.x), h: Math.abs(y2 - s.y) };
  }
  if (s.type === "pen") {
    const pts = s.points ?? [];
    if (!pts.length) return { x: s.x, y: s.y, w: 0, h: 0 };
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    const minX = Math.min(...xs);
    const minY = Math.min(...ys);
    return { x: minX, y: minY, w: Math.max(...xs) - minX, h: Math.max(...ys) - minY };
  }
  if (s.type === "text") {
    const fs = s.fontSize ?? 20;
    const lines = (s.text ?? "").split("\n");
    const maxLen = Math.max(1, ...lines.map((l) => l.length));
    return { x: s.x, y: s.y, w: maxLen * fs * 0.62, h: lines.length * fs * 1.3 };
  }
  const w = s.w ?? 0;
  const h = s.h ?? 0;
  return { x: Math.min(s.x, s.x + w), y: Math.min(s.y, s.y + h), w: Math.abs(w), h: Math.abs(h) };
}

export function shapeCenter(s: Shape): Point {
  const b = localBounds(s);
  return { x: b.x + b.w / 2, y: b.y + b.h / 2 };
}

/** Where drawLabel places this shape's text, in the unrotated frame. */
export function labelAnchor(s: Shape): Point {
  if (s.type === "cylinder") return { x: s.x + (s.w ?? 0) / 2, y: s.y + (s.h ?? 0) / 2 + cylinderRy(s) / 2 };
  if (s.type === "triangle") return { x: s.x + (s.w ?? 0) / 2, y: s.y + (s.h ?? 0) * .73 };
  if (s.type === "cone") return { x: s.x + (s.w ?? 0) / 2, y: s.y + ((s.h ?? 0) - 2 * coneRy(s)) * .72 };
  if (s.type === "cube" || s.type === "cuboid") {
    const d = cubeDepth(s);
    return { x: s.x + ((s.w ?? 0) - d) / 2, y: s.y + d + ((s.h ?? 0) - d) / 2 };
  }
  if (isLineType(s.type)) return { x: (s.x + (s.x2 ?? s.x)) / 2, y: (s.y + (s.y2 ?? s.y)) / 2 };
  return shapeCenter(s);
}

/** World-space AABB including rotation — used for guides, fit-view and export cropping. */
export function shapeBounds(s: Shape): { x: number; y: number; w: number; h: number } {
  const b = localBounds(s);
  const rot = s.rot ?? 0;
  if (!rot) return b;
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h / 2;
  const r = (rot * Math.PI) / 180;
  const cos = Math.abs(Math.cos(r));
  const sin = Math.abs(Math.sin(r));
  const ex = (b.w / 2) * cos + (b.h / 2) * sin;
  const ey = (b.w / 2) * sin + (b.h / 2) * cos;
  return { x: cx - ex, y: cy - ey, w: ex * 2, h: ey * 2 };
}

export function sceneBounds(scene: Scene): { x: number; y: number; w: number; h: number } | null {
  const bg = scene.backdrop;
  if (!scene.shapes.length && !bg) return null;
  let minX = bg ? 0 : Infinity, minY = minX;
  let maxX = bg?.width ?? -Infinity, maxY = bg?.height ?? -Infinity;
  for (const s of scene.shapes) {
    const b = shapeBounds(s);
    minX = Math.min(minX, b.x);
    minY = Math.min(minY, b.y);
    maxX = Math.max(maxX, b.x + b.w);
    maxY = Math.max(maxY, b.y + b.h);
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

export function hitTest(s: Shape, p: Point, tol: number): boolean {
  const rot = s.rot ?? 0;
  if (rot) p = rotatePoint(p, shapeCenter(s), -rot);
  const b = localBounds(s);
  if (isLineType(s.type) || s.type === "pen") {
    const pts = s.type === "pen"
      ? (s.points ?? [])
      : [{ x: s.x, y: s.y }, { x: s.x2 ?? s.x, y: s.y2 ?? s.y }];
    for (let i = 0; i < pts.length - 1; i++) {
      if (distToSegment(p, pts[i], pts[i + 1]) <= tol + s.strokeWidth) return true;
    }
    return false;
  }
  return p.x >= b.x - tol && p.x <= b.x + b.w + tol && p.y >= b.y - tol && p.y <= b.y + b.h + tol;
}

/** Clip each ink segment against the round eraser swept from start to end. */
export function erasePen(s: Shape, start: Point, end: Point, radius: number): Shape[] {
  if (s.type !== "pen" || s.locked || !s.points?.length) return [s];
  const r = radius + s.strokeWidth / 2;
  const center = s.rot ? shapeCenter(s) : null;
  const points = center ? s.points.map(p => rotatePoint(p, center, s.rot!)) : s.points;
  const dx = end.x - start.x, dy = end.y - start.y;
  const length = Math.hypot(dx, dy);
  const ux = length ? dx / length : 1, uy = length ? dy / length : 0;
  const minX = Math.min(start.x, end.x) - r, maxX = Math.max(start.x, end.x) + r;
  const minY = Math.min(start.y, end.y) - r, maxY = Math.max(start.y, end.y) + r;
  const pieces: Point[][] = [];
  let piece = [points[0]];
  let changed = false;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    if (Math.max(a.x, b.x) < minX || Math.min(a.x, b.x) > maxX ||
        Math.max(a.y, b.y) < minY || Math.min(a.y, b.y) > maxY) {
      piece.push(b);
      continue;
    }
    const vx = b.x - a.x, vy = b.y - a.y;
    const len2 = vx * vx + vy * vy;
    if (!len2) continue;
    // The swept area is convex. Combine the intervals for both end caps
    // and the rectangle between them in segment coordinates (0..1).
    let lo = 1, hi = 0;
    const include = (left: number, right: number) => {
      if (right <= left || right <= 0 || left >= 1) return;
      lo = Math.min(lo, Math.max(0, left));
      hi = Math.max(hi, Math.min(1, right));
    };
    const cap = (c: Point) => {
      const x = c.x - a.x, y = c.y - a.y;
      const d = r * r * len2 - (x * vy - y * vx) ** 2;
      if (d <= 0) return;
      const t = (x * vx + y * vy) / len2;
      const half = Math.sqrt(d) / len2;
      include(t - half, t + half);
    };
    cap(start);
    if (length) {
      cap(end);
      let left = 0, right = 1;
      const clip = (origin: number, delta: number, min: number, max: number) => {
        if (!delta) {
          if (origin < min || origin > max) right = -1;
          return;
        }
        const t1 = (min - origin) / delta, t2 = (max - origin) / delta;
        left = Math.max(left, Math.min(t1, t2));
        right = Math.min(right, Math.max(t1, t2));
      };
      const x = a.x - start.x, y = a.y - start.y;
      clip(x * ux + y * uy, vx * ux + vy * uy, 0, length);
      clip(y * ux - x * uy, vy * ux - vx * uy, -r, r);
      include(left, right);
    }
    if (hi - lo < 1e-9) {
      piece.push(b);
      continue;
    }
    changed = true;
    const at = (t: number) => ({ x: a.x + t * vx, y: a.y + t * vy });
    if (lo > 0) piece.push(at(lo));
    if (piece.length > 1) pieces.push(piece);
    piece = hi < 1 ? [at(hi), b] : [b];
  }
  if (!changed) return [s];
  if (piece.length > 1) pieces.push(piece);
  return pieces.map((points, i) => ({
    ...s, id: i ? shapeId() : s.id, text: i ? undefined : s.text,
    x: points[0].x, y: points[0].y, points, rot: 0,
  }));
}

function distToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** Render the scene to a tightly-cropped PNG data URL. */
export function sceneToPngBlob(scene: Scene, scale = 2): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const b = sceneBounds(scene);
    if (!b) {
      reject(new Error("empty scene"));
      return;
    }
    const pad = 24;
    const w = Math.max(1, Math.ceil(b.w + pad * 2));
    const h = Math.max(1, Math.ceil(b.h + pad * 2));
    const canvas = document.createElement("canvas");
    scale = Math.min(scale, 8192 / Math.max(w, h), Math.sqrt(24000000 / (w * h)));
    canvas.width = Math.max(1, Math.ceil(w * scale));
    canvas.height = Math.max(1, Math.ceil(h * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      reject(new Error("no canvas context"));
      return;
    }
    ctx.scale(scale, scale);
    if (scene.background && scene.background !== TRANSPARENT) {
      ctx.fillStyle = scene.background;
      ctx.fillRect(0, 0, w, h);
    }
    ctx.translate(pad - b.x, pad - b.y);
    drawScene(ctx, scene);
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("toBlob failed"));
    }, "image/png");
  });
}

export function serializeScene(scene: Scene): string {
  return JSON.stringify(scene);
}

export function normalizeShape(s: Shape): Shape {
  // Freeze the original label color before a legacy drawing can be restyled.
  if (s.textColor === undefined) s = { ...s, textColor: s.stroke };
  if (isBoxType(s.type)) {
    let x = s.x;
    let y = s.y;
    let w = s.w ?? 0;
    let h = s.h ?? 0;
    if (w < 0) { x += w; w = -w; }
    if (h < 0) { y += h; h = -h; }
    return { ...s, x, y, w, h };
  }
  return s;
}

export function parseScene(json: string): Scene | null {
  try {
    const obj = JSON.parse(json) as Scene;
    if (obj && Array.isArray(obj.shapes)) {
      return { ...obj, shapes: obj.shapes.map(normalizeShape) };
    }
    return null;
  } catch {
    return null;
  }
}

function xmlEscape(t: string): string {
  return t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

const SVG_FONT = "Songti SC, Noto Serif SC, Microsoft YaHei, serif";

function svgStyle(s: Shape): string {
  const fill = s.fill && s.fill !== TRANSPARENT ? s.fill : "none";
  return `fill="${fill}" stroke="${s.stroke}" stroke-width="${s.strokeWidth}" stroke-linejoin="round" stroke-linecap="round"`;
}

function svgLabel(s: Shape): string {
  if (!s.text) return "";
  const { fs, lines, x, y } = layoutLabel(s);
  const baseY = y + fs * 0.35;
  const tspans = lines
    .map((ln, i) => `<tspan x="${x}" y="${baseY + i * fs * 1.3}" xml:space="preserve">${xmlEscape(ln.text)}</tspan>`)
    .join("");
  return `<text text-anchor="middle" font-size="${fs}" fill="${s.textColor ?? s.stroke}" stroke="none" font-family="${SVG_FONT}">${tspans}</text>`;
}

function svgArrowHead(from: Point, to: Point, size: number, s: Shape): string {
  const ang = Math.atan2(to.y - from.y, to.x - from.x);
  const a = Math.PI / 7;
  const p1 = { x: to.x - size * Math.cos(ang - a), y: to.y - size * Math.sin(ang - a) };
  const p2 = { x: to.x - size * Math.cos(ang + a), y: to.y - size * Math.sin(ang + a) };
  return `<path d="M ${p1.x} ${p1.y} L ${to.x} ${to.y} L ${p2.x} ${p2.y}" fill="none" stroke="${s.stroke}" stroke-width="${s.strokeWidth}" stroke-linecap="round"/>`;
}

function shapeBodyToSvg(s: Shape): string {
  const w = s.w ?? 0;
  const h = s.h ?? 0;
  const style = svgStyle(s);
  if (s.type === "rect" || s.type === "rounded" || s.type === "square") {
    const r = s.type === "rounded" ? Math.min(12, w / 2, h / 2) : 0;
    return `<rect x="${s.x}" y="${s.y}" width="${w}" height="${h}" rx="${r}" ${style}/>` + svgLabel(s);
  }
  if (s.type === "ellipse" || s.type === "circle") {
    return `<ellipse cx="${s.x + w / 2}" cy="${s.y + h / 2}" rx="${w / 2}" ry="${h / 2}" ${style}/>` + svgLabel(s);
  }
  const poly = polyPoints(s);
  if (poly) {
    return `<polygon points="${poly.map((p) => `${p.x},${p.y}`).join(" ")}" ${style}/>` + svgLabel(s);
  }
  if (s.type === "cylinder") {
    const ry = cylinderRy(s);
    const x = s.x, y = s.y, cx = x + w / 2, yb = y + h - ry, yt = y + ry, k = ry * 1.333;
    const d = `M ${x} ${yt} L ${x} ${yb} C ${x} ${yb + k} ${x + w} ${yb + k} ${x + w} ${yb} L ${x + w} ${yt} C ${x + w} ${yt - k} ${x} ${yt - k} ${x} ${yt} Z`;
    return (
      `<path d="${d}" ${style}/>` +
      `<ellipse cx="${cx}" cy="${yt}" rx="${w / 2}" ry="${ry}" fill="none" stroke="${s.stroke}" stroke-width="${s.strokeWidth}"/>` +
      svgLabel(s)
    );
  }
  if (s.type === "cube" || s.type === "cuboid") {
    const x = s.x, y = s.y, d = cubeDepth(s);
    const sil = `M ${x} ${y + d} L ${x + d} ${y} L ${x + w} ${y} L ${x + w} ${y + h - d} L ${x + w - d} ${y + h} L ${x} ${y + h} Z`;
    const inner = `M ${x} ${y + d} L ${x + w - d} ${y + d} L ${x + w - d} ${y + h} M ${x + w - d} ${y + d} L ${x + w} ${y}`;
    return (
      `<path d="${sil}" ${style}/>` +
      `<path d="${inner}" fill="none" stroke="${s.stroke}" stroke-width="${s.strokeWidth}" stroke-linejoin="round" stroke-linecap="round"/>` +
      svgLabel(s)
    );
  }
  if (s.type === "cone") {
    const ry = coneRy(s);
    const x = s.x, y = s.y, cx = x + w / 2, by = y + h - ry;
    const d = `M ${cx} ${y} L ${x} ${by} A ${w / 2} ${ry} 0 0 0 ${x + w} ${by} Z`;
    return (
      `<path d="${d}" ${style}/>` +
      `<ellipse cx="${cx}" cy="${by}" rx="${w / 2}" ry="${ry}" fill="none" stroke="${s.stroke}" stroke-width="${s.strokeWidth}"/>` +
      svgLabel(s)
    );
  }
  if (s.type === "cloud") {
    const b = cloudBeziers(s);
    const d = `M ${b[0][0]} ${b[0][1]} ` + b.slice(1).map((c) => `C ${c.join(" ")}`).join(" ") + " Z";
    return `<path d="${d}" ${style}/>` + svgLabel(s);
  }
  if (isLineType(s.type)) {
    const to = { x: s.x2 ?? s.x, y: s.y2 ?? s.y };
    const dash = isDashedLine(s.type) ? ` stroke-dasharray="${Math.max(8, s.strokeWidth * 4)} ${Math.max(6, s.strokeWidth * 3)}"` : "";
    let out = `<line x1="${s.x}" y1="${s.y}" x2="${to.x}" y2="${to.y}"${dash} ${style}/>`;
    const size = Math.max(10, s.strokeWidth * 4);
    if (hasEndHead(s.type)) out += svgArrowHead({ x: s.x, y: s.y }, to, size, s);
    if (hasBothHeads(s.type)) out += svgArrowHead(to, { x: s.x, y: s.y }, size, s);
    out += svgLabel(s);
    return out;
  }
  if (s.type === "pen") {
    const pts = s.points ?? [];
    return (
      `<polyline points="${pts.map((p) => `${p.x},${p.y}`).join(" ")}" fill="none" stroke="${s.stroke}" stroke-width="${s.strokeWidth}" stroke-linejoin="round" stroke-linecap="round"/>` +
      svgLabel(s)
    );
  }
  const fs = s.fontSize ?? 20;
  const lines = (s.text ?? "").split("\n");
  const tspans = lines
    .map((ln, i) => `<tspan x="${s.x}" y="${s.y + fs * 0.9 + i * fs * 1.3}">${xmlEscape(ln)}</tspan>`)
    .join("");
  return `<text font-size="${fs}" fill="${s.textColor ?? s.stroke}" stroke="none" font-family="${SVG_FONT}">${tspans}</text>`;
}

function shapeToSvg(s: Shape): string {
  const body = shapeBodyToSvg(s);
  const rot = s.rot ?? 0;
  if (!rot) return body;
  const c = shapeCenter(s);
  return `<g transform="rotate(${rot} ${c.x} ${c.y})">${body}</g>`;
}

/** Render the scene as a standalone SVG string (for clipboard / download). */
export function sceneToSvg(scene: Scene): string {
  const b = sceneBounds(scene);
  if (!b) return `<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"></svg>`;
  const pad = 24;
  const w = Math.max(1, Math.ceil(b.w + pad * 2));
  const h = Math.max(1, Math.ceil(b.h + pad * 2));
  const bg = scene.background && scene.background !== TRANSPARENT
    ? `<rect width="${w}" height="${h}" fill="${scene.background}"/>`
    : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${bg}<g transform="translate(${pad - b.x} ${pad - b.y})">${scene.shapes.map(shapeToSvg).join("")}</g></svg>`;
}
