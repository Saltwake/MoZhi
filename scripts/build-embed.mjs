import "./check-node.mjs";
import { writeFile, copyFile } from "node:fs/promises";
import { resolve } from "node:path";

process.env.NODE_ENV = "production";
const { build } = await import("vite");
const output = await build({
  mode: "production",
  define: { "process.env.NODE_ENV": '"production"' },
  build: {
    lib: { entry: resolve("packages/react/src/frame.tsx"), name: "MozhiFrame", formats: ["iife"] },
    write: false,
    minify: true,
  },
});
const chunks = [output].flat().flatMap(item => item.output).filter(item => item.type === "chunk");
if (chunks.length !== 1) throw new Error("Expected a single self-contained frame bundle");
await writeFile("packages/react/dist/runtime-code.js", "export default " + JSON.stringify(chunks[0].code) + ";\n");
await copyFile("packages/react/vendor/shadcn-tailwind-4.13.0.LICENSE.md","packages/react/dist/shadcn-LICENSE.md");
console.log("Built @mozhi/react with a self-contained frame.");
