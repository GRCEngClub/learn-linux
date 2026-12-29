// Build the selected distribution's data disk with the offline drill tools, exported as the
// gzipped kwsparse template the page seeds its persistent disk from. The browser VM runs offline,
// so every tool a drill needs must be baked in here.
//
//   npm run bake             # Alpine
//   npm run bake -- debian   # Debian
//
// The validator opens the selected image in snapshot mode.
import { copyFile, mkdir, open, readFile, rm, writeFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import {
  bundledBoot, createImageFromKwsparse, createKernel, directBackend,
  encodeKwsparse, fetchDistro, loadKernelModule, openDisk,
} from "unkernel/node";
import { diskTarget, diskTargets } from "./disk-targets.ts";

const target = diskTarget(process.argv[2]);
const { image: IMG, template } = diskTargets[target];
const ALPINE_PACKAGES = [
  "bash", "coreutils", "findutils", "grep", "util-linux", "iproute2", "nano", "less",
  "openssl", "openssh", "e2fsprogs", "acl", "shadow", "sudo", "logrotate",
  "nginx", "ca-certificates",
  // Keep the offline man pages referenced by drill hints.
  "mandoc", "findutils-doc", "util-linux-doc", "openssh-doc",
];

await mkdir(".cache", { recursive: true });
await mkdir("public", { recursive: true });
await rm(IMG, { force: true });

const module = await loadKernelModule(await readFile(new URL(import.meta.resolve("unkernel/unkernel.wasm"))));
const { datadisk } = bundledBoot(module);
if (!datadisk) throw new Error("kernel has no bundled data-disk template");
await createImageFromKwsparse(IMG, datadisk);

const distro = await fetchDistro(target);
const vm = await createKernel({ kernel: module, distro, disks: [await openDisk(IMG)], net: directBackend(), memoryMiB: 512 });
const sh = async (script: string) => {
  const r = await vm.exec("sh", ["-c", script], { user: "root" });
  if (r.exitCode !== 0) throw new Error(`failed (${r.exitCode}): ${script}\n${r.stdout}${r.stderr}`);
  return r.stdout;
};

if (target === "alpine") {
  console.log("Installing Alpine drill packages…");
  await sh("grep -q community /etc/apk/repositories || sed -n 's#/main$#/community#p' /etc/apk/repositories >> /etc/apk/repositories");
  // Real sudo replaces the image's doas-based shim for the sudoers drills.
  await sh(`apk update -q && apk del -q doas-sudo-shim && apk add --no-progress -q ${ALPINE_PACKAGES.join(" ")}`);
} else {
  console.log("Installing Debian drill packages…");
  // Debian slim strips manual pages. Restore only the four referenced by drill hints.
  await sh("printf '%s\\n' 'path-include /usr/share/man/man1/find.1.gz' 'path-include /usr/share/man/man8/mount.8.gz' 'path-include /usr/share/man/man8/sshd.8.gz' 'path-include /usr/share/man/man5/sshd_config.5.gz' > /etc/dpkg/dpkg.cfg.d/zz-drill-manpages");
  // Keep downloaded indexes and packages off the persistent template.
  await sh("printf '#!/bin/sh\\nexit 101\\n' > /usr/sbin/policy-rc.d && chmod +x /usr/sbin/policy-rc.d");
  await sh("mkdir -p /tmp/apt/lists/partial /tmp/apt/archives/partial");
  const apt = "DEBIAN_FRONTEND=noninteractive apt-get -o Dir::State::lists=/tmp/apt/lists -o Dir::Cache::archives=/tmp/apt/archives -o Dir::Cache::srcpkgcache= -o Dir::Cache::pkgcache= -o Acquire::Retries=2";
  await sh(`${apt} update --error-on=any && ${apt} install -y --no-install-recommends --reinstall findutils mount openssh-server nano less cron logrotate acl man-db rsync nginx ca-certificates`);
  await sh("rm -f /usr/sbin/policy-rc.d");
  await sh("for page in find mount sshd sshd_config; do man -w \"$page\" || exit 1; done");
}
// Standardize nginx on both distributions so drills use /etc/nginx/conf.d/*.conf directly.
await sh("rm -f /etc/nginx/sites-enabled/default /etc/nginx/http.d/default.conf /etc/nginx/conf.d/*.conf && install -d -m 755 /etc/nginx/conf.d /run/nginx /var/log/nginx /usr/local/share/ca-certificates");
await sh(`cat > /etc/nginx/nginx.conf <<'EOF'
pid /run/nginx/nginx.pid;
error_log /var/log/nginx/error.log warn;
events { worker_connections 64; }
http {
  access_log off;
  include /etc/nginx/conf.d/*.conf;
}
EOF`);
await sh("nginx -t");
const adminGroup = target === "alpine" ? "wheel" : "sudo";
await sh(`echo '%${adminGroup} ALL=(ALL) NOPASSWD: ALL' > /etc/sudoers.d/${adminGroup} && chmod 440 /etc/sudoers.d/${adminGroup} && visudo -c -q`);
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
await sh(`{ printf '%s\\n\\n' '${BANNER}'; printf '  host   app-prod-01 (production)\\n  os     %s\\n\\n' "$(. /etc/os-release && echo "$PRETTY_NAME")"; printf '\\033[2m%s\\033[0m\\n\\n' '${PRACTICE_NOTE}'; } > /etc/motd`);
// sshd prints the motd once per login; the page's terminal is a login shell, so print it there,
// but not again for `sudo -i` or a nested login shell, which never show it on a real server.
await sh(String.raw`cat > /etc/profile.d/zz-motd.sh <<'EOF'
case $- in *i*) [ -z "$SUDO_USER" ] && [ "$SHLVL" = 1 ] && [ -r /etc/motd ] && cat /etc/motd ;; esac
EOF`);
await sh("rm -rf /var/cache/apk/* /tmp/apt; sync");
console.log(await sh("df -h /data | tail -1"));

await vm.sync();
await vm.exec("poweroff", [], { user: "root" }).catch(() => {});
await Promise.race([vm.exited, new Promise((r) => setTimeout(r, 5000))]);

// Export only the non-zero 4 KiB blocks.
const fh = await open(IMG);
const size = (await fh.stat()).size;
const BS = 4096, CHUNK = 1 << 20;
const blocks: [number, Uint8Array][] = [];
const buf = Buffer.alloc(CHUNK);
const zeroBlock = Buffer.alloc(BS);
for (let off = 0; off < size; off += CHUNK) {
  const { bytesRead } = await fh.read(buf, 0, CHUNK, off);
  for (let b = 0; b < bytesRead; b += BS) {
    const blk = buf.subarray(b, b + BS);
    if (!blk.equals(zeroBlock)) blocks.push([(off + b) / BS, Uint8Array.from(blk)]);
  }
}
await fh.close();
const gz = gzipSync(encodeKwsparse({ size, blockSize: BS, blocks }), { level: 9 });
await writeFile(template, gz);
const baseFile = `public/${target}.erofs.gz`;
await copyFile(distro, baseFile); // Plain EROFS with a .gz suffix to preserve byte ranges on Pages.
console.log(`${template} ${(gz.length / 1048576).toFixed(1)} MiB (${blocks.length} blocks), ${baseFile} copied`);
process.exit(0);
