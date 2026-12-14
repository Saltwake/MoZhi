# 墨知模块化设计

## 结构与依赖

| 位置 | 负责的工作 |
| --- | --- |
| `apps/web/main.tsx` | 在独立页面挂载应用。Vite 的 HTML 入口保留在根目录 |
| `packages/core/src` | 领域类型、笔记和文件夹操作、双链解析、检索、图谱计算、导出规划、IndexedDB 和内存存储 |
| `packages/react/src/App.tsx` | 独立版和嵌入版共用的界面，按模式选择完整笔记、编辑器或图谱 |
| `packages/react/src/index.tsx` | 对外提供的 React 组件和生命周期管理 |
| `packages/react/src/embed.ts` | 原生挂载和自定义元素入口 |
| `packages/react/src/frame.tsx` | 嵌入环境的应用入口与卸载逻辑 |
| `functions/` | 可选的云端 AI 代理 |
| `examples/` | React、HTML 和 Vue 3 的接入示例 |

核心库独立编译成 ES 模块和类型声明。站点和嵌入入口从同一份组件源码构建。UI 依赖由仓库根目录锁定，Vite 将嵌入环境需要的运行时和样式打入本地包。宿主的 React 负责挂载外层容器，自定义元素和原生挂载入口无需调用宿主的 React。

## 实例与数据

独立版沿用原有 IndexedDB 数据库 `mozhi-db`、版本 2 和既有偏好键。独立版和嵌入版首次启动时均只创建一个空知识库，没有预置笔记、文件夹或附件。独立编辑器受宿主控制，图谱使用外部传入的数据，均不自动保存到本机笔记库。

每个完整嵌入实例拥有独立的文档、快捷键监听、附件缓存、界面状态和样式。不同 workspaceId 对应不同数据库和偏好键。复用同一 ID 会访问同一份存储，不提供实时同步、多端冲突合并或服务端用户鉴权。id 用于区分数据，隔离文档也无法阻止同源网页脚本访问本机数据。只应在可信页面嵌入。

写入按顺序提交，外部适配器的错误会通过 onError 返回并提示用户。浏览器不能开启 IndexedDB 时会退回到内存并显示提醒，此时请及时导出笔记。外部适配器由宿主管理连接和权限。可用的数据集合与方法以 `packages/core/src/db.ts` 为准。

## 构建取舍

完整运行时目前随三个 UI 入口一起打包。它可以独立运行并隔离全局 CSS，代价是只引入编辑器时也会下载画板、图谱等代码。对于按需加载的应用，建议在需要笔记的路由再导入组件。若站点使用 CSP，需要允许同源空白框架中的脚本与样式执行，可传入宿主为当前响应生成的 nonce。

## 回归测试

运行 `npm test` 和 `npm run build`。浏览器自动化另需 Playwright 及其 Chromium。启动 `npm run dev -- --port 5379` 和 `npm run demo -- --port 5380` 后，在另一个终端运行 `node tests/browser.cjs`。也可使用 MOZHI_WEB、MOZHI_DEMO 指定本机地址，MOZHI_BROWSER 指向本机 Chromium 可执行文件。

浏览器测试使用临时配置与模拟模型服务，覆盖管理模型、合法及异常画图、可编辑和普通 PNG、撤销、插入与刷新、快速输入、组件隔离、外部存储与 AI 代理。为了检验打包是否遗漏依赖，也应将两个 tgz 安装进单独的 React 项目，复制示例的 index.html、main.jsx 和 style.css，使用宿主自身的构建工具启动。
