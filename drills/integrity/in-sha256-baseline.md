---
id: in-sha256-baseline
type: task
lesson: integrity
controls: [SI-7, CSF PR.DS-01]
level: beginner
title: File integrity with sha256sum
target_seconds: 420
setup: |
  rm -rf /srv/web /srv/audit /home/user/evidence/changed.txt /home/user/evidence/web.sha256
  mkdir -p /srv/web/js /srv/web/css /srv/audit
  echo '<h1>Welcome</h1>'      > /srv/web/index.html
  echo 'console.log("app")'    > /srv/web/js/app.js
  echo 'body { color: #222 }'  > /srv/web/css/site.css
  echo 'User-agent: *'         > /srv/web/robots.txt
  find /srv/web -type f -exec sha256sum {} + | sort -k2 > /srv/audit/web-2026-q3.sha256
  echo '<script src="https://cdn.example.net/x.js"></script>' >> /srv/web/index.html
  rm /srv/web/robots.txt
  chmod -R a+rX /srv/web /srv/audit
cleanup: |
  rm -rf /srv/web /srv/audit /home/user/evidence/changed.txt /home/user/evidence/web.sha256
steps:
  - text: Check `/srv/web` against last quarter's baseline `/srv/audit/web-2026-q3.sha256`; save the paths that failed to `~/evidence/changed.txt`
    check: |
      diff <(printf '%s\n' /srv/web/index.html /srv/web/robots.txt) <(sed '/^$/d' /home/user/evidence/changed.txt | sort -u)
    hints:
      - "A baseline lists a SHA-256 hash for each file. Any change to a file, even one byte, changes its hash."
      - "`sha256sum --help`: `-c` reads a list of hashes and reports each file as OK or FAILED."
      - "sha256sum -c BASELINE 2>/dev/null | grep FAILED | cut -d: -f1 > FILE"
    answer: "sha256sum -c /srv/audit/web-2026-q3.sha256 2>/dev/null | grep FAILED | cut -d: -f1 > ~/evidence/changed.txt"
  - text: The change was approved. Save a new baseline of every file under `/srv/web` (full paths) to `~/evidence/web.sha256`
    check: |
      test "$(grep -c . /home/user/evidence/web.sha256)" = "$(find /srv/web -type f | wc -l)"
      grep -q ' /srv/web/index.html$' /home/user/evidence/web.sha256
      cd / && sha256sum -c --quiet /home/user/evidence/web.sha256
    hints:
      - A new baseline is the same kind of list, made from the files as they are now.
      - "`find … -exec CMD {} +` runs one command on every file found. Give `find` a full path so the list has full paths."
      - find FOLDER -type f -exec sha256sum {} + > FILE
    answer: find /srv/web -type f -exec sha256sum {} + > ~/evidence/web.sha256
warnings:
  - check: test -f /srv/audit/web-2026-q3.sha256 && grep -q robots.txt /srv/audit/web-2026-q3.sha256
    text: The old baseline changed. Keep past evidence as it was; write the new baseline to a new file.
---
SI-7 asks you to detect unauthorised changes to software and information. Last quarter someone saved
hashes of every file of the website in `/srv/audit/web-2026-q3.sha256`.

Find out what changed since then, and after the change is approved, record a new baseline.

<!-- answer -->
```sh
sha256sum -c /srv/audit/web-2026-q3.sha256 2>/dev/null | grep FAILED | cut -d: -f1 > ~/evidence/changed.txt
find /srv/web -type f -exec sha256sum {} + > ~/evidence/web.sha256
```
