import { readFile } from "node:fs/promises";
import { relative, resolve } from "node:path";
import { parseDrillVariants } from "./src/drills.ts";
import { defineConfig, type ViteDevServer, type PreviewServer } from "vite";

// Each distro image uses a .gz suffix to avoid dynamic compression on Pages, but contains plain EROFS.
function serveDistroImage(server: ViteDevServer | PreviewServer) {
  server.middlewares.use((req, res, next) => {
    // Unkernel adds ?kwb=N to range requests for individual blocks.
    if (req.url?.split("?", 1)[0].endsWith(".erofs.gz")) {
      req.headers["accept-encoding"] = "identity";
      const original = res.setHeader.bind(res);
      res.setHeader = (key, value) => key.toLowerCase() === "content-encoding" ? res : original(key, value);
    }
    next();
  });
}

export default defineConfig({
  // Relative URLs, so the build works under any GitHub Pages path.
  base: "./",
  plugins: [{
    name: "no-gzip-header-for-erofs",
    configureServer: serveDistroImage,
    configurePreviewServer: serveDistroImage,
  }, {
    name: "drill-frontmatter",
    async load(id) {
      if (!id.endsWith(".md?drill")) return;
      const path = id.slice(0, -"?drill".length);
      const variants = parseDrillVariants(await readFile(path, "utf8"), relative(resolve("drills"), path));
      return `export default ${JSON.stringify(variants)}`;
    },
  }],
  build: { target: "es2023", outDir: "dist", emptyOutDir: true },
  // unkernel finds unkernel.wasm next to its own module; keep it out of pre-bundling.
  optimizeDeps: { exclude: ["unkernel"] },
});
