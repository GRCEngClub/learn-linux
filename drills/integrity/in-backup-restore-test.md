---
id: in-backup-restore-test
type: task
lesson: integrity
controls: [CP-9(1), CIS 11.5]
level: practitioner
title: Verify a sample restore from backup
target_seconds: 420
setup: |
  rm -rf /srv/restore-test /home/user/evidence/restore-sample /home/user/evidence/restore-check.txt
  mkdir -p /srv/restore-test/{live,backups,records}
  cd /srv/restore-test/live
  printf '%s\n' 'invoice_id,total' 'INV-720,84.50' > invoices.csv
  printf '%s\n' 'customer_id,region' 'C-08,west' > customers.csv
  sha256sum invoices.csv > ../records/nightly-invoices.sha256
  tar -czf ../backups/nightly.tar.gz invoices.csv customers.csv
  printf '%s\n' 'INV-721,12.00' >> invoices.csv
cleanup: |
  rm -rf /srv/restore-test /home/user/evidence/restore-sample /home/user/evidence/restore-check.txt
steps:
  - text: Restore only `invoices.csv` from `/srv/restore-test/backups/nightly.tar.gz` into a new `~/evidence/restore-sample/` directory. Keep the current ledger in `/srv/restore-test/live/` intact.
    check: |
      cd /home/user/evidence/restore-sample
      test "$(find . -mindepth 1 -print)" = "./invoices.csv"
      test -f invoices.csv && test ! -L invoices.csv
      sha256sum -c --quiet /srv/restore-test/records/nightly-invoices.sha256
      diff /srv/restore-test/live/invoices.csv <(printf '%s\n' 'invoice_id,total' 'INV-720,84.50' 'INV-721,12.00')
    hints:
      - List the archive contents to see the exact name stored for each file.
      - "`tar -tzf ARCHIVE` lists the names. During extraction, `-C` selects the destination directory."
      - mkdir -p DESTINATION && tar -xzf ARCHIVE -C DESTINATION MEMBER
    answer: |
      mkdir -p ~/evidence/restore-sample
      tar -xzf /srv/restore-test/backups/nightly.tar.gz -C ~/evidence/restore-sample invoices.csv
  - text: In `~/evidence/restore-check.txt`, record the SHA-256 digest of the restored file and the verification result from checking it against `/srv/restore-test/records/nightly-invoices.sha256`. Run both checks from the sample directory so the report names `invoices.csv`.
    check: |
      cd /home/user/evidence/restore-sample
      sha256sum -c --quiet /srv/restore-test/records/nightly-invoices.sha256
      diff <(cat /srv/restore-test/records/nightly-invoices.sha256; printf '%s\n' 'invoices.csv: OK') <(sed '/^$/d' /home/user/evidence/restore-check.txt)
      diff /srv/restore-test/live/invoices.csv <(printf '%s\n' 'invoice_id,total' 'INV-720,84.50' 'INV-721,12.00')
    hints:
      - The backup operator recorded a digest before the ledger changed. A reviewer needs both your measured digest and the outcome of the comparison.
      - "`sha256sum FILE` prints a digest. With `-c MANIFEST`, it checks the files named in the manifest relative to your current directory."
      - "cd SAMPLE_DIR && { sha256sum FILE && sha256sum -c MANIFEST; } > REPORT"
    answer: |
      cd ~/evidence/restore-sample
      { sha256sum invoices.csv && sha256sum -c /srv/restore-test/records/nightly-invoices.sha256; } > ~/evidence/restore-check.txt
warnings:
  - check: diff /srv/restore-test/live/invoices.csv <(printf '%s\n' 'invoice_id,total' 'INV-720,84.50' 'INV-721,12.00')
    text: The live ledger changed. The current copy includes an invoice posted after the backup. Perform the restore in the sample directory.
---
Finance posted a new invoice this morning. For the quarterly recovery test, the audit team selected last night's invoice ledger as its sample. The archive also contains a customer list outside the scope of this request.

Recover the selected ledger into your evidence folder. Use the checksum that the backup operator filed separately under `/srv/restore-test/records/` to demonstrate that the recovered bytes match last night's ledger.

<!-- answer -->
```sh
mkdir -p ~/evidence/restore-sample
tar -xzf /srv/restore-test/backups/nightly.tar.gz -C ~/evidence/restore-sample invoices.csv
cd ~/evidence/restore-sample
{ sha256sum invoices.csv && sha256sum -c /srv/restore-test/records/nightly-invoices.sha256; } > ~/evidence/restore-check.txt
```
