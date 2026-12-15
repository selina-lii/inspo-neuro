import react from "@vitejs/plugin-react";
import { existsSync, readdirSync, realpathSync } from "node:fs";
import { defineConfig } from "vite";

// modules are symlinked into plugins/: served from where they live, resolving imports from where they are linked
const PLUGINS = existsSync("plugins") ? readdirSync("plugins").map((d) => realpathSync(`plugins/${d}`)) : [];

// Fixed port for a later Tauri wrapper; /api goes to the Python server.
export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  resolve: { preserveSymlinks: true },
  server: {
    port: Number(process.env.NEUROMAP_WEB_PORT ?? 5174),
    strictPort: true,
    proxy: { "/api": `http://127.0.0.1:${process.env.NEUROMAP_API_PORT ?? 8765}` },
    fs: { allow: [".", ...PLUGINS] },
  },
});
