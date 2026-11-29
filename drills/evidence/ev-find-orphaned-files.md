---
id: ev-find-orphaned-files
type: task
lesson: evidence
controls: [AU-6, AC-2, CSF ID.AM-07]
level: beginner
title: Files a contractor left behind
target_seconds: 300
setup: |
  rm -rf /srv/share /home/user/evidence/contractor-files.txt /home/user/evidence/recent.txt
  id contractor >/dev/null 2>&1 || { groupdel contractor 2>/dev/null || true; useradd -M -s /sbin/nologin contractor; }
  mkdir -p /srv/share/finance /srv/share/hr
  echo "q3 numbers" > /srv/share/finance/q3-report.csv
  echo "salaries"   > /srv/share/hr/salaries.csv
  echo "notes"      > /srv/share/notes.txt
  echo "old export" > /srv/share/finance/2025-export.csv
  echo "handover"   > /srv/share/hr/handover.txt
  chown contractor:contractor /srv/share/finance/q3-report.csv /srv/share/finance/2025-export.csv /srv/share/hr/handover.txt
  touch -d '60 days ago' /srv/share/finance/2025-export.csv /srv/share/notes.txt
  chmod -R a+rX /srv/share
cleanup: |
  rm -rf /srv/share /home/user/evidence/contractor-files.txt /home/user/evidence/recent.txt
  userdel contractor 2>/dev/null || true
  groupdel contractor 2>/dev/null || true
steps:
  - text: Save the full path of every file under `/srv/share` owned by `contractor` to `~/evidence/contractor-files.txt`, one per line
    check: |
      diff <(printf '%s\n' /srv/share/finance/2025-export.csv /srv/share/finance/q3-report.csv /srv/share/hr/handover.txt) \
           <(sed '/^$/d' /home/user/evidence/contractor-files.txt | sort -u)
    hints:
      - "`find` walks a folder and can filter by who owns each file. Its output can go straight into a file with `>`."
      - Read `man find` (or `find --help`) and look for the test that matches a file's owner.
      - find FOLDER -type f -user NAME > FILE
    answer: find /srv/share -type f -user contractor > ~/evidence/contractor-files.txt
  - text: Save the full path of every file under `/srv/share` changed in the last 7 days to `~/evidence/recent.txt`
    check: |
      diff <(printf '%s\n' /srv/share/finance/q3-report.csv /srv/share/hr/handover.txt /srv/share/hr/salaries.csv) \
           <(sed '/^$/d' /home/user/evidence/recent.txt | sort -u)
    hints:
      - Every file has a modification time; `find` can compare it with a number of days ago.
      - "In `man find`, look for `-mtime`: a minus sign before the number means \"less than\"."
      - find FOLDER -type f -mtime -DAYS > FILE
    answer: find /srv/share -type f -mtime -7 > ~/evidence/recent.txt
warnings:
  - check: test -z "$(find /srv/share -type f ! -user root ! -user contractor)"
    text: Some files under `/srv/share` changed owner. Evidence collection only reads; it should not change what it looks at.
---
A contractor's account is being closed. Before it goes, the auditor wants to know what they left in the
shared folder, and what in that folder changed recently.

Collect both lists as evidence. Paths must be full paths (starting with `/srv/share`), one per line.

<!-- answer -->
```sh
find /srv/share -type f -user contractor > ~/evidence/contractor-files.txt
find /srv/share -type f -mtime -7 > ~/evidence/recent.txt
```
