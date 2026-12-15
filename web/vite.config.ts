import react from "@vitejs/plugin-react";
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, symlinkSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig } from "vite";

// modules listed in ../plugins.json live in their repo's checkout (beside neuromap unless <REPO>_ROOT, e.g. NEUROPY_ROOT): linked in on start
mkdirSync("plugins", { recursive: true });
for (const [id, m] of Object.entries(JSON.parse(readFileSync("../plugins.json", "utf8")) as Record<string, { repo: string; web?: string }>)) {
  const at = `plugins/${id}`;
  const repo = resolve(process.env[`${m.repo.toUpperCase()}_ROOT`] ?? `../../${m.repo}`);
  if (m.web && !existsSync(at) && !isLink(at)) symlinkSync(resolve(repo, m.web), at, "dir");
}
function isLink(p: string) {
  try { return lstatSync(p).isSymbolicLink(); } catch { return false; }
}

// modules are symlinked into plugins/: served from where they live, resolving imports from where they are linked
const PLUGINS = existsSync("plugins") ? readdirSync("plugins").map((d) => realpathSync(`plugins/${d}`)) : [];

// Fixed port for a later Tauri wrapper; /api goes to the Python server.
export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  // a module with its own node_modules (probemaker builds alone too) must still share the app's React
  resolve: { preserveSymlinks: true, dedupe: ["react", "react-dom"] },
  server: {
    port: Number(process.env.NEUROMAP_WEB_PORT ?? 5174),
    strictPort: true,
    proxy: { "/api": `http://127.0.0.1:${process.env.NEUROMAP_API_PORT ?? 8765}` },
    fs: { allow: [".", ...PLUGINS] },
  },
});
