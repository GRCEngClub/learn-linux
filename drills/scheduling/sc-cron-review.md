---
id: sc-cron-review
type: task
lesson: scheduling
controls: [CM-7, SI-4, CIS 4.1, CSF PR.PS-01]
level: beginner
title: Review scheduled jobs
target_seconds: 360
setup: |
  rm -f /home/user/evidence/root-crontab.txt
  # Debian may have no per-user crontab for root. Alpine ships one with periodic jobs.
  if ! crontab -u root -l > /root/lab-cron-before 2>/dev/null; then
    touch /root/lab-cron-was-absent
  fi
  {
    sed '/# lab$/d' /root/lab-cron-before
    printf '%s\n' '30 1 * * * /usr/local/bin/lab-backup --to /srv/backup # lab' \
      '*/5 * * * * logger -t lab-heartbeat "running" # lab'
  } | crontab -u root -
  crontab -u root -l > /root/lab-cron-sample
cleanup: |
  if test -f /root/lab-cron-was-absent; then
    crontab -u root -r 2>/dev/null || true
  elif test -f /root/lab-cron-before; then
    crontab -u root /root/lab-cron-before
  elif crontab -u root -l >/dev/null 2>&1; then
    # Older copies of this drill tagged their fixtures without saving a baseline.
    crontab -u root -l | sed '/# lab$/d' | crontab -u root -
  fi
  rm -f /root/lab-cron-before /root/lab-cron-was-absent /root/lab-cron-sample /home/user/evidence/root-crontab.txt
steps:
  - text: Save root's crontab to `~/evidence/root-crontab.txt` before you change it.
    check: |
      file=/home/user/evidence/root-crontab.txt
      if test -f /root/lab-cron-sample; then
        diff /root/lab-cron-sample "$file"
      else
        grep -qF '198.51.100.9' "$file" && grep -qF 'lab-backup' "$file"
      fi
    hints:
      - Each user's scheduled jobs live in their crontab. Reading another user's crontab needs root.
      - The crontab utility can list a user's jobs using the list and user flags.
      - sudo crontab -u USER -l > FILE
    answer: sudo crontab -u root -l > ~/evidence/root-crontab.txt
  - text: Of the two entries tagged `# lab`, only the nightly backup was approved. Remove the other tagged entry and preserve all other jobs.
    check: |
      if test -f /root/lab-cron-sample; then
        diff <(awk '!(/# lab$/ && !/lab-backup/)' /root/lab-cron-sample) <(crontab -u root -l)
      else
        table=$(crontab -u root -l)
        grep -qF 'lab-backup' <<<"$table" && ! grep -qF '198.51.100.9' <<<"$table"
      fi
    hints:
      - Inspect the listed commands and their cadence. Identify the unapproved job among the two entries in the review.
      - The crontab utility can install a new table from standard input. Filter the existing table to retain all other entries.
      - sudo crontab -u root -l | grep -vF 'UNAPPROVED_COMMAND' | sudo crontab -u root -
    answer: |
      sudo crontab -u root -l | awk '!(/# lab$/ && !/lab-backup/)' | sudo crontab -u root -
warnings:
  - check: |
      table=$(crontab -u root -l)
      grep -qF 'lab-backup' <<<"$table"
    text: The approved nightly backup is missing. Preserve its schedule when removing the unapproved job.
---
The operations team approved a nightly backup for root's crontab. A change ticket flags a second scheduled task that has no approval. Both entries carry the comment `# lab`. Use the per-user crontab utility to capture the evidence and remove the unapproved task.

<!-- answer -->
```sh
sudo crontab -u root -l > ~/evidence/root-crontab.txt
sudo crontab -u root -l | awk '!(/# lab$/ && !/lab-backup/)' | sudo crontab -u root -
```
