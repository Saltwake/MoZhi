# 墨知 MoZhi

一款本地优先的中文 Markdown 笔记应用。可以独立运行，也能把完整笔记本、编辑器或知识图谱放进另一个网站。

支持多知识库、文件夹、全文搜索、标签、双向链接、图片与画板、AI 辅助写作，以及带附件的 ZIP 导出。

## 运行独立应用

在仓库根目录使用 Node.js 22.13 以上的 22.x 或 Node.js 24 及更高版本。

```sh
npm ci
npm run dev
```

打开终端打印的地址。首次启动时只有一个空知识库。仓库不附带笔记、附件、模型密钥或导出文件。已有用户要用原来的浏览器、协议、主机名和端口访问，才能继续读取同一份本机数据。切换域名、切换端口、清空站点数据或换电脑前，请在知识库菜单中导出完整 ZIP，保存在项目目录以外。

`npm run build:web` 生成独立站点的 `dist/`，可通过 `npm run preview` 在本机预览。部署静态目录即可使用普通笔记功能。内置云端 AI 需要单独的服务，详见[接入指南](docs/integration.md)。

## 在其他项目中使用

运行 `npm run pack:local`，然后把 `artifacts` 下的两个 .tgz 复制到已有 React 项目。进入那个项目，在两个文件所在目录安装。

```sh
npm install ./mozhi-core-0.1.1.tgz ./mozhi-react-0.1.1.tgz
```

```tsx
import { MozhiNotebook } from "@mozhi/react";

export function CourseNotes() {
  return <MozhiNotebook workspaceId="course-01" height={600} features={{ ai: false }} />;
}
```

两个包目前为本地构建，未发布到公共 npm。组件内置样式，不需要在外部页面引入 Tailwind。每个实例使用同源 iframe 隔离样式、快捷键、弹窗和视口，运行时已随包提供，不用额外部署墨知站点。

## 看示例

- 运行 `npm run build:sdk` 和 `npm run demo`，查看[React 接入示例](examples/react-demo/main.jsx)。
- 构建 SDK 后运行 `npm run dev`，打开开发地址下的 `/examples/html-demo/index.html`，查看[原生 HTML 示例](examples/html-demo/index.html)。
- [Vue 示例](examples/vue-demo/Notebook.vue)使用通用挂载接口。可把该文件复制到已安装组件包的 Vue 3 工程中。
- [核心库](packages/core/README.md)提供数据模型、搜索、双链、图谱、存储和导出规划，无需 React。

## 交换画图

在画板右侧点击文件夹图标「打开」，选择墨知导出的可编辑 PNG 或笔记 ZIP 解压后 `drawings/` 里的画板 JSON。普通 PNG、JPG 和 WebP 可作为底图继续标注。打开外部图后，插入笔记会新建附件，原图仍会保留。可用 Ctrl+Z 撤销打开操作。

分享可编辑 PNG 时，请发送原始文件。某些平台会移除文件中的画板信息。**可编辑 PNG 会保留原始底图、文字和被遮住的图形**。如果只想分享可见部分，在画板的「外观」面板中关闭「PNG 保留可编辑图形」再导出。

## 大模型管理

在 AI 助手顶部点击「大模型管理」，可以选用内置云端 AI，或添加、编辑、切换和删除兼容模型。浏览器本地保存个人模型配置，调用时会把请求内容发给选中的服务。不要把共享密钥写进前端代码或提交到仓库。

## 开发与验证

| 命令 | 用途 |
| --- | --- |
| `npm test` | 导出和核心库测试 |
| `npm run typecheck` | 检查 TypeScript |
| `npm run build` | 检查类型并构建网站与两个包 |
| `npm run pack:local` | 生成可本地安装的两个包 |
| `npm run demo` | 启动示例，需要先构建 SDK |

浏览器测试与架构说明见[模块化设计](docs/architecture.md)。模板与第三方授权记录见 [PROVENANCE.md](PROVENANCE.md)。

## 开源协议

墨知的自有代码采用 [MIT 许可证](LICENSE)。使用或分发代码时请保留版权声明和许可文本。第三方组件和资源遵循各自的许可证。
