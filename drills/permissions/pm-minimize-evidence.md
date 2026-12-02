---
id: pm-minimize-evidence
type: task
lesson: permissions
controls: [AC-3, SI-12(1)]
level: beginner
title: Prepare a private audit extract
target_seconds: 360
setup: |
  mkdir -p /srv/lab-release-review
  cat > /srv/lab-release-review/releases.csv <<'CSV'
  event_id,date,decision,requester_email
  R-701,2026-09-30,denied,iman@example.org
  R-702,2026-10-01,approved,kai@example.org
  R-703,2026-10-02,denied,lee@example.org
  R-704,2026-10-18,denied,iman@example.org
  R-705,2026-10-31,approved,lee@example.org
  R-706,2026-11-01,denied,kai@example.org
  CSV
  chown root:user /srv/lab-release-review/releases.csv
  chmod 640 /srv/lab-release-review/releases.csv
  sha256sum /srv/lab-release-review/releases.csv > /srv/lab-release-review/source.sha256
cleanup: |
  rm -rf /srv/lab-release-review
  rm -f /home/user/evidence/october-denials.csv
steps:
  - text: Create `~/evidence/october-denials.csv` as a regular file owned by `user`. Set mode `600` before adding any records.
    check: |
      file=/home/user/evidence/october-denials.csv
      test -f "$file" && test ! -L "$file" && test "$(stat -c '%U %a' "$file")" = 'user 600'
    hints:
      - Only the owner should be able to read or write the working copy.
      - The install command can create a file with its permissions already set.
      - install -m MODE /dev/null OUTPUT
    answer: install -m 600 /dev/null ~/evidence/october-denials.csv
  - text: Fill the extract with the denied releases from October 2026. Write the header `event_id,date,decision` and one CSV row per matching event. Keep the source register intact.
    check: |
      file=/home/user/evidence/october-denials.csv
      test "$(stat -c '%U %a' "$file")" = 'user 600'
      # Report a field-count error without copying private values into the drill history.
      awk -F, 'NF != 3 || index($0, "@") { bad = 1 } END { exit bad }' "$file"
      test "$(head -n 1 "$file")" = 'event_id,date,decision'
      diff <(printf '%s\n' 'R-703,2026-10-02,denied' 'R-704,2026-10-18,denied') <(tail -n +2 "$file" | sort)
      sha256sum -c /srv/lab-release-review/source.sha256
    hints:
      - Read the header to locate the date, decision and permitted output fields.
      - This register has simple comma-separated fields. In awk, use a comma as both the input and output separator.
      - "With awk, select the header or rows matching both conditions, then print fields 1 through 3."
    answer: |
      awk -F, 'BEGIN { OFS="," } NR == 1 || ($2 ~ /^2026-10-/ && $3 == "denied") { print $1,$2,$3 }' /srv/lab-release-review/releases.csv > ~/evidence/october-denials.csv
warnings:
  - check: |
      file=/home/user/evidence/october-denials.csv
      test ! -f "$file" || ! grep -q '@' "$file"
    text: The extract contains an email address. Select only the event ID, date and decision before sharing it.
  - check: sha256sum -c /srv/lab-release-review/source.sha256
    text: The source register changed. Prepare the extract in your evidence folder and preserve the original register.
---
An auditor sampled denied release requests for October 2026. The release register at
`/srv/lab-release-review/releases.csv` also contains requester email addresses. The auditor needs
only the event ID, date and decision to match each denial to a ticket. Prepare a private working
copy with just those fields and the sampled records.

<!-- answer -->
```sh
install -m 600 /dev/null ~/evidence/october-denials.csv
awk -F, 'BEGIN { OFS="," } NR == 1 || ($2 ~ /^2026-10-/ && $3 == "denied") { print $1,$2,$3 }' /srv/lab-release-review/releases.csv > ~/evidence/october-denials.csv
```
