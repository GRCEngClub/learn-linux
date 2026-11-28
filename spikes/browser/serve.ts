// Spike: a static server like GitHub Pages: plain files with Range support,
// and no COOP/COEP headers (Pages cannot set them) unless ISOLATE=1.
// Run: node spikes/browser/serve.ts   then open http://localhost:8123/spikes/browser/
import { createServer } from "node:http";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { extname, join, normalize } from "node:path";

const ROOT = process.cwd();
const PORT = Number(process.env.PORT ?? 8123);
const ISOLATE = process.env.ISOLATE === "1";
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript",
  ".wasm": "application/wasm", ".json": "application/json", ".css": "text/css",
};

createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://x");
  let path = normalize(join(ROOT, decodeURIComponent(url.pathname)));
  if (!path.startsWith(ROOT)) return void res.writeHead(403).end();
  try {
    let st = await stat(path);
    if (st.isDirectory()) { path = join(path, "index.html"); st = await stat(path); }
    const headers: Record<string, string | number> = {
      "content-type": TYPES[extname(path)] ?? "application/octet-stream",
      "accept-ranges": "bytes", "cache-control": "no-cache",
    };
    if (ISOLATE) Object.assign(headers, { "cross-origin-opener-policy": "same-origin", "cross-origin-embedder-policy": "require-corp" });
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? "");
    if (range) {
      const start = range[1] ? Number(range[1]) : st.size - Number(range[2]);
      const end = range[1] && range[2] ? Math.min(Number(range[2]), st.size - 1) : st.size - 1;
      res.writeHead(206, { ...headers, "content-range": `bytes ${start}-${end}/${st.size}`, "content-length": end - start + 1 });
      createReadStream(path, { start, end }).pipe(res);
    } else {
      res.writeHead(200, { ...headers, "content-length": st.size });
      createReadStream(path).pipe(res);
    }
  } catch {
    res.writeHead(404).end("not found");
  }
}).listen(PORT, () => console.log(`http://localhost:${PORT}/spikes/browser/  (isolated: ${ISOLATE})`));
