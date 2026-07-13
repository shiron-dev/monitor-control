import { defineConfig } from "vite";

export default defineConfig({
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    watch: {
      ignored: [
        "src-tauri/target/**",
        "**/src-tauri/target/**",
        "../../target/**",
        "**/target/**",
        "**/*.pdb",
        "**/*.exe",
        "**/*.dll",
      ],
    },
  },
});
