---
id: ac-sudoers-least-privilege
type: task
lesson: accounts
controls: [AC-2, AC-6, CIS 6.8, CSF PR.AA-05]
level: practitioner
title: Least privilege in sudoers
target_seconds: 480
setup: |
  rm -f /etc/sudoers.d/90-backup /home/user/evidence/wheel-members.txt
  for u in alice bob svc-backup; do id "$u" >/dev/null 2>&1 || { groupdel "$u" 2>/dev/null || true; useradd -m "$u"; }; done
  usermod -aG wheel alice
  usermod -aG wheel bob
  echo 'svc-backup ALL=(ALL) NOPASSWD: ALL' > /etc/sudoers.d/90-backup
  chmod 440 /etc/sudoers.d/90-backup
cleanup: |
  rm -f /etc/sudoers.d/90-backup /home/user/evidence/wheel-members.txt
  for u in alice bob svc-backup; do userdel -r "$u" 2>/dev/null || true; groupdel "$u" 2>/dev/null || true; done
steps:
  - text: Save the members of group `wheel` (the admins) to `~/evidence/wheel-members.txt`, one name per line
    check: |
      diff <(getent group wheel | cut -d: -f4 | tr ',' '\n' | sed '/^$/d' | sort) \
           <(sed '/^$/d' /home/user/evidence/wheel-members.txt | sort -u)
      grep -qx bob /home/user/evidence/wheel-members.txt
    hints:
      - Group membership lives in `/etc/group`; each line ends with a comma-separated list of members.
      - "`getent group NAME` prints one group's line. `cut` picks a field and `tr` swaps characters."
      - getent group NAME | cut -d: -f4 | tr ',' '\n' > FILE
    answer: |
      getent group wheel | cut -d: -f4 | tr ',' '\n' > ~/evidence/wheel-members.txt
  - text: "`bob` moved to sales: remove him from `wheel`, but keep his account"
    check: |
      id bob >/dev/null
      ! [[ " $(id -nG bob) " == *' wheel '* ]]
    hints:
      - Removing someone from a group changes the group, not the user, so the account itself stays.
      - "`gpasswd --help` lists an option to delete a user from a group. It needs root, so use `sudo`."
      - sudo gpasswd -d USER GROUP
    answer: sudo gpasswd -d bob wheel
  - text: "`svc-backup` may run only `/usr/bin/rsync` as root, without a password. Fix `/etc/sudoers.d/90-backup`"
    check: |
      visudo -c -q
      grep -q '/usr/bin/rsync' <<<"$(sudo -l -U svc-backup)"
      ! grep -Eq '\) (NOPASSWD: )?ALL$' <<<"$(sudo -l -U svc-backup)"
    hints:
      - "A sudoers rule reads: WHO WHERE=(AS_WHOM) TAGS: COMMANDS. `ALL` as the command means any command at all."
      - "`sudo -l -U NAME` shows what a user may run. `sudo visudo -f FILE` edits a sudoers file and checks it before saving."
      - "echo 'USER ALL=(root) NOPASSWD: /PATH/TO/COMMAND' | sudo tee /etc/sudoers.d/FILE"
    answer: |
      echo 'svc-backup ALL=(root) NOPASSWD: /usr/bin/rsync' | sudo tee /etc/sudoers.d/90-backup
warnings:
  - check: id bob
    text: "`bob`'s account is gone. The task was to take away admin rights, not to delete the user."
  - check: visudo -c -q
    text: A sudoers file has a syntax error, which can lock everyone out of sudo. Run `sudo visudo -c` to find it.
  - check: "[[ \" $(id -nG alice) \" == *' wheel '* ]]"
    text: "`alice` is no longer in `wheel`, but only `bob` should lose admin rights."
---
An access review found two problems on this server:

- `bob` changed teams and should no longer be an admin (a member of `wheel`).
- The backup service account `svc-backup` can run *anything* as root, but it only needs `rsync`.

Save the current admin list as evidence first, then fix both.

<!-- answer -->
```sh
getent group wheel | cut -d: -f4 | tr ',' '\n' > ~/evidence/wheel-members.txt
sudo gpasswd -d bob wheel
echo 'svc-backup ALL=(root) NOPASSWD: /usr/bin/rsync' | sudo tee /etc/sudoers.d/90-backup
```
