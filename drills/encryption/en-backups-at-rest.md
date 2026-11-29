---
id: en-backups-at-rest
type: task
lesson: encryption
controls: [SC-28, CIS 3.11, CSF PR.DS-11]
level: beginner
title: Encrypt backups at rest
target_seconds: 480
setup: |
  install -d -o user -m 700 /srv/backup-audit
  install -d -m 700 /root/backup-audit
  printf '%s\n' 'CREATE TABLE invoices (id INTEGER);' > /srv/backup-audit/invoices.sql
  printf '%s\n' 'CREATE TABLE customers (id INTEGER);' > /srv/backup-audit/customers.sql
  chown user /srv/backup-audit/*.sql
  chmod 600 /srv/backup-audit/*.sql
  (umask 077; openssl rand -hex 32 > /srv/backup-audit.key)
  chown user /srv/backup-audit.key
  cd /srv/backup-audit
  sha256sum customers.sql invoices.sql > /root/backup-audit/originals.sha256
cleanup: |
  rm -rf /srv/backup-audit /root/backup-audit
  rm -f /srv/backup-audit.key /home/user/evidence/plaintext-backups.txt
steps:
  - text: Save the full paths of the plaintext SQL backups to `~/evidence/plaintext-backups.txt`, one path per line
    check: |
      test -f /home/user/evidence/plaintext-backups.txt
      actual=$(sort /home/user/evidence/plaintext-backups.txt)
      expected=$(awk '{ print "/srv/backup-audit/" $2 }' /root/backup-audit/originals.sha256 | sort)
      test "$actual" = "$expected"
    hints:
      - Use the shell's wildcard expansion to list the SQL backups.
      - >-
        `printf '%s\n'` prints each expanded path on its own line.
      - printf '%s\n' /srv/backup-audit/*.sql > FILE
    answer: printf '%s\n' /srv/backup-audit/*.sql > ~/evidence/plaintext-backups.txt
  - text: Encrypt each backup as `NAME.sql.enc` using AES-256-CBC, PBKDF2, and `/srv/backup-audit.key`. Verify each encrypted copy before removing its plaintext file.
    check: |
      cd /srv/backup-audit
      if compgen -G '*.sql' > /dev/null; then
        echo "Plaintext SQL backups are still present."
        exit 1
      fi
      while read -r expected name; do
        actual=$(openssl enc -d -aes-256-cbc -pbkdf2 -pass file:/srv/backup-audit.key -in "$name.enc" | sha256sum)
        test "${actual%% *}" = "$expected" || { echo "$name.enc does not match the original."; exit 1; }
      done < /root/backup-audit/originals.sha256
    hints:
      - Encrypt one backup at a time. Keep the original until you can decrypt the new file and compare the bytes.
      - "`openssl enc -help` shows the input, output and passphrase flags. Use `cmp` to compare the decrypted bytes to the original."
      - openssl enc -aes-256-cbc -pbkdf2 -pass file:KEY -in BACKUP -out BACKUP.enc
    answer: |
      (
        set -eo pipefail
        for backup in /srv/backup-audit/*.sql; do
          openssl enc -aes-256-cbc -pbkdf2 -pass file:/srv/backup-audit.key -in "$backup" -out "$backup.enc"
          openssl enc -d -aes-256-cbc -pbkdf2 -pass file:/srv/backup-audit.key -in "$backup.enc" | cmp "$backup" -
          rm -- "$backup"
        done
      )
warnings:
  - check: |
      while read -r checksum name; do
        test -f "/srv/backup-audit/$name" || test -f "/srv/backup-audit/$name.enc"
      done < /root/backup-audit/originals.sha256
    text: A backup is missing both its plaintext and encrypted copies. Preserve the data while fixing the finding.
---
The SQL exports in `/srv/backup-audit` are stored in plaintext. Record which backups you found, then
encrypt them with the supplied passphrase file. Decrypt each copy and compare it with its original
before removing the plaintext.

<!-- answer -->
```sh
printf '%s\n' /srv/backup-audit/*.sql > ~/evidence/plaintext-backups.txt
(
  set -eo pipefail
  for backup in /srv/backup-audit/*.sql; do
    openssl enc -aes-256-cbc -pbkdf2 -pass file:/srv/backup-audit.key -in "$backup" -out "$backup.enc"
    openssl enc -d -aes-256-cbc -pbkdf2 -pass file:/srv/backup-audit.key -in "$backup.enc" | cmp "$backup" -
    rm -- "$backup"
  done
)
```
