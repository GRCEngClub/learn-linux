---
id: pm-world-writable
type: task
lesson: permissions
controls: [AC-3, CM-6, CIS 3.3, CSF PR.AA-05]
level: beginner
title: World-writable payroll files
target_seconds: 300
setup: |
  rm -rf /srv/payroll /home/user/evidence/world-writable.txt
  mkdir -p /srv/payroll/2026
  for f in employees.csv bank-details.csv 2026/january.csv 2026/february.csv README; do echo data > "/srv/payroll/$f"; done
  chmod 644 /srv/payroll/employees.csv /srv/payroll/2026/january.csv /srv/payroll/README
  chmod 666 /srv/payroll/bank-details.csv /srv/payroll/2026/february.csv
cleanup: |
  rm -rf /srv/payroll /home/user/evidence/world-writable.txt
steps:
  - text: Save the full path of every world-writable file under `/srv/payroll` to `~/evidence/world-writable.txt`
    check: |
      diff <(printf '%s\n' /srv/payroll/2026/february.csv /srv/payroll/bank-details.csv) \
           <(sed '/^$/d' /home/user/evidence/world-writable.txt | sort -u)
    hints:
      - "World-writable means the last digit of the mode has the write bit (2): anyone on the machine can change the file."
      - "`ls -l` shows modes as letters (`-rw-rw-rw-`). `man find` describes `-perm`; a minus before the mode means \"at least these bits\"."
      - find FOLDER -type f -perm -0002 > FILE
    answer: find /srv/payroll -type f -perm -0002 > ~/evidence/world-writable.txt
  - text: Take write permission away from "others" on those files, without deleting them
    check: test -z "$(find /srv/payroll -type f -perm -0002)"
    hints:
      - "`chmod` can add or remove a single permission for a single class: `u` (owner), `g` (group) or `o` (others)."
      - The files belong to root, so `chmod` needs `sudo`. `find … -exec` can run it on each file it finds.
      - sudo chmod o-w FILE...
    answer: sudo find /srv/payroll -type f -perm -0002 -exec chmod o-w {} +
warnings:
  - check: test -f /srv/payroll/bank-details.csv && test -f /srv/payroll/2026/february.csv
    text: A payroll file is missing. Fix permissions; never delete evidence or data.
  - check: test "$(stat -c %a /srv/payroll/employees.csv)" = 644
    text: "`employees.csv` changed, but it was already fine (644). Change only the world-writable files."
---
CM-6 baseline: no file under `/srv/payroll` may be writable by every user on the machine.

Record which files break the rule (that list is your evidence), then fix them.

<!-- answer -->
```sh
find /srv/payroll -type f -perm -0002 > ~/evidence/world-writable.txt
sudo find /srv/payroll -type f -perm -0002 -exec chmod o-w {} +
```
