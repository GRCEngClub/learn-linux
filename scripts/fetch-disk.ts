// Materialize each pinned practice template and its SDK-matched read-only distro in public/.
// CI validates the same disk bytes served to learners.
import { createHash } from "node:crypto";
import { copyFile, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { basename } from "node:path";
import { fetchDistro } from "unkernel/node";
import { ALPINE_SINGLE_CHUNK_BYTES } from "../src/distros.ts";
import { diskTargets, type DiskTarget } from "./disk-targets.ts";

const REPO = "GRCEngClub/learn-linux";
const hash = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
await mkdir("public", { recursive: true });

async function fetchPracticeDisk(target: DiskTarget) {
  const { template, manifest } = diskTargets[target];
  const disk = JSON.parse(await readFile(manifest, "utf8")) as { tag: string; sha256: string; bundled?: boolean };
  if (existsSync(template) && hash(await readFile(template)) === disk.sha256) {
    console.log(`${template} already matches ${disk.tag}`);
  } else {
    const filename = basename(template);
    let bytes: Uint8Array;
    if (disk.bundled) {
      bytes = await readFile(`templates/${filename}`);
    } else {
      const url = `https://github.com/${REPO}/releases/download/${disk.tag}/${filename}`;
      const res = await fetch(url);
      if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
      bytes = new Uint8Array(await res.arrayBuffer());
    }
    if (hash(bytes) !== disk.sha256) throw new Error(`${filename}: SHA-256 does not match ${manifest}`);
    await writeFile(template, bytes);
    console.log(`${template} ← ${disk.tag} (${bytes.length} bytes, SHA-256 verified)`);
  }
  const baseFile = `public/${target}.erofs.gz`;
  await copyFile(await fetchDistro(target), baseFile); // Plain EROFS; see vite.config.ts.
  const { size } = await stat(baseFile);
  if (target === "alpine" && size > ALPINE_SINGLE_CHUNK_BYTES) {
    throw new Error(`${baseFile} is ${size} bytes, exceeding ALPINE_SINGLE_CHUNK_BYTES (${ALPINE_SINGLE_CHUNK_BYTES}); raise it in src/distros.ts`);
  }
  console.log(`${baseFile} copied (${size} bytes)`);
}

await fetchPracticeDisk("alpine");
await fetchPracticeDisk("debian");
