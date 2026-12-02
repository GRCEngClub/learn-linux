---
id: ev-change-approvals
type: task
lesson: evidence
controls: [CM-3]
level: practitioner
title: Did production changes have prior approval?
target_seconds: 600
setup: |
  rm -f /home/user/evidence/deployed-changes.txt /home/user/evidence/change-exceptions.txt
  install -d -m 755 /srv/change-review
  cd /srv/change-review
  cat > deployments.csv <<'DATA'
  change_id,environment,result,event_utc
  CHG-301,production,deployed,2026-06-01T08:30Z
  CHG-302,staging,deployed,2026-06-01T08:40Z
  CHG-303,production,deployed,2026-06-01T09:05Z
  CHG-304,production,cancelled,2026-06-01T09:12Z
  CHG-305,production,deployed,2026-06-01T09:27Z
  CHG-306,production,deployed,2026-06-01T09:34Z
  CHG-307,production,deployed,2026-06-01T09:50Z
  DATA
  cat > decisions.csv <<'DATA'
  change_id,decision,decision_utc
  CHG-307,approved,2026-05-31T16:40Z
  CHG-305,rejected,2026-06-01T08:50Z
  CHG-301,approved,2026-06-01T07:45Z
  CHG-306,approved,2026-06-01T10:05Z
  DATA
  sha256sum deployments.csv decisions.csv > exports.sha256
cleanup: |
  rm -rf /srv/change-review
  rm -f /home/user/evidence/deployed-changes.txt /home/user/evidence/change-exceptions.txt
steps:
  - text: Save the change IDs deployed to production in this sample to `~/evidence/deployed-changes.txt`, one ID per line.
    check: |
      diff <(printf '%s\n' CHG-301 CHG-303 CHG-305 CHG-306 CHG-307) \
           <(sed '/^$/d' /home/user/evidence/deployed-changes.txt | sort -u)
    hints:
      - Start from the deployment export so a change missing from the approval register still enters the sample.
      - "`head` shows the column names. Use `awk -F,` to read these comma-separated fields."
      - "Match both fields in one condition: `$2 == \"production\" && $3 == \"deployed\"`. Print the change ID."
    answer: |
      awk -F, '$2 == "production" && $3 == "deployed" {print $1}' /srv/change-review/deployments.csv > ~/evidence/deployed-changes.txt
  - text: Save each exception to `~/evidence/change-exceptions.txt` as a change ID and reason separated by a space. Use `missing`, `rejected`, or `late`. Omit changes approved before deployment.
    check: |
      diff <(printf '%s\n' 'CHG-303 missing' 'CHG-305 rejected' 'CHG-306 late') \
           <(awk 'NF {$1=$1; print}' /home/user/evidence/change-exceptions.txt | sort -u)
    hints:
      - For each deployed production change, find its decision by ID. Check the decision and when it was recorded.
      - The timestamps all use the same UTC format, so their text sorts in chronological order.
      - "In `awk`, read the decisions first. Store each decision and time by change ID, then look them up while reading deployments."
    answer: |
      cd /srv/change-review
      awk -F, '
        NR == FNR {decision[$1]=$2; decided_at[$1]=$3; next}
        $2 == "production" && $3 == "deployed" {
          if (!($1 in decision)) print $1, "missing"
          else if (decision[$1] == "rejected") print $1, "rejected"
          else if (decided_at[$1] >= $4) print $1, "late"
        }
      ' decisions.csv deployments.csv > ~/evidence/change-exceptions.txt
warnings:
  - check: cd /srv/change-review && sha256sum -c exports.sha256
    text: A source export changed. Preserve the deployment and decision records and write findings under `~/evidence/`.
---
The change board requires approval before every production deployment. A reviewer has given you two frozen exports in `/srv/change-review`. The release system recorded what happened in `deployments.csv`. The board recorded one final decision per reviewed change in `decisions.csv`.

Reconcile deployed production changes by change ID. Report a missing decision, a rejection, or an approval recorded at or after deployment. The reviewer needs both the sample you tested and the exceptions to follow up.

<!-- answer -->
```sh
cd /srv/change-review
awk -F, '$2 == "production" && $3 == "deployed" {print $1}' deployments.csv > ~/evidence/deployed-changes.txt
awk -F, '
  NR == FNR {decision[$1]=$2; decided_at[$1]=$3; next}
  $2 == "production" && $3 == "deployed" {
    if (!($1 in decision)) print $1, "missing"
    else if (decision[$1] == "rejected") print $1, "rejected"
    else if (decided_at[$1] >= $4) print $1, "late"
  }
' decisions.csv deployments.csv > ~/evidence/change-exceptions.txt
```
