import { fileURLToPath } from "node:url";
const dist = name => fileURLToPath(new URL("../../packages/" + name + "/dist/index.js", import.meta.url));
export default {
  resolve: { alias: { "@mozhi/react": dist("react"), "@mozhi/core": dist("core") } },
  server: { fs: { allow: [fileURLToPath(new URL("../../", import.meta.url))] } },
};
