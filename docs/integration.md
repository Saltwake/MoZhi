# 在其他项目中使用墨知

先按照 [README](../README.md) 中的本地安装步骤准备两个包。React 入口依赖 React 和 React DOM 18.2 或 19。提供 ES 模块与 TypeScript 声明。

## 完整笔记本

```tsx
import { MozhiNotebook } from "@mozhi/react";

export function Lesson({ courseId }: { courseId: string }) {
  return <MozhiNotebook
    workspaceId={courseId}
    height={620}
    theme="light"
    features={{ ai: true, graph: true, drawing: true, export: true, sidebar: true }}
    aiEndpoint="/api/notes/ai"
    onSelectNote={id => console.log("打开笔记", id)}
    onNoteChange={note => console.log("笔记已编辑", note.id)}
    onError={error => console.error(error)}
  />;
}
```

| 参数 | 说明 |
| --- | --- |
| workspaceId | 非空且稳定的工作区标识。在共享浏览器中应同时区分用户和业务空间，避免使用密钥等敏感值 |
| storage | 可选 StorageAdapter。不传时按工作区使用 IndexedDB |
| theme | light、dark 或 system |
| height | 支持像素数值与 CSS 长度，默认笔记本 640，编辑器 360，图谱 420 |
| features | ai、graph、drawing、export 和 sidebar 默认开启。控制入口显示，不能当作权限控制 |
| aiEndpoint | 内置云端 AI 的 POST 地址，默认 /functions/v1/app/ai |
| onNoteChange | 创建、修改或移动笔记时通知宿主，持久化完成与否应由存储层判断 |
| onSelectNote | 通过列表、双链或图谱选中笔记时传入其 ID |
| onError | 接收初始化、存储或挂载故障 |
| nonce | 由宿主提供的脚本与样式 CSP nonce |

工作区、存储对象、AI 地址或功能开关变化会重新挂载完整笔记本，请保持 storage 引用稳定，避免丢失未插入的临时画图。

## 只要编辑器或图谱

```tsx
import { useState } from "react";
import { MozhiEditor, MozhiGraph, type Note } from "@mozhi/react";

export function Exercise({ notes }: { notes: Note[] }) {
  const [value, setValue] = useState("# 第一课");
  return <>
    <MozhiEditor value={value} onChange={setValue} initialView="split" />
    <MozhiGraph notes={notes} onSelectNote={id => console.log(id)} />
  </>;
}
```

编辑器支持 edit、split、preview，onChange 收到完整 Markdown。请立即更新 value，将网络保存等操作单独处理。独立编辑器不创建附件或知识库。若需要画图、粘贴附件等能力，请使用完整笔记本。图谱支持传入可选的 bases 列表，默认展示所有笔记。

## 在其他框架中挂载

```js
import { mountMozhi } from "@mozhi/react/embed";

const book = mountMozhi(document.getElementById("notes"), {
  mode: "notebook", workspaceId: "course-01", features: { ai: false }
});
// 离开页面或组件卸载时调用 book.destroy()
```

先把容器加入页面并设置高度。也可以调用 registerMozhi() 注册 `<mozhi-notebook workspace-id="course-01"></mozhi-notebook>`，通过 note-change 事件接收变更。挂载接口还支持 editor 和 graph。调用 update 时传入完整新选项，组件类型、存储、功能开关或工作区变化时应销毁后重新挂载。

## 连接业务数据

从 @mozhi/core 导入 createMemoryStorage() 可试用内存模式，也可通过 createIndexedDBStorage(name) 创建独立本地存储。接入服务端时由宿主实现 StorageAdapter。loadAll 返回包含 bases、folders、notes 的对象。getAllItems 还负责读取 attachments。putItem、bulkPut 和 deleteItem 以集合名及记录或 ID 为参数，getMeta、setMeta 用于初始化标记。保持写操作幂等，失败时拒绝 Promise。服务端需自行校验用户和工作区权限。

## AI 请求

内置服务接收 action、title、content、messages 和 requestId，返回 text/event-stream。delta 和 done 事件的数据为包含 text 的 JSON，error 可提供 code 和 message。内置代理实现见 `functions/handler.ts`。本地可使用 Deno 运行 `npm run dev:function` 配合 Vite 的代理，云端模型仍需对应的服务配置。

若使用自定义兼容模型，在「大模型管理」中填写接口及模型信息，浏览器会直接请求该服务。个人配置保存在浏览器，前端不适合保存团队共享密钥。宿主也可以通过 features 关闭 AI。
