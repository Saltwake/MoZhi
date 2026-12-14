# @mozhi/core

无 React 依赖的墨知核心库，按 ES 模块提供 JavaScript 和 TypeScript 类型。可在 Node 中使用内存存储，在浏览器中使用 IndexedDB。

```ts
import { createMemoryStorage, loadNotebook, newNote, searchNotes } from "@mozhi/core";

const db = createMemoryStorage();
const { bases } = await loadNotebook(db);
const note = newNote(0, bases[0].id, null, "课程笔记");
await db.putItem("notes", note);
const hits = searchNotes((await db.loadAll()).notes, "课程");
```

索引与双链可使用 `buildGraph`、`parseWikiTitles`、`findBacklinks`。批量导出前可以用 `planExport` 生成路径计划。存储接口见 `dist/db.d.ts`。
