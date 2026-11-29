---
id: mt-noexec-scratch
type: task
lesson: mounts
controls: [CM-6, CM-7, CIS 4.1, CSF PR.PS-01]
level: practitioner
title: Lock down a scratch disk
target_seconds: 420
setup: |
  umount /mnt/scratch 2>/dev/null || true
  rm -f /srv/scratch.img /home/user/evidence/scratch-mount.txt
  dd if=/dev/zero of=/srv/scratch.img bs=1M count=8 2>/dev/null
  mkfs.ext4 -q -F /srv/scratch.img
  mkdir -p /mnt/scratch
  mount -o loop /srv/scratch.img /mnt/scratch
  chmod 1777 /mnt/scratch
cleanup: |
  umount /mnt/scratch 2>/dev/null || true
  rm -f /srv/scratch.img /home/user/evidence/scratch-mount.txt
steps:
  - text: Save the current mount options of `/mnt/scratch` to `~/evidence/scratch-mount.txt`
    check: |
      grep -q 'rw' /home/user/evidence/scratch-mount.txt
      ! grep -q noexec /home/user/evidence/scratch-mount.txt
    hints:
      - The kernel lists every mounted file system with its options; `findmnt` prints them neatly.
      - "`findmnt --help`: give it a mount point, and `-n -o OPTIONS` prints only the options."
      - findmnt -n -o OPTIONS MOUNTPOINT > FILE
    answer: findmnt -n -o OPTIONS /mnt/scratch > ~/evidence/scratch-mount.txt
  - text: Remount `/mnt/scratch` with `noexec`, `nodev` and `nosuid`, without unmounting it
    check: |
      o=$(findmnt -n -o OPTIONS /mnt/scratch)
      for opt in noexec nodev nosuid; do [[ ",$o," == *",$opt,"* ]]; done
    hints:
      - "A world-writable scratch disk is where attackers drop tools. `noexec` stops programs running from it; `nodev` and `nosuid` block device files and SUID."
      - "`man mount`: the `remount` option changes options on a mounted file system in place. It needs root."
      - sudo mount -o remount,OPT1,OPT2,OPT3 MOUNTPOINT
    answer: sudo mount -o remount,noexec,nodev,nosuid /mnt/scratch
warnings:
  - check: findmnt /mnt/scratch >/dev/null
    text: "`/mnt/scratch` is not mounted any more. Use `remount` to change options in place."
---
`/mnt/scratch` is a shared, world-writable scratch disk. CM-6 says such file systems must not allow
running programs, device files or SUID binaries.

Record how it is mounted now, then fix it without taking it offline.

<!-- answer -->
```sh
findmnt -n -o OPTIONS /mnt/scratch > ~/evidence/scratch-mount.txt
sudo mount -o remount,noexec,nodev,nosuid /mnt/scratch
```
