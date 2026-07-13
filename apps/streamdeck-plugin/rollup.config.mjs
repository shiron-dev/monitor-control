import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import typescript from "@rollup/plugin-typescript";

const outputDir = resolve("com.shiron.monitor-control.sdPlugin", "bin");
mkdirSync(outputDir, { recursive: true });

export default {
  input: "src/index.ts",
  plugins: [
    typescript({
      tsconfig: "./tsconfig.json",
    }),
  ],
  output: {
    file: resolve(outputDir, "plugin.js"),
    format: "iife",
    sourcemap: true,
  },
};
