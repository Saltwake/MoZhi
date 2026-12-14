import { copyFileSync, mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
mkdirSync("artifacts", { recursive: true });
for (const pkg of ["core", "react"]) {
  copyFileSync("LICENSE", "packages/" + pkg + "/dist/LICENSE");
  execFileSync(process.execPath, [process.env.npm_execpath, "pack", "./packages/" + pkg,
    "--pack-destination", "artifacts", "--ignore-scripts"], { stdio: "inherit" });
}
