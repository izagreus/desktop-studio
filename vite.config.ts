import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Tauri expects a fixed port and no screen clearing.
export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  // Never watch the Rust build output: Windows locks files there during a build and that crashes the dev server.
  server: { port: 1420, strictPort: true, watch: { ignored: ["**/src-tauri/**"] } },
  // Only this checkout's tests: copies under .claude/worktrees would be counted twice.
  test: { globals: true, environment: "node", exclude: ["**/node_modules/**", "**/dist/**", ".claude/**", "design-prototypes/**", "src-tauri/**"] },
});
