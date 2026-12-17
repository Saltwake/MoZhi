import { isBoxType, isLineType, normalizeShape, prepareBackdrop, sceneToPngBlob, type Scene, type Shape } from "./drawing";
import { readAsDataUrl } from "./attachments";

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const keyword = "MoZhi.Scene";
const header = encoder.encode(keyword + "\0\0\0\0\0");
const limit = 32 * 1024 * 1024;

function crc32(bytes: Uint8Array) {
  let crc = -1;
  for (const byte of bytes) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ -1) >>> 0;
}

// A standard, uncompressed PNG international text chunk. Plain viewers ignore it.
export async function editablePng(scene: Scene) {
  const png = await sceneToPngBlob(scene);
  const { shapes, background, backdrop } = scene;
  const data = encoder.encode(JSON.stringify({ shapes, background, backdrop }));
  const chunk = new Uint8Array(12 + header.length + data.length);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, chunk.length - 12);
  chunk.set(encoder.encode("iTXt"), 4);
  chunk.set(header, 8);
  chunk.set(data, 8 + header.length);
  view.setUint32(chunk.length - 4, crc32(chunk.subarray(4, -4)));
  return new Blob([png.slice(0, -12), chunk, png.slice(-12)], { type: "image/png" });
}

function readPng(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  for (let pos = 8; pos + 12 <= bytes.length;) {
    const length = view.getUint32(pos);
    const end = pos + 8 + length;
    if (end + 4 > bytes.length) break;
    if (view.getUint32(pos + 4) === 0x69545874 && length >= header.length &&
        header.every((b, i) => b === bytes[pos + 8 + i])) {
      if (view.getUint32(end) !== crc32(bytes.subarray(pos + 4, end))) throw new Error("画图文件校验失败");
      return decoder.decode(bytes.subarray(pos + 8 + header.length, end));
    }
    pos = end + 4;
  }
}

function finite(n: unknown) {
  return typeof n === "number" && Number.isFinite(n) && Math.abs(n) <= 1e6;
}
function color(c: unknown) {
  return typeof c === "string" && /^(transparent|#[a-f0-9]{3,8})$/i.test(c);
}

// Only transfer drawing data. Never accept a foreign notebook's attachment IDs.
export function importScene(source: string): Scene {
  const fail = () => { throw new Error("无法识别画图，请选择墨知画板 JSON 或图片"); };
  let input: Scene;
  try { input = JSON.parse(source); } catch { return fail(); }
  if (!input || !Array.isArray(input.shapes) || input.shapes.length > 10000 ||
      (!input.shapes.length && !input.backdrop)) return fail();
  const ids = new Set<string>();
  const shapes = input.shapes.map((s: Shape) => {
    if (!s || typeof s.id !== "string" || !s.id || ids.has(s.id) || !finite(s.x) || !finite(s.y) ||
        !color(s.fill) || !color(s.stroke) || !finite(s.strokeWidth) || s.strokeWidth < 0 || s.strokeWidth > 1024 ||
        (s.textColor !== undefined && !color(s.textColor)) ||
        (s.text !== undefined && (typeof s.text !== "string" || s.text.length > 50000)) ||
        (s.locked !== undefined && typeof s.locked !== "boolean") ||
        [s.fontSize, s.rot, s.w, s.h, s.x2, s.y2].some(v => v !== undefined && !finite(v))) return fail();
    if (isBoxType(s.type)) {
      if (!finite(s.w) || !finite(s.h)) return fail();
    } else if (isLineType(s.type)) {
      if (!finite(s.x2) || !finite(s.y2)) return fail();
    } else if (s.type === "pen") {
      if (!Array.isArray(s.points) || !s.points.length || s.points.length > 50000 ||
          !s.points.every(p => p && finite(p.x) && finite(p.y))) return fail();
    } else if (s.type !== "text") return fail();
    ids.add(s.id);
    const { id, type, x, y, w, h, x2, y2, text, textColor, stroke, fill, strokeWidth, fontSize, rot, locked } = s;
    const points = type === "pen" ? s.points?.map(({ x, y }) => ({ x, y })) : undefined;
    return normalizeShape({ id, type, x, y, w, h, x2, y2, points, text, textColor, stroke, fill, strokeWidth, fontSize, rot, locked });
  });
  const result: Scene = { shapes, background: color(input.background) ? input.background : "#fffdf8" };
  if (input.backdrop) {
    const { url } = input.backdrop;
    if (typeof url !== "string" || !/^data:image\/(png|jpeg|webp);base64,/.test(url)) return fail();
    result.backdrop = { url, width: 0, height: 0 };
  }
  return result;
}

export async function openDrawingFile(file: File): Promise<Scene> {
  const png = /\.png$/i.test(file.name);
  if (file.size > (png ? 4 * limit : limit)) throw new Error("文件过大，请先缩小图片");
  const source = /\.json$/i.test(file.name) ? await file.text()
    : png ? readPng(new Uint8Array(await file.arrayBuffer())) : undefined;
  if (source !== undefined) {
    const scene = importScene(source);
    await prepareBackdrop(scene);
    return scene;
  }
  if (file.size > limit) throw new Error("图片超过 32 MB，请先缩小图片");
  if (!/\.(png|jpe?g|webp)$/i.test(file.name)) throw new Error("支持墨知 JSON、PNG、JPEG 和 WebP");
  const scene: Scene = {
    background: "#fffdf8", shapes: [],
    backdrop: { url: await readAsDataUrl(file), width: 0, height: 0 },
  };
  await prepareBackdrop(scene);
  return scene;
}
