# Spike results: unkernel for learn-linux

Measured 2026-11-28 with unkernel `0.2.0-261127-3b71fa5` (Linux 7.3.4, Alpine 3.24), on a Mac.
Node 26.13.1; browser: Playwright's Chrome 158, page served without COOP/COEP (as GitHub Pages would), so the kernel runs on the page's thread with one CPU.

## Speed

| | Node | Browser, first visit | Browser, reload |
|---|---|---|---|
| Open data disk (IndexedDB) | n/a | 410 ms (seeds from the template) | 74 ms |
| Boot to first `vm.exec` | 360 ms | 191 ms | 163 ms |
| Page load to ready | n/a | 653 ms | 271 ms |
| One check (`sh -c`) | ~4 ms | ~1 ms | ~1 ms |
| 10 checks, batched | 39 ms | 12 ms | 12 ms |
| A whole drill (cleanup, setup, check, answer, check, cleanup) | n/a | 42 ms | 38 ms |
| RSA-2048 self-signed cert | 0.5 s | 0.76 s | 0.53 s |
| SUID scan of `/` | n/a | 22 ms | 21 ms |

Localhost download times; on the real site the first visit also downloads about 11 MB of kernel, 4 MB of Alpine (read lazily), and the 15.5 MB disk template.

**Persistence:** a counter in `/home/user` went from 1 to 2 across a reload. The data disk survives.

## What works

- **Baked data disk** (`spikes/bake-disk.ts`): installs the drill tools in Node with network access, then exports the disk as a gzipped kwsparse template (15.5 MiB) that the page passes to `openDataDisk()`. The page has no network (the default Wisp proxy only serves known origins), so this is how tools get in.
- Packages: bash, openssl, openssh, e2fsprogs, acl, shadow, real sudo (replacing `doas-sudo-shim`; `%wheel` NOPASSWD in `/etc/sudoers.d/wheel`), util-linux, iproute2, coreutils, findutils, logrotate.
- Confirmed: `sshd -t` / `sshd -T`, sshd listening on :22 inside the guest, openssl certificates plus a loopback TLS handshake, `noexec,nodev,nosuid` on a loop-mounted ext4 really refusing to run a program, ACLs, `useradd`/`chage`, `visudo -c`, busybox `syslogd` + `logger` → `/var/log/messages`, `crond` + `crontab`.
- `vm.exec(..., { user: "root" })` or the default `user` (uid 1000, in `wheel`): good for least-privilege drills.

## What does not

| Feature | Result | Curriculum impact |
|---|---|---|
| auditd | `Cannot open netlink audit socket`: no audit in the kernel | Drop AU-12 auditd drills (ship a sample `audit.log` to read instead) |
| SELinux / AppArmor | no `securityfs`, no LSM list | Drop AC-3(3) |
| LUKS (cryptsetup) | `Cannot initialize device-mapper` | Drop disk-encryption drills |
| journalctl / systemctl | not on Alpine (OpenRC, busybox syslogd) | Logs lesson uses `/var/log/messages`; timers lesson uses cron |
| `/proc/crypto`, `/proc/modules`, kallsyms | absent | none |

## Follow-ups

- Drop `audit` and `cryptsetup` (and check `coreutils`/`util-linux`) from the bake to shrink the 15.5 MiB template.
- The page fetches the template on every load even when the disk already exists; fetch it only on first use, or rely on HTTP caching (GitHub Pages sends ETags).
- Drill cleanup can reset to the template instead of running a script, if scripts prove fragile.
- Try Firefox and Safari (JSPI is required: Chrome/Edge 137+, Firefox 153+, Safari 27+).
