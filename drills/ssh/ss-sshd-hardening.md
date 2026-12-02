---
id: ss-sshd-hardening
type: task
lesson: ssh
controls: [AC-17, IA-2, CIS 4.6, CSF PR.PS-01]
level: practitioner
title: SSH server hardening
target_seconds: 480
setup: |
  install -d -m 755 /run/sshd
  rm -f /etc/ssh/sshd_config.d/50-lab.conf /home/user/evidence/sshd-effective.txt
  mkdir -p /etc/ssh/sshd_config.d
  printf '%s\n' '# Added by the vendor install script' 'PermitRootLogin yes' 'PasswordAuthentication yes' 'X11Forwarding yes' 'MaxAuthTries 10' > /etc/ssh/sshd_config.d/50-lab.conf
  sshd -t
cleanup: |
  rm -f /etc/ssh/sshd_config.d/50-lab.conf /home/user/evidence/sshd-effective.txt
steps:
  - text: Save the settings sshd will actually use (`sshd -T`) to `~/evidence/sshd-effective.txt`
    check: |
      grep -qx 'permitrootlogin yes' /home/user/evidence/sshd-effective.txt
      grep -qx 'passwordauthentication yes' /home/user/evidence/sshd-effective.txt
      test "$(wc -l < /home/user/evidence/sshd-effective.txt)" -gt 50
    hints:
      - "Config files can include other files, and the first value wins. Evidence should show the *effective* settings, not one file."
      - "`man sshd` describes the extended test mode, which prints every effective setting in lowercase. It needs root."
      - sudo sshd -T > FILE
    answer: sudo sshd -T > ~/evidence/sshd-effective.txt
  - text: "Bring sshd up to the club baseline (see the task), in `/etc/ssh/sshd_config.d/50-lab.conf`, and keep the config valid"
    check: |
      sshd -t
      t=$(sshd -T)
      grep -qx 'permitrootlogin no' <<<"$t"
      grep -qx 'passwordauthentication no' <<<"$t"
      grep -qx 'x11forwarding no' <<<"$t"
      n=$(sed -n 's/^maxauthtries //p' <<<"$t")
      test "$n" -ge 1 && test "$n" -le 4
    hints:
      - "`sshd_config.d/*.conf` is read before `sshd_config`, and for most settings the first value sshd reads wins, so fix the drop-in file."
      - "`man sshd_config` explains each setting. `sudo sshd -t` checks the syntax; `sudo sshd -T | grep NAME` shows the result."
      - sudo sed -i 's/^SETTING .*/SETTING VALUE/' /etc/ssh/sshd_config.d/50-lab.conf
    answer: |
      sudo sed -i -e 's/^PermitRootLogin .*/PermitRootLogin no/' -e 's/^PasswordAuthentication .*/PasswordAuthentication no/' \
        -e 's/^X11Forwarding .*/X11Forwarding no/' -e 's/^MaxAuthTries .*/MaxAuthTries 4/' /etc/ssh/sshd_config.d/50-lab.conf
warnings:
  - check: sshd -t
    text: "`sshd -t` reports an error: a broken config means nobody can log in after the next restart."
---
A vendor install script dropped `/etc/ssh/sshd_config.d/50-lab.conf` onto this server, and it weakens SSH.

Save the effective sshd settings as evidence, then bring the server up to the club baseline:

- no root login over SSH
- no password logins (keys only)
- no X11 forwarding
- at most 4 authentication attempts per connection

<!-- answer -->
```sh
sudo sshd -T > ~/evidence/sshd-effective.txt
sudo sed -i -e 's/^PermitRootLogin .*/PermitRootLogin no/' -e 's/^PasswordAuthentication .*/PasswordAuthentication no/' \
  -e 's/^X11Forwarding .*/X11Forwarding no/' -e 's/^MaxAuthTries .*/MaxAuthTries 4/' /etc/ssh/sshd_config.d/50-lab.conf
```
