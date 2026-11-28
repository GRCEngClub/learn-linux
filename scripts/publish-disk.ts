// Publish the baked practice disk as a GitHub Release asset and pin it in disk.json.
//
//   npm run bake && npm run validate && node scripts/publish-disk.ts
//
// The release tag is named after the template's SHA-256, so a tag always means the same bytes. The page
// derives DISK_VERSION from that hash, which moves every member onto a new disk once, on their next visit.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const REPO = "GRCEngClub/learn-linux";
const FILE = "public/data.kwsparse.gz";

const bytes = readFileSync(FILE);
const sha256 = createHash("sha256").update(bytes).digest("hex");
const tag = `disk-${sha256.slice(0, 12)}`;
const unkernel = JSON.parse(readFileSync("package.json", "utf8")).dependencies.unkernel;
const gh = (...args: string[]) => execFileSync("gh", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

let exists = true;
try { gh("release", "view", tag, "-R", REPO); } catch { exists = false; }
if (exists) {
  console.log(`${tag} is already published; pinning it.`);
} else {
  const commit = execFileSync("git", ["rev-parse", "--short", "HEAD"], { encoding: "utf8" }).trim();
  const notes = [
    "The practice machine's data disk: Alpine with the drill tools installed, as the gzipped kwsparse",
    "template the page seeds each member's disk from.",
    "",
    `- SHA-256: \`${sha256}\``,
    `- Size: ${bytes.length} bytes`,
    `- Baked by \`scripts/bake-disk.ts\` at ${commit}, unkernel ${unkernel}`,
  ].join("\n");
  gh("release", "create", tag, FILE, "-R", REPO, "--title", `Practice disk ${tag}`, "--notes", notes, "--latest=false");
  console.log(`published ${tag}`);
}
writeFileSync("disk.json", JSON.stringify({ tag, sha256, bytes: bytes.length, unkernel }, null, 2) + "\n");
console.log("wrote disk.json; commit it to deploy this disk");
