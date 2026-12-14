import assert from "node:assert/strict";
import {
  assignAssetNames,
  assignDrawingScenePaths,
  buildNoteMarkdown,
  collectAttachmentIds,
  noteMarkdownFileName,
  planDrawings,
  planExport,
  relativePath,
  rewriteAttachmentLinks,
  sanitizeFileName,
  sanitizeSegment,
  toMarkdownPath,
} from "../packages/core/src/exportPlan.ts";

let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log(`ok ${passed} - ${name}`);
}

const data = {
  bases: [
    { id: "base_1", name: "我的知识库" },
    { id: "base_empty", name: "空知识库" },
  ],
  folders: [
    { id: "f_a", baseId: "base_1", parentId: null, name: "文件夹A", order: 0, createdAt: 1 },
    { id: "f_b", baseId: "base_1", parentId: "f_a", name: "子文件夹 B", order: 0, createdAt: 2 },
    { id: "f_empty", baseId: "base_1", parentId: "f_a", name: "空文件夹", order: 1, createdAt: 3 },
    { id: "f_assets", baseId: "base_1", parentId: null, name: "assets", order: 1, createdAt: 4 },
    { id: "f_draw", baseId: "base_1", parentId: "f_a", name: "drawings", order: 2, createdAt: 5 },
    { id: "f_nested_empty", baseId: "base_1", parentId: "f_b", name: "更深的空目录", order: 0, createdAt: 6 },
  ],
  notes: [
    {
      id: "n_root", baseId: "base_1", folderId: null, title: "笔记一", content: "纯文字正文。",
      tags: ["入门"], pinned: true, createdAt: 10, updatedAt: 20, order: 0,
    },
    {
      id: "n_a", baseId: "base_1", folderId: "f_a", title: "笔记二",
      content: "已有标题\n\n![图](attachment:att_img)\n\n[报告](attachment:att_pdf)\n\n![画图](attachment:att_png)",
      tags: ["图片"], pinned: false, createdAt: 11, updatedAt: 21, order: 0,
    },
    {
      id: "n_dup1", baseId: "base_1", folderId: "f_a", title: "同名笔记", content: "第一篇",
      tags: [], pinned: false, createdAt: 12, updatedAt: 22, order: 1,
    },
    {
      id: "n_dup2", baseId: "base_1", folderId: "f_a", title: "同名笔记", content: "第二篇",
      tags: [], pinned: false, createdAt: 13, updatedAt: 23, order: 2,
    },
    {
      id: "n_illegal", baseId: "base_1", folderId: "f_a", title: 'a/b:c*?"<>|CON', content: "非法标题",
      tags: [], pinned: false, createdAt: 14, updatedAt: 24, order: 3,
    },
    {
      id: "n_b", baseId: "base_1", folderId: "f_b", title: "嵌套笔记",
      content: "![图](attachment:att_img)\n\n[缺失](attachment:att_missing)",
      tags: ["嵌套"], pinned: false, createdAt: 15, updatedAt: 25, order: 0,
    },
    {
      id: "n_empty_title", baseId: "base_1", folderId: null, title: "   ", content: "",
      tags: [], pinned: false, createdAt: 16, updatedAt: 26, order: 1,
    },
    {
      id: "n_trav", baseId: "base_1", folderId: null, title: "../../etc/passwd", content: "x",
      tags: [], pinned: false, createdAt: 17, updatedAt: 27, order: 2,
    },
  ],
};

const basePlan = planExport(data, { kind: "base", baseId: "base_1" });

check("base export keeps one root and all folders including empty ones", () => {
  assert.equal(basePlan.rootName, "我的知识库");
  assert.equal(basePlan.folders.length, 6);
  assert.ok(basePlan.folderDirs.includes("文件夹A/空文件夹"));
  assert.ok(basePlan.folderDirs.includes("文件夹A/子文件夹 B/更深的空目录"));
  assert.equal(basePlan.notes.length, 8);
});

