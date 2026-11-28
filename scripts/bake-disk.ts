// Build the practice machine's data disk: Alpine with the drill tools installed, exported as the
// gzipped kwsparse template the page seeds its persistent disk from. The page has no network (the
// default Wisp proxy only serves known origins), so every tool a drill needs must be baked in here.
//
//   node scripts/bake-disk.ts        → public/data.kwsparse.gz, public/alpine.erofs.gz, .cache/data.img
//
// The validator boots .cache/data.img (in snapshot mode) so drills are tested on the same disk.
import { copyFile, mkdir, open, rm, writeFile } from "node:fs/promises";
import { readFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import {
  bundledBoot, createImageFromKwsparse, createKernel, directBackend,
  encodeKwsparse, fetchDistro, loadKernelModule, openDisk,
} from "unkernel/node";

const IMG = ".cache/data.img";
const PACKAGES = [
  "bash", "coreutils", "findutils", "grep", "util-linux", "iproute2", "nano", "less",
  "openssl", "openssh", "e2fsprogs", "acl", "shadow", "sudo", "logrotate",
  "mandoc", "apk-tools-doc", "bash-doc", "coreutils-doc", "findutils-doc", "grep-doc",
  "util-linux-doc", "iproute2-doc", "nano-doc", "less-doc", "openssl-doc", "openssh-doc",
  "e2fsprogs-doc", "acl-doc", "shadow-doc", "sudo-doc", "logrotate-doc",
];

await mkdir(".cache", { recursive: true });
await mkdir("public", { recursive: true });
await rm(IMG, { force: true });

const module = await loadKernelModule(await readFile(new URL(import.meta.resolve("unkernel/unkernel.wasm"))));
const { datadisk } = bundledBoot(module);
if (!datadisk) throw new Error("kernel has no bundled data-disk template");
await createImageFromKwsparse(IMG, datadisk);

const distro = await fetchDistro("alpine");
const vm = await createKernel({ kernel: module, distro, disks: [await openDisk(IMG)], net: directBackend(), memoryMiB: 512 });
const sh = async (script: string) => {
  const r = await vm.exec("sh", ["-c", script], { user: "root" });
  if (r.exitCode !== 0) throw new Error(`failed (${r.exitCode}): ${script}\n${r.stdout}${r.stderr}`);
  return r.stdout;
};

console.log(`installing ${PACKAGES.length} packages…`);
await sh("grep -q community /etc/apk/repositories || sed -n 's#/main$#/community#p' /etc/apk/repositories >> /etc/apk/repositories");
// Real sudo (sudoers drills need it) replaces the image's doas-based shim.
await sh(`apk update -q && apk del -q doas-sudo-shim && apk add --no-progress -q ${PACKAGES.join(" ")}`);
await sh("echo '%wheel ALL=(ALL) NOPASSWD: ALL' > /etc/sudoers.d/wheel && chmod 440 /etc/sudoers.d/wheel && visudo -c -q");
// The learner works in bash, with an evidence folder for drill output.
await sh("usermod -s /bin/bash user && install -d -o user -g user /home/user/evidence");
await sh("ssh-keygen -A -q");
await sh("rm -rf /var/cache/apk/* /tmp/*; sync");
console.log(await sh("apk info | wc -l | sed 's/$/ packages installed/'; df -h /data | tail -1"));

await vm.sync();
await vm.exec("poweroff", [], { user: "root" }).catch(() => {});
await Promise.race([vm.exited, new Promise((r) => setTimeout(r, 5000))]);

// Export only the non-zero 4 KiB blocks.
const fh = await open(IMG);
const size = (await fh.stat()).size;
const BS = 4096, CHUNK = 1 << 20;
const blocks: [number, Uint8Array][] = [];
const buf = Buffer.alloc(CHUNK);
for (let off = 0; off < size; off += CHUNK) {
  const { bytesRead } = await fh.read(buf, 0, CHUNK, off);
  for (let b = 0; b < bytesRead; b += BS) {
    const blk = buf.subarray(b, b + BS);
    if (blk.some((x) => x !== 0)) blocks.push([(off + b) / BS, Uint8Array.from(blk)]);
  }
}
await fh.close();
const gz = gzipSync(encodeKwsparse({ size, blockSize: BS, blocks }), { level: 9 });
await writeFile("public/data.kwsparse.gz", gz);
await copyFile(distro, "public/alpine.erofs.gz") // not gzipped: see src/machine.ts;
console.log(`public/data.kwsparse.gz ${(gz.length / 1048576).toFixed(1)} MiB (${blocks.length} blocks), public/alpine.erofs.gz copied`);
process.exit(0);
