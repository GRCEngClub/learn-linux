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

// Make it feel like a production server a GRC engineer would SSH into, not a demo VM: a real hostname
// (the page sets it at boot, see src/machine.ts), the usual user@host:~$ prompt, and an authorized-use
// login banner (the AC-8 system use notification, in /etc/motd and in /etc/issue.net for sshd).
await sh("echo app-prod-01 > /etc/hostname && (grep -q app-prod-01 /etc/hosts || echo '127.0.1.1 app-prod-01' >> /etc/hosts)");
// unkernel's base image forces a `~ ⇒` prompt; drop only its PS1, keep the ENV it exports for sh.
await sh("sed -i -e '/^PS1=/d' -e 's/^export PS1 /export /' /etc/profile.d/kw-prompt.sh && ! grep -q PS1 /etc/profile.d/kw-prompt.sh");
await sh(String.raw`cat > /etc/profile.d/zz-prompt.sh <<'EOF'
# The prompt most servers show: user@host:path$, green for a user and red for root (# instead of $).
if [ -n "$BASH_VERSION" ]; then
  if [ "$(id -u)" -eq 0 ]; then _c='1;31'; else _c='1;32'; fi
  PS1="\[\e[$_c""m\]\u@\h\[\e[0m\]:\[\e[1;34m\]\w\[\e[0m\]\\$ "
  unset _c
else
  PS1='\u@\h:\w\$ '
fi
EOF`);
const BANNER = [
  "Authorized use only. Activity on this system is monitored and logged.",
  "By continuing you consent to this monitoring. Disconnect now if you are not authorized.",
].join("\n");
await sh(`printf '%s\\n' '${BANNER}' > /etc/issue.net`);
// The banner is practice material, so the motd says plainly (dimmed) that none of it is true here.
const PRACTICE_NOTE = "Practice banner: nothing here is monitored or logged. This machine runs only in your browser.";
await sh(`{ printf '%s\\n\\n' '${BANNER}'; printf '  host   app-prod-01 (production)\\n  os     Alpine Linux %s\\n\\n' "$(cat /etc/alpine-release)"; printf '\\033[2m%s\\033[0m\\n\\n' '${PRACTICE_NOTE}'; } > /etc/motd`);
// sshd prints the motd once per login; the page's terminal is a login shell, so print it there,
// but not again for `sudo -i` or a nested login shell, which never show it on a real server.
await sh(String.raw`cat > /etc/profile.d/zz-motd.sh <<'EOF'
case $- in *i*) [ -z "$SUDO_USER" ] && [ "$SHLVL" = 1 ] && [ -r /etc/motd ] && cat /etc/motd ;; esac
EOF`);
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