check("user folders named assets/drawings are renamed at the root", () => {
  const rootNames = basePlan.folders.filter((f) => f.parentId === null).map((f) => f.dir[0]);
  assert.ok(rootNames.includes("assets (2)"));
  assert.ok(!rootNames.includes("assets"));
  const childNames = basePlan.folders.filter((f) => f.parentId === "f_a").map((f) => f.dir[1]);
  assert.ok(childNames.includes("drawings"));
});

check("notes with the same title get unique file names", () => {
  const inA = basePlan.notes.filter((n) => n.dir.join("/") === "文件夹A").map((n) => n.fileName);
  assert.ok(inA.includes("同名笔记.md"));
  assert.ok(inA.includes("同名笔记 (2).md"));
  assert.equal(new Set(inA.map((s) => s.toLowerCase())).size, inA.length);
});

check("illegal characters and reserved names are sanitized per note", () => {
  const illegal = basePlan.notes.find((n) => n.noteId === "n_illegal");
  assert.ok(!/[<>:"/\\|?*]/.test(illegal.fileName));
  assert.ok(illegal.fileName.endsWith(".md"));
  const emptyTitle = basePlan.notes.find((n) => n.noteId === "n_empty_title");
  assert.equal(emptyTitle.fileName, "未命名笔记.md");
  const trav = basePlan.notes.find((n) => n.noteId === "n_trav");
  assert.ok(!trav.fileName.includes("/"));
  assert.ok(!trav.fileName.includes("\\"));
  assert.ok(!trav.fileName.startsWith("."));
});

check("attachment ids are collected once per note and deduped across notes", () => {
  assert.deepEqual(collectAttachmentIds("![a](attachment:x) ![b](attachment:x) [c](attachment:y)"), ["x", "y"]);
});

const records = new Map([
  ["att_img", { id: "att_img", name: "图片 1.png", mime: "image/png" }],
  ["att_pdf", { id: "att_pdf", name: "报告.pdf", mime: "application/pdf" }],
  ["att_png", { id: "att_png", name: "画图.png", mime: "image/png", sceneId: "att_scene" }],
  ["att_scene", { id: "att_scene", name: "画图.json", mime: "application/json" }],
  ["att_txt", { id: "att_txt", name: "说明.txt", mime: "text/plain" }],
]);

check("asset names are unique, extension preserved and only referenced ids assigned", () => {
  const { paths, missingIds } = assignAssetNames(
    ["att_img", "att_pdf", "att_img", "att_txt", "att_missing"],
    records,
  );
  assert.equal(paths.get("att_img"), "assets/图片 1.png");
  assert.equal(paths.get("att_pdf"), "assets/报告.pdf");
  assert.equal(paths.get("att_txt"), "assets/说明.txt");
  assert.deepEqual(missingIds, ["att_missing"]);
  assert.equal(paths.size, 3);
});

check("drawing preview keeps scene source path", () => {
  const { paths } = assignAssetNames(["att_png"], records);
  const { drawings, sceneNames, missingScenePngIds } = planDrawings(["att_png"], records, paths);
  const planned = assignDrawingScenePaths(drawings, sceneNames);
  assert.equal(planned.length, 1);
  assert.equal(planned[0].previewPath, "assets/画图.png");
  assert.equal(planned[0].scenePath, "drawings/画图.json");
  assert.deepEqual(missingScenePngIds, []);
});

check("missing drawing scene data is reported instead of silently dropped", () => {
  const partial = new Map([["att_png", records.get("att_png")]]);
  const { paths } = assignAssetNames(["att_png"], partial);
  const { drawings, missingScenePngIds } = planDrawings(["att_png"], partial, paths);
  assert.equal(drawings.length, 0);
  assert.deepEqual(missingScenePngIds, ["att_png"]);
});

check("drawing scene file names are deduped", () => {
  const two = new Map([
    ["p1", { id: "p1", name: "画图.png", mime: "image/png", sceneId: "s1" }],
    ["p2", { id: "p2", name: "画图.png", mime: "image/png", sceneId: "s2" }],
    ["s1", { id: "s1", name: "画图.json", mime: "application/json" }],
    ["s2", { id: "s2", name: "画图.json", mime: "application/json" }],
  ]);
  const { paths } = assignAssetNames(["p1", "p2"], two);
  const { drawings, sceneNames } = planDrawings(["p1", "p2"], two, paths);
  const planned = assignDrawingScenePaths(drawings, sceneNames);
  assert.deepEqual(planned.map((d) => d.scenePath), ["drawings/画图.json", "drawings/画图 (2).json"]);
});

check("nested notes reference assets with correct relative paths", () => {
  assert.equal(relativePath([], ["assets", "a.png"]), "assets/a.png");
  assert.equal(relativePath(["文件夹A"], ["assets", "a.png"]), "../assets/a.png");
  assert.equal(relativePath(["文件夹A", "子文件夹 B"], ["assets", "a.png"]), "../../assets/a.png");
});

check("markdown link paths escape spaces and special characters", () => {
  assert.equal(toMarkdownPath("../assets/图片 1 (2).png"), "../assets/图片%201%20%282%29.png");
  const assetPaths = new Map([["att_img", "assets/图片 1.png"]]);
  assert.equal(
    rewriteAttachmentLinks("![图](attachment:att_img)", ["文件夹A"], assetPaths),
    "![图](../assets/图片%201.png)",
  );
});

check("H1 is not duplicated when the body already starts with the title", () => {
  assert.equal(buildNoteMarkdown({ title: "笔记", content: "# 笔记\n\n正文" }), "# 笔记\n\n正文\n");
  assert.equal(buildNoteMarkdown({ title: "笔记", content: "正文" }), "# 笔记\n\n正文\n");
  assert.equal(buildNoteMarkdown({ title: "", content: "" }), "");
});

check("folders export starts at the selected subtree and keeps its empty children", () => {
  const folderPlan = planExport(data, { kind: "folder", folderId: "f_a" });
  assert.equal(folderPlan.rootName, "文件夹A");
  assert.deepEqual(folderPlan.notes.map((n) => n.dir.join("/")), ["", "", "", "", "子文件夹 B"]);
  assert.ok(folderPlan.folderDirs.includes("空文件夹"));
  assert.ok(folderPlan.folderDirs.includes("子文件夹 B/更深的空目录"));
  assert.ok(folderPlan.folderDirs.includes("drawings (2)"));
});

check("single-note export has no extra folder levels", () => {
  const notePlan = planExport(data, { kind: "note", noteId: "n_b" });
  assert.equal(notePlan.notes.length, 1);
  assert.deepEqual(notePlan.notes[0].dir, []);
  assert.equal(notePlan.notes[0].fileName, "嵌套笔记.md");
  assert.deepEqual(notePlan.notes[0].attachmentIds, ["att_img", "att_missing"]);
});

check("empty base exports an empty plan", () => {
  const empty = planExport(data, { kind: "base", baseId: "base_empty" });
  assert.equal(empty.notes.length, 0);
  assert.equal(empty.folders.length, 0);
  assert.equal(empty.rootName, "空知识库");
});

check("name helpers stay within limits and avoid Windows traps", () => {
  const long = sanitizeFileName("超长标题".repeat(40) + ".md", "未命名", 72);
  assert.ok([...long].length <= 72);
  assert.ok([...sanitizeSegment("长文件夹".repeat(40), "未命名文件夹")].length <= 80);
  assert.equal(sanitizeSegment(""), "未命名");
  assert.equal(sanitizeSegment("CON"), "_CON");
  assert.equal(noteMarkdownFileName("CON"), "_CON.md");
  assert.equal(sanitizeSegment("  a   b  "), "a b");
});

console.log(`\n${passed} export checks passed`);
