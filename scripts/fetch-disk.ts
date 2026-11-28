// Put the pinned practice disk (disk.json) and unkernel's Alpine image in public/, checking the disk's
// SHA-256. CI runs this instead of baking, so the drills are validated on exactly the bytes members get.
//
//   node scripts/fetch-disk.ts
import { createHash } from "node:crypto";
import { copyFile, readFile, writeFile } from "node:fs/promises";
import { existsSync, mkdirSync } from "node:fs";
import { fetchDistro } from "unkernel/node";

const REPO = "GRCEngClub/learn-linux";
const FILE = "public/data.kwsparse.gz";
const disk = JSON.parse(await readFile("disk.json", "utf8")) as { tag: string; sha256: string };
const hash = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

mkdirSync("public", { recursive: true });
if (existsSync(FILE) && hash(await readFile(FILE)) === disk.sha256) {
  console.log(`${FILE} already matches ${disk.tag}`);
} else {
  const url = `https://github.com/${REPO}/releases/download/${disk.tag}/data.kwsparse.gz`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  const got = hash(bytes);
  if (got !== disk.sha256) throw new Error(`${disk.tag}: SHA-256 is ${got}, disk.json pins ${disk.sha256}`);
  await writeFile(FILE, bytes);
  console.log(`${FILE} ← ${disk.tag} (${bytes.length} bytes, SHA-256 verified)`);
}
await copyFile(await fetchDistro("alpine"), "public/alpine.erofs.gz"); // fetchDistro checks its hash; not gzipped, see src/machine.ts
console.log("public/alpine.erofs.gz copied");
