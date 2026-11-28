// Spike: bake a data disk with the drill tools preinstalled, so the browser
// page (which has no network) never needs `apk add`. Then probe the tools
// and features that need them (sshd, openssl, mkfs + mount options, auditd,
// cryptsetup) and export the disk as a gzipped kwsparse template.
// Run: node spikes/bake-disk.ts
import { open, readFile, rm, writeFile, mkdir, stat } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import {
  bundledBoot, createImageFromKwsparse, createKernel, directBackend,
  encodeKwsparse, fetchDistro, loadKernelModule, openDisk,
} from "unkernel";

const IMG = "spikes/out/data.img";
const OUT = "spikes/browser/public/data.kwsparse.gz";
const PACKAGES = ["bash", "openssl", "openssh", "e2fsprogs", "acl", "shadow", "sudo", "audit",
  "cryptsetup", "util-linux", "iproute2", "coreutils", "findutils", "logrotate"];

await mkdir("spikes/out", { recursive: true });
await mkdir("spikes/browser/public", { recursive: true });
await rm(IMG, { force: true });

const kernelPath = new URL(import.meta.resolve("unkernel/unkernel.wasm"));
const module = await loadKernelModule(await readFile(kernelPath));
const { datadisk } = bundledBoot(module);
if (!datadisk) throw new Error("kernel has no bundled data-disk template");
const created = await createImageFromKwsparse(IMG, datadisk);
console.log(`blank data disk: ${mib(created.size)} (${created.blocks} blocks stored)`);

const vm = await createKernel({
  kernel: module,
  distro: await fetchDistro("alpine"),
  disks: [await openDisk(IMG)],
  net: directBackend(),
  memoryMiB: 512,
});
const sh = (script: string, user = "root") => vm.exec("sh", ["-c", script], { user });
await sh("true");

let t = performance.now();
await sh("grep -q community /etc/apk/repositories || sed -n 's#/main$#/community#p' /etc/apk/repositories >> /etc/apk/repositories; cat /etc/apk/repositories");
const add = await sh(`apk update -q 2>&1 | tail -1; apk del -q doas-sudo-shim 2>&1; apk add --no-progress -q ${PACKAGES.join(" ")} 2>&1 | tail -5`);
console.log(`apk add (${PACKAGES.length} pkgs): exit ${add.exitCode} in ${s(performance.now() - t)}\n${add.stdout.trim()}`);

