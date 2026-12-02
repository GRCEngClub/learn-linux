---
id: ac-recertify-close-approvers
type: task
lesson: accounts
controls: [AC-2, AC-6, CIS 6.8, CSF PR.AA-05]
level: practitioner
title: Recertify month-end approvers
target_seconds: 420
setup: |
  mkdir -p /srv/close-review
  printf '%s\n' fin-inez fin-mara > /srv/close-review/approved.txt
  chmod 444 /srv/close-review/approved.txt
  for role in close-approvers invoice-readers; do getent group "$role" >/dev/null || groupadd "$role"; done
  for account in fin-mara fin-sol fin-inez fin-dev; do
    id "$account" >/dev/null 2>&1 || useradd -M -N -g users "$account"
    usermod -aG close-approvers,invoice-readers "$account"
  done
  rm -f /home/user/evidence/close-exceptions.txt
cleanup: |
  rm -f /home/user/evidence/close-exceptions.txt /srv/close-review/approved.txt
  rmdir /srv/close-review 2>/dev/null || true
  for account in fin-mara fin-sol fin-inez fin-dev; do userdel "$account" 2>/dev/null || true; done
  for role in close-approvers invoice-readers; do groupdel "$role" 2>/dev/null || true; done
steps:
  - text: Compare the current members of `close-approvers` with `/srv/close-review/approved.txt`. Save every member missing from the approved roster to `~/evidence/close-exceptions.txt`, one login per line.
    check: |
      diff <(printf '%s\n' fin-dev fin-sol) <(sed '/^$/d' /home/user/evidence/close-exceptions.txt | sort -u)
    hints:
      - The owner provided one approved login per line. Put the group members into the same format before comparing the two lists.
      - The last field of `getent group close-approvers` lists the supplementary members. Split it on commas. The `comm` command compares two sorted lists.
      - |-
        comm -23 <(getent group GROUP | cut -d: -f4 | tr ',' '\n' | sort) <(sort ROSTER) > REPORT
    answer: |
      comm -23 <(getent group close-approvers | cut -d: -f4 | tr ',' '\n' | sort) <(sort /srv/close-review/approved.txt) > ~/evidence/close-exceptions.txt
  - text: Remove each extra membership from `close-approvers`. Keep the approved group members, all four accounts, and their `invoice-readers` access.
    check: |
      diff <(printf '%s\n' fin-inez fin-mara) <(getent group close-approvers | cut -d: -f4 | tr ',' '\n' | sort -u)
      for account in fin-mara fin-sol fin-inez fin-dev; do
        groups=$(id -nG "$account")
        [[ " $groups " == *' invoice-readers '* ]]
        case "$account" in
          fin-sol|fin-dev) [[ " $groups " != *' close-approvers '* ]] ;;
        esac
      done
      diff <(printf '%s\n' fin-inez fin-mara) <(sort -u /srv/close-review/approved.txt)
    hints:
      - Each exception is an active employee. Change the specific group membership and preserve the employee's other access.
      - Use `gpasswd --help` to find the option for removing one account from one group. Inspect the resulting access with `id -nG LOGIN`.
      - sudo gpasswd -d LOGIN close-approvers
    answer: |
      while read -r account; do sudo gpasswd -d "$account" close-approvers; done < ~/evidence/close-exceptions.txt
warnings:
  - check: |
      for account in fin-mara fin-sol fin-inez fin-dev; do
        groups=$(id -nG "$account")
        [[ " $groups " == *' invoice-readers '* ]]
      done
    text: A finance account or its invoice-reading access is missing. The review covers only month-end approval rights.
  - check: |
      diff <(printf '%s\n' fin-inez fin-mara) <(sort -u /srv/close-review/approved.txt)
    text: The owner's approved roster changed. It is the source of authorization for this review.
---
The finance owner has signed off on who may approve the month-end close. The approval tool grants that role through the supplementary group `close-approvers`. The four finance staff still need to read invoices.

Use the owner's roster to identify excess approval rights, save the exceptions for the review ticket, and bring the live group into line.

<!-- answer -->
```sh
comm -23 <(getent group close-approvers | cut -d: -f4 | tr ',' '\n' | sort) <(sort /srv/close-review/approved.txt) > ~/evidence/close-exceptions.txt
while read -r account; do sudo gpasswd -d "$account" close-approvers; done < ~/evidence/close-exceptions.txt
```
