# 开发说明

在仓库根目录运行 `npm ci` 和 `npm run dev`。核心逻辑放在 packages/core，避免在模块加载阶段访问浏览器对象。共享界面放在 packages/react/src，使用 apps/web 验证独立应用。

提交改动前运行 `npm test` 和 `npm run build`。调整组件 API 时同步修改类型、示例和接入文档，运行 `npm run pack:local` 后在干净的宿主项目中验证。更改存储格式前先准备兼容性测试，避免覆盖已有数据。

请使用虚构的测试数据，不要将真实笔记、导出备份、部署配置、账号或密钥加入示例和提交。