await sh("echo '%wheel ALL=(ALL) NOPASSWD: ALL' > /etc/sudoers.d/wheel && chmod 440 /etc/sudoers.d/wheel");
const probes: Record<string, string> = {
  "real sudo (root)": "sudo -V | head -1; sudo -n -l 2>&1 | tail -2; sudo -n id -u",
  "tools now": ["bash", "openssl", "sshd", "ssh-keygen", "mkfs.ext4", "getfacl", "visudo", "useradd", "chage",
    "auditctl", "cryptsetup", "ss"].map((x) => `command -v ${x} >/dev/null && printf '+%s ' ${x} || printf -- '-%s ' ${x}`).join(";"),
  "loop + noexec/nodev/nosuid": "rm -f /tmp/l.img; dd if=/dev/zero of=/tmp/l.img bs=1M count=8 2>/dev/null && mkfs.ext4 -q -F /tmp/l.img && mkdir -p /mnt/l && mount -o loop,noexec,nodev,nosuid /tmp/l.img /mnt/l && grep /mnt/l /proc/mounts && cp /bin/busybox /mnt/l/x && (/mnt/l/x true && echo EXEC-ALLOWED || echo exec-denied); umount /mnt/l",
  "openssl self-signed cert": "cd /tmp && openssl req -x509 -newkey rsa:2048 -nodes -keyout k.pem -out c.pem -days 30 -subj /CN=lab 2>&1 | tail -1; openssl x509 -in c.pem -noout -subject -enddate",
  "openssl s_server/s_client (loopback TLS)": "cd /tmp && (openssl s_server -accept 4433 -cert c.pem -key k.pem -quiet >/dev/null 2>&1 &) ; sleep 2; echo | openssl s_client -connect 127.0.0.1:4433 -brief 2>&1 | head -4; pkill -f s_server",
  "sshd -t / -T (config test)": "ssh-keygen -A >/dev/null && sshd -t && echo config-ok; sshd -T 2>/dev/null | grep -E '^(permitrootlogin|passwordauthentication|x11forwarding) '",
  "sshd runs, ssh to localhost": "/usr/sbin/sshd && sleep 1 && (ss -ltn 2>/dev/null || netstat -ltn) | grep ':22 '; ssh -o BatchMode=yes -o StrictHostKeyChecking=no localhost true 2>&1 | tail -1; pkill sshd",
  "acl on files": "touch /tmp/a && setfacl -m u:user:r /tmp/a && getfacl -p /tmp/a | grep user:",
  "useradd / chage / visudo -c": "useradd -m alice && chage -M 90 alice && chage -l alice | grep -i 'maximum'; visudo -c",
  "auditctl": "auditctl -s 2>&1 | head -3; auditctl -l 2>&1 | head -2",
  "cryptsetup": "dd if=/dev/zero of=/tmp/c.img bs=1M count=20 2>/dev/null; echo -n pw | cryptsetup luksFormat --batch-mode --pbkdf pbkdf2 --pbkdf-force-iterations 1000 /tmp/c.img - 2>&1 | tail -2; echo -n pw | cryptsetup open /tmp/c.img c --key-file - 2>&1 | tail -2",
  "syslogd + logger": "syslogd 2>&1; sleep 1; logger -t drill 'hello evidence'; sleep 1; tail -2 /var/log/messages",
  "crond + crontab": "echo '* * * * * echo tick >> /tmp/tick' | crontab - && crontab -l && (crond 2>&1; pgrep crond >/dev/null && echo crond-running)",
  "sha256sum speed (20 MiB)": "dd if=/dev/urandom of=/tmp/r bs=1M count=20 2>/dev/null; time sha256sum /tmp/r 2>&1",
};
for (const [name, script] of Object.entries(probes)) {
  t = performance.now();
  const r = await sh(script);
  console.log(`\n## ${name} (exit ${r.exitCode}, ${s(performance.now() - t)})\n${(r.stdout + r.stderr).trim()}`);
}

// Undo probe side effects that should not ship in the template.
await sh("userdel -r alice 2>/dev/null; crontab -r 2>/dev/null; pkill crond; pkill syslogd; rm -rf /tmp/* /mnt/l; apk cache clean 2>/dev/null; true");
await vm.sync();
await vm.exec("poweroff", [], { user: "root" }).catch(() => {});
await Promise.race([vm.exited, new Promise((r) => setTimeout(r, 5000))]);

// Export the disk as a sparse template (only non-zero 4 KiB blocks).
const fh = await open(IMG);
const size = (await fh.stat()).size;
const BS = 4096, CHUNK = 1 << 20;
const stored: [number, Uint8Array][] = [];
const buf = Buffer.alloc(CHUNK);
for (let off = 0; off < size; off += CHUNK) {
  const { bytesRead } = await fh.read(buf, 0, CHUNK, off);
  for (let b = 0; b < bytesRead; b += BS) {
    const blk = buf.subarray(b, b + BS);
    if (blk.some((x) => x !== 0)) stored.push([(off + b) / BS, Uint8Array.from(blk)]);
  }
}
await fh.close();
const sparse = encodeKwsparse({ size, blockSize: BS, blocks: stored });
const gz = gzipSync(sparse, { level: 9 });
await writeFile(OUT, gz);
console.log(`\ndisk ${mib(size)}, ${stored.length} blocks → kwsparse ${mib(sparse.length)} → gzip ${mib(gz.length)} at ${OUT}`);
console.log(`image file on disk (sparse): ${mib((await stat(IMG)).blocks * 512)}`);
process.exit(0);

function s(x: number) { return `${(x / 1000).toFixed(2)} s`; }
function mib(x: number) { return `${(x / 1048576).toFixed(1)} MiB`; }
