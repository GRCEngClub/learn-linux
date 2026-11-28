import { defineConfig } from "vite";

const noGzipHeader = () => ({
  name: "no-gzip-header-for-erofs",
  configureServer(server: { middlewares: { use: (fn: (req: any, res: any, next: () => void) => void) => void } }) {
    server.middlewares.use((req, res, next) => {
      if (req.url?.endsWith("/alpine.erofs.gz")) {
        const orig = res.setHeader.bind(res);
        res.setHeader = (k: string, v: any) => (k.toLowerCase() === "content-encoding" ? res : orig(k, v));
      }
      next();
    });
  },
});

export default defineConfig({
  // Relative URLs, so the build works under any GitHub Pages path.
  base: "./",
  plugins: [noGzipHeader()],
  build: { target: "es2023", outDir: "dist", emptyOutDir: true },
  // unkernel finds unkernel.wasm next to its own module; keep it out of pre-bundling.
  optimizeDeps: { exclude: ["unkernel"] },
});
