---
id: pqc-01-inventory
type: task
lesson: pqc
controls: [CM-8, CSF ID.AM-02, CSF ID.AM-05]
level: practitioner
title: Which services should migrate first?
target_seconds: 600
setup: |
  install -d -m 755 /srv/pqc-inventory
  install -d -m 700 /root/pqc-inventory
  cd /srv/pqc-inventory
  cat > services.csv <<'DATA'
  service,owner,exposure,criticality,retention_years
  archive,Records,internal,normal,10
  payroll,Finance,internal,critical,3
  portal,Web,internet,normal,1
  updates,Release,internet,critical,8
  wiki,IT,internal,normal,1
  DATA
  cat > sessions.csv <<'DATA'
  service,cipher,group,signature
  portal,TLS_AES_256_GCM_SHA384,secp384r1,ecdsa_secp384r1_sha384
  wiki,TLS_AES_256_GCM_SHA384,X25519,rsa_pss_rsae_sha256
  updates,TLS_AES_256_GCM_SHA384,SecP384r1MLKEM1024,ecdsa_secp384r1_sha384
  archive,TLS_AES_256_GCM_SHA384,X25519,rsa_pss_rsae_sha384
  payroll,TLS_AES_256_GCM_SHA384,secp384r1,ecdsa_secp384r1_sha384
  DATA
  sha256sum services.csv sessions.csv > /root/pqc-inventory/inputs.sha256
  { openssl version; openssl list -tls-groups -tls1_3; } > /root/pqc-inventory/capabilities
cleanup: |
  rm -rf /srv/pqc-inventory /root/pqc-inventory
  rm -f /home/user/evidence/pqc-{capabilities.txt,inventory.csv,priority.txt}
steps:
  - text: Save `openssl version` followed by the full TLS 1.3 group list from `openssl list` to `~/evidence/pqc-capabilities.txt`. Look for groups containing `MLKEM`.
    check: diff -q /root/pqc-inventory/capabilities /home/user/evidence/pqc-capabilities.txt
    hints:
      - Start with the tools available on the review machine. The session export will tell you what each service used.
      - "`openssl list -help` describes the options for listing groups and selecting a TLS version."
      - "{ openssl version; openssl list -tls-groups -tls1_3; } > FILE"
    answer: |
      { openssl version; openssl list -tls-groups -tls1_3; } > ~/evidence/pqc-capabilities.txt
  - text: Match the two exports by service name. Save all five rows as `service,owner,group,signature` in `~/evidence/pqc-inventory.csv` with no header.
    check: |
      expected=$(cat <<'DATA'
      archive,Records,X25519,rsa_pss_rsae_sha384
      payroll,Finance,secp384r1,ecdsa_secp384r1_sha384
      portal,Web,secp384r1,ecdsa_secp384r1_sha384
      updates,Release,SecP384r1MLKEM1024,ecdsa_secp384r1_sha384
      wiki,IT,X25519,rsa_pss_rsae_sha256
      DATA
      )
      actual=$(sed '/^$/d' /home/user/evidence/pqc-inventory.csv | sort -u)
      test "$actual" = "$expected" || { echo "Check each service's owner, negotiated group and signature against both exports."; exit 1; }
    hints:
      - The files list services in different orders. The first field identifies the same service in each file.
      - "Use `awk -F,` to read comma-separated fields. Store the owners by service while reading the first file. Skip the second file's header."
      - "awk -F, -v OFS=, 'NR==FNR {owner[$1]=$2; next} FNR>1 {print $1,owner[$1],GROUP,SIGNATURE}' SERVICES SESSIONS"
    answer: |
      cd /srv/pqc-inventory
      awk -F, -v OFS=, 'NR==FNR {owner[$1]=$2; next} FNR>1 {print $1,owner[$1],$3,$4}' services.csv sessions.csv > ~/evidence/pqc-inventory.csv
  - text: Apply the migration rule to the observed groups. Save the selected service names to `~/evidence/pqc-priority.txt`, one per line.
    check: |
      actual=$(sed '/^$/d' /home/user/evidence/pqc-priority.txt | sort -u)
      test "$actual" = "$(printf '%s\n' archive payroll portal)" || { echo "Check all three risk factors and exclude sessions that already used hybrid key exchange."; exit 1; }
    hints:
      - Focus on key exchange. A service can use a hybrid group and still have a classical signature.
      - Read the session groups into an array, then test each service against the three risk factors. Any one factor qualifies.
      - "awk -F, 'NR==FNR {group[$1]=$3; next} FNR>1 && group[$1] !~ /MLKEM/ && (EXPOSED || CRITICAL || LONG_LIVED) {print $1}' SESSIONS SERVICES"
    answer: |
      cd /srv/pqc-inventory
      awk -F, 'NR==FNR {group[$1]=$3; next}
        FNR>1 && group[$1] !~ /MLKEM/ && ($3=="internet" || $4=="critical" || $5>=7) {print $1}' \
        sessions.csv services.csv > ~/evidence/pqc-priority.txt
warnings:
  - check: cd /srv/pqc-inventory && sha256sum -c /root/pqc-inventory/inputs.sha256
    text: One of the source exports changed. Preserve both files and save your findings under `~/evidence/`.
---
The migration team collected one TLS 1.3 session per service. In `/srv/pqc-inventory/`, `services.csv` lists owners and risk factors. `sessions.csv` records the cipher, key exchange group and signature used in each session. The same AES cipher appears in every row.

**Migration rule.** Prioritize services that used classical key exchange and either face the internet, are critical, or hold data for at least seven years. In these sessions, `X25519` and `secp384r1` are classical. The hybrid group combines P-384 with ML-KEM. Review signatures separately.

<!-- answer -->
```sh
{ openssl version; openssl list -tls-groups -tls1_3; } > ~/evidence/pqc-capabilities.txt
cd /srv/pqc-inventory
awk -F, -v OFS=, 'NR==FNR {owner[$1]=$2; next} FNR>1 {print $1,owner[$1],$3,$4}' services.csv sessions.csv > ~/evidence/pqc-inventory.csv
awk -F, 'NR==FNR {group[$1]=$3; next}
  FNR>1 && group[$1] !~ /MLKEM/ && ($3=="internet" || $4=="critical" || $5>=7) {print $1}' \
  sessions.csv services.csv > ~/evidence/pqc-priority.txt
```

The archive holds long-lived data, payroll is critical and the portal faces the internet. The updates service already negotiated hybrid key exchange in this sample. Its ECDSA signature still needs review. A single observed session cannot establish what every client negotiates.
