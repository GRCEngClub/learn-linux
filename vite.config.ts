import { defineConfig } from "vite";

export default defineConfig({
  // Relative URLs, so the build works under any GitHub Pages path.
  base: "./",
  build: { target: "es2023", outDir: "dist", emptyOutDir: true },
  // unkernel finds unkernel.wasm next to its own module; keep it out of pre-bundling.
  optimizeDeps: { exclude: ["unkernel"] },
});
