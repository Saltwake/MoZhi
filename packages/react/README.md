# @mozhi/react

提供墨知笔记本、受控 Markdown 编辑器和知识图谱。使用 React 入口需安装同版本的 @mozhi/core 和宿主的 React、React DOM。独立文档中已内置样式，无须导入全局 CSS。

```tsx
import { MozhiNotebook, MozhiEditor, MozhiGraph } from "@mozhi/react";

<MozhiNotebook workspaceId="course-01" height={600} features={{ ai: false }} />
<MozhiEditor value={markdown} onChange={setMarkdown} />
<MozhiGraph notes={notes} onSelectNote={openNote} />
```

非 React 页面可以从 `@mozhi/react/embed` 引入 `mountMozhi` 或 `registerMozhi`。使用不同的 workspaceId 隔离浏览器数据。自定义数据源需按用户和工作区实现自己的访问控制。

当前版本的画板「导出 PNG」默认包含可编辑的图形和底图。在设置里关闭「PNG 保留可编辑图形」即可只导出可见内容。
