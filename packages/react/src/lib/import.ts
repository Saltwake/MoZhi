import { isImageFile, saveAttachment } from "./attachments";

const TEXT_EXT = new Set([
  "md", "markdown", "mdown", "txt", "text", "log", "csv", "tsv", "json", "jsonl",
  "xml", "html", "htm", "css", "scss", "less", "js", "jsx", "ts", "tsx", "mjs",
  "cjs", "py", "java", "c", "cpp", "cc", "h", "hpp", "cs", "go", "rs", "rb",
  "php", "sh", "bash", "zsh", "yml", "yaml", "toml", "ini", "cfg", "conf",
  "sql", "swift", "kt", "kts", "lua", "r", "m", "vue", "svelte", "astro",
  "gradle", "properties", "env", "gitignore", "editorconfig", "tex", "bib",
]);

const LANG_BY_EXT: Record<string, string> = {
  js: "javascript", jsx: "jsx", mjs: "javascript", cjs: "javascript",
  ts: "typescript", tsx: "tsx", py: "python", rb: "ruby", rs: "rust",
  go: "go", java: "java", c: "c", h: "c", cpp: "cpp", cc: "cpp", hpp: "cpp",
  cs: "csharp", php: "php", sh: "bash", bash: "bash", zsh: "bash",
  yml: "yaml", yaml: "yaml", json: "json", jsonl: "json", xml: "xml",
  html: "html", htm: "html", css: "css", scss: "scss", less: "less",
  sql: "sql", swift: "swift", kt: "kotlin", kts: "kotlin", lua: "lua",
  r: "r", m: "matlab", vue: "vue", svelte: "svelte", astro: "astro",
  toml: "toml", ini: "ini", tex: "latex",
};

function extOf(name: string): string {
  const i = name.lastIndexOf(".");
  return i >= 0 ? name.slice(i + 1).toLowerCase() : "";
}

function baseName(name: string): string {
  const i = name.lastIndexOf(".");
  return i > 0 ? name.slice(0, i) : name;
}

export type FileKind = "image" | "text" | "binary";

export function classifyFile(file: File): FileKind {
  if (isImageFile(file)) return "image";
  const ext = extOf(file.name);
  if (
    file.type.startsWith("text/") ||
    file.type === "application/json" ||
    file.type === "application/xml" ||
    file.type === "application/javascript" ||
    file.type === "application/x-sh" ||
    TEXT_EXT.has(ext)
  ) {
    return "text";
  }
  return "binary";
}

function csvToTable(text: string, delim: string): string {
  const rows = text
    .trim()
    .split(/\r?\n/)
    .filter((l) => l.trim())
    .map((l) => l.split(delim).map((c) => c.trim().replace(/\|/g, "\\|")));
  if (rows.length === 0) return text;
  const [head, ...body] = rows;
  const line = (cells: string[]) => `| ${cells.join(" | ")} |`;
  const sep = `| ${head.map(() => "---").join(" | ")} |`;
  return [line(head), sep, ...body.map(line)].join("\n");
}

function textToContent(file: File, text: string): string {
  const ext = extOf(file.name);
  const header = `> 导入自文件 \`${file.name}\`\n\n`;
  if (ext === "md" || ext === "markdown" || ext === "mdown" || ext === "txt" || ext === "text" || ext === "log") {
    return text.trim() || header.trim();
  }
  if (ext === "csv") return header + csvToTable(text, ",");
  if (ext === "tsv") return header + csvToTable(text, "\t");
  if (ext === "json" || ext === "jsonl") {
    let pretty = text;
    try {
      pretty = JSON.stringify(JSON.parse(text), null, 2);
    } catch {
      /* keep raw */
    }
    return `${header}\`\`\`json\n${pretty}\n\`\`\``;
  }
  const lang = LANG_BY_EXT[ext] ?? ext;
  return `${header}\`\`\`${lang}\n${text.replace(/\s+$/, "")}\n\`\`\``;
}

export type ImportApi = {
  createNote: (baseId: string, folderId: string | null, title?: string) => string;
  updateNote: (id: string, patch: { content?: string; tags?: string[] }) => void;
};

export type ImportResult = { count: number; firstId: string | null; names: string[] };

export async function importFiles(
  files: File[],
  baseId: string,
  folderId: string | null,
  api: ImportApi,
): Promise<ImportResult> {
  let firstId: string | null = null;
  const names: string[] = [];
  for (const file of files) {
    const kind = classifyFile(file);
    const title = baseName(file.name) || file.name || "导入的文件";
    let content = "";
    let tags = ["导入"];

    if (kind === "image") {
      const att = await saveAttachment(file, file.name);
      content = `![${title}](attachment:${att.id})`;
      tags = ["导入", "图片"];
    } else if (kind === "text") {
      const text = await file.text();
      content = textToContent(file, text);
      tags = ["导入", extOf(file.name) || "文本"];
    } else {
      const att = await saveAttachment(file, file.name);
      const size = file.size < 1024
        ? `${file.size} B`
        : file.size < 1048576
          ? `${(file.size / 1024).toFixed(1)} KB`
          : `${(file.size / 1048576).toFixed(1)} MB`;
      content = `# ${title}\n\n> 导入自文件 \`${file.name}\` · ${size} · ${file.type || "未知类型"}\n\n[下载原始文件「${file.name}」](attachment:${att.id})\n`;
      tags = ["导入", "附件"];
    }

    const id = api.createNote(baseId, folderId, title);
    api.updateNote(id, { content, tags });
    if (!firstId) firstId = id;
    names.push(file.name);
  }
  return { count: names.length, firstId, names };
}