---
id: lg-failed-logins
type: task
lesson: logs
controls: [AU-2, AU-3, AU-6, CIS 8.11, CSF DE.AE-02]
level: beginner
title: Failed SSH logins
target_seconds: 360
setup: |
  rm -rf /var/log/lab /home/user/evidence/failed-count.txt /home/user/evidence/failed-ips.txt
  mkdir -p /var/log/lab
  cat > /var/log/lab/auth.log <<'LOG'
  Nov 27 08:01:12 web01 sshd[2101]: Accepted publickey for deploy from 10.0.4.20 port 50122 ssh2
  Nov 27 08:14:55 web01 sshd[2140]: Failed password for invalid user admin from 203.0.113.7 port 41822 ssh2
  Nov 27 08:14:58 web01 sshd[2140]: Failed password for invalid user admin from 203.0.113.7 port 41822 ssh2
  Nov 27 08:15:03 web01 sshd[2142]: Failed password for root from 203.0.113.7 port 41830 ssh2
  Nov 27 09:02:40 web01 sudo:   deploy : TTY=pts/0 ; PWD=/home/deploy ; USER=root ; COMMAND=/usr/bin/systemctl restart nginx
  Nov 27 10:21:09 web01 sshd[2311]: Failed password for alice from 10.0.4.31 port 50991 ssh2
  Nov 27 10:21:15 web01 sshd[2311]: Accepted password for alice from 10.0.4.31 port 50991 ssh2
  Nov 27 13:47:30 web01 sshd[2502]: Failed password for invalid user oracle from 198.51.100.23 port 60100 ssh2
  Nov 27 13:47:33 web01 sshd[2502]: Failed password for invalid user oracle from 198.51.100.23 port 60100 ssh2
  Nov 27 13:47:36 web01 sshd[2502]: Failed password for invalid user test from 198.51.100.23 port 60104 ssh2
  Nov 27 13:47:39 web01 sshd[2502]: Disconnected from invalid user test 198.51.100.23 port 60104 [preauth]
  Nov 27 16:05:02 web01 sshd[2777]: Accepted publickey for deploy from 10.0.4.20 port 51200 ssh2
  LOG
  chmod 644 /var/log/lab/auth.log
cleanup: |
  rm -rf /var/log/lab /home/user/evidence/failed-count.txt /home/user/evidence/failed-ips.txt
steps:
  - text: Count the failed password attempts in `/var/log/lab/auth.log`; save just the number to `~/evidence/failed-count.txt`
    check: test "$(tr -d ' \n' < /home/user/evidence/failed-count.txt)" = 7
    hints:
      - Each failed attempt is one line containing the words `Failed password`.
      - "`grep -c` counts matching lines instead of printing them."
      - grep -c 'PATTERN' FILE > OUTPUT
    answer: grep -c 'Failed password' /var/log/lab/auth.log > ~/evidence/failed-count.txt
  - text: Save each source IP address of those failed attempts, once each, to `~/evidence/failed-ips.txt`
    check: |
      diff <(printf '%s\n' 10.0.4.31 198.51.100.23 203.0.113.7) <(sed '/^$/d' /home/user/evidence/failed-ips.txt | sort -u)
    hints:
      - "A pipeline does it in stages: keep the failed lines, cut out the address after `from`, then remove repeats."
      - "`grep -o` prints only the part of a line that matches. `sort -u` sorts and drops duplicates."
      - "grep 'PATTERN' FILE | grep -oE 'from [0-9.]+' | cut -d' ' -f2 | sort -u > OUTPUT"
    answer: "grep 'Failed password' /var/log/lab/auth.log | grep -oE 'from [0-9.]+' | cut -d' ' -f2 | sort -u > ~/evidence/failed-ips.txt"
---
AU-6 asks for regular review of audit records. Here is a day of SSH and sudo activity from a web server,
in `/var/log/lab/auth.log`.

Measure how much password guessing happened and where it came from.

<!-- answer -->
```sh
grep -c 'Failed password' /var/log/lab/auth.log > ~/evidence/failed-count.txt
grep 'Failed password' /var/log/lab/auth.log | grep -oE 'from [0-9.]+' | cut -d' ' -f2 | sort -u > ~/evidence/failed-ips.txt
```
