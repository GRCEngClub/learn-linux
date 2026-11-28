// Spike: boot unkernel's Alpine in Node, time boot and checks, and probe
// which tools and kernel features the drills could rely on.
// Run: node spikes/node-probe.ts
import { createKernel, fetchDistro } from "unkernel";

const t0 = performance.now();
const distro = await fetchDistro("alpine");
const tFetch = performance.now();
const vm = await createKernel({ distro });
const first = await vm.exec("true", []); // waits for the guest to be ready
const tBoot = performance.now();
console.log(`fetchDistro ${ms(tFetch - t0)}  boot→first exec ${ms(tBoot - tFetch)}  (exit ${first.exitCode})`);

const sh = (script: string, user = "root") => vm.exec("sh", ["-c", script], { user });

// 1. Latency of one small check, repeated.
const lat: number[] = [];
for (let i = 0; i < 10; i++) {
  const t = performance.now();
  await sh("test -f /etc/passwd");
  lat.push(performance.now() - t);
}
console.log(`single check: median ${ms(median(lat))}, min ${ms(Math.min(...lat))}, max ${ms(Math.max(...lat))}`);

// 2. Ten checks: one exec each vs. one batched exec (with output markers).
const checks = Array.from({ length: 10 }, (_, i) => `grep -q root /etc/passwd && test ${i} -ge 0`);
let t = performance.now();
for (const c of checks) await sh(c);
const tSeq = performance.now() - t;
t = performance.now();
const batch = checks.map((c, i) => `( ${c} ) >/dev/null 2>&1; echo "@@LL-CHECK ${i} $?"`).join("\n");
const out = await sh(batch);
const tBatch = performance.now() - t;
console.log(`10 checks: sequential ${ms(tSeq)}, batched ${ms(tBatch)}  (${out.stdout.split("\n").filter(Boolean).length} results)`);

// 3. Which user-space tools exist (no network in the browser, so no apk add).
const tools = ["sudo", "su", "openssl", "sha256sum", "find", "grep", "awk", "sed", "stat", "getfacl",
  "journalctl", "logger", "syslogd", "crond", "crontab", "systemctl", "sshd", "ssh", "ssh-keygen",
  "auditctl", "auditd", "ausearch", "getenforce", "aa-status", "cryptsetup", "losetup", "mkfs.ext4",
  "mount", "useradd", "adduser", "chage", "passwd", "visudo", "apk", "lsof", "ss", "ps", "less", "vi", "bash"];
const have = await sh(tools.map((x) => `command -v ${x} >/dev/null && echo "+ ${x}" || echo "- ${x}"`).join("; "));
console.log("tools:", have.stdout.trim().split("\n").join("  "));

// 4. Kernel features behind the ❓ rows.
const probes: Record<string, string> = {
  "whoami default": "id",
  "kernel": "uname -r",
  "os": ". /etc/os-release; echo $PRETTY_NAME",
  "audit (kernel)": "ls /proc/self/loginuid /proc/self/sessionid 2>&1; grep -c audit /proc/kallsyms 2>/dev/null || echo no-kallsyms",
  "LSMs": "cat /sys/kernel/security/lsm 2>&1 || (mount -t securityfs none /sys/kernel/security 2>&1 && cat /sys/kernel/security/lsm 2>&1)",
  "device-mapper": "ls /dev/mapper 2>&1; grep -w -e device-mapper -e misc /proc/devices; grep dm_ /proc/modules 2>&1 | head -3",
  "crypto aes/xts": "grep -E '^name' /proc/crypto | sort -u | tr '\\n' ' '",
  "loop + mount opts": "dd if=/dev/zero of=/tmp/l.img bs=1M count=8 2>/dev/null && mkfs.ext4 -q /tmp/l.img && mkdir -p /mnt/l && mount -o loop,noexec,nodev,nosuid /tmp/l.img /mnt/l && grep /mnt/l /proc/mounts; umount /mnt/l",
  "filesystems": "tr '\\n' ' ' < /proc/filesystems",
  "init / pid1": "cat /proc/1/comm; ls /etc/init.d 2>/dev/null | tr '\\n' ' '",
  "/var/log": "ls -la /var/log",
};
for (const [name, script] of Object.entries(probes)) {
  const r = await sh(script);
  console.log(`\n## ${name} (exit ${r.exitCode})\n${(r.stdout + r.stderr).trim()}`);
}

// 5. Running as the unprivileged user (least-privilege drills).
const u = await sh("id; sudo -n id 2>&1", "user");
console.log(`\n## as user\n${u.stdout.trim()}`);

await vm.exec("poweroff", [], { user: "root" }).catch(() => {});
await Promise.race([vm.exited, new Promise((r) => setTimeout(r, 3000))]);
process.exit(0);

function ms(x: number) { return `${x.toFixed(0)} ms`; }
function median(xs: number[]) { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; }
