import { test } from "node:test";
import assert from "node:assert/strict";
import {
  newBase, newFolder, newNote, createMemoryStorage, loadNotebook, removeFolder,
  buildGraph, findBacklinks, searchNotes, updateNoteData,
} from "../packages/core/dist/index.js";

test("memory adapters are independent, including attachments and metadata", async () => {
  const a = createMemoryStorage(), b = createMemoryStorage();
  await a.putItem("attachments", { id: "sample", dataUrl: "image" });
  await a.setMeta("flag", true);
  assert.equal((await a.getAllItems("attachments")).length, 1);
  assert.deepEqual(await b.getAllItems("attachments"), []);
  assert.equal(await b.getMeta("flag"), undefined);
});

test("only a fresh workspace receives initial data", async () => {
  const db = createMemoryStorage();
  const first = await loadNotebook(db);
  assert.equal(first.bases.length, 1);
  assert.deepEqual(first.notes, []);
  assert.deepEqual(first.folders, []);
  assert.deepEqual(await db.getAllItems("attachments"), []);
  const id = first.bases[0].id;
  const item = newNote(0, id, null, "笔记");
  await db.putItem("notes", updateNoteData(item, { id: "other", content: "已保存" }));
  const reloaded = await loadNotebook(db, () => { throw new Error("must not replace"); });
  assert.equal(reloaded.notes[0].id, item.id);
  assert.equal(reloaded.notes[0].content, "已保存");
  await db.deleteItem("notes", item.id);
  await db.deleteItem("bases", id);
  assert.deepEqual((await loadNotebook(db)).bases, []);
});

test("nested folder removal keeps all notes", () => {
  const base = newBase(0), folder = newFolder(0, base.id, null, "一");
  const child = newFolder(1, base.id, folder.id, "二");
  const n = newNote(0, base.id, child.id);
  const result = removeFolder({ bases:[base], folders:[folder, child], notes:[n] }, folder.id);
  assert.equal(result.removedFolders.length, 2);
  assert.equal(result.movedNotes[0].folderId, null);
  assert.equal(n.folderId, child.id);
});

test("backlinks, search and graph share the same note model", () => {
  const a = newNote(0, "one", null, "A"), b = newNote(1, "one", null, "B");
  a.content = "[[B]] [[B|别名]]";
  b.content = "[[A]]";
  assert.equal(buildGraph([a, b], []).edges.length, 1);
  assert.deepEqual(findBacklinks([a, b], b), [a]);
  assert.equal(searchNotes([a,b],"别名")[0].note, a);
});
