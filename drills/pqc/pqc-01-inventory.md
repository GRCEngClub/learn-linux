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
  - text: Save the OpenSSL version and complete TLS 1.3 group list, in that order, to `~/evidence/pqc-capabilities.txt`.
    walkthrough:
      - Run `openssl version`. Record the build so another reviewer knows which software produced your list.
      - Run `openssl list -tls-groups -tls1_3`. This lists the groups available for TLS 1.3, separated by colons. A curve paired with `MLKEM` means this build supports that hybrid group. The service and client still have to negotiate it.
      - Read the saved file with `cat ~/evidence/pqc-capabilities.txt`. Keep the version on the first line and the entire list below it, including the classical groups.
    check: diff -q /root/pqc-inventory/capabilities /home/user/evidence/pqc-capabilities.txt
    hints:
      - A second `>` to the same file overwrites the first command’s output.
      - Use braces to group the two commands and redirect their combined output once.
      - "{ openssl version; openssl list -tls-groups -tls1_3; } > FILE"
    answer: |
      { openssl version; openssl list -tls-groups -tls1_3; } > ~/evidence/pqc-capabilities.txt
  - text: Match all five services to their sessions. Save `service,owner,group,signature` in `~/evidence/pqc-inventory.csv` without a header.
    walkthrough:
      - Run `cd /srv/pqc-inventory` and `cat services.csv`. Read the header. Each row gives the service, owner, exposure, criticality and retention period.
      - Run `cat sessions.csv`. The cipher protects the traffic. The group establishes the keys. The signature authenticates the handshake. Compare the group column even when the AES cipher is identical.
      - Follow one service across both files with `grep '^portal,' services.csv sessions.csv`. Pair its owner from the first file with fields 3 and 4 from the second. Match by name throughout because the rows change order.
      - Read back the CSV. Check for one row per service and compare the portal row with your two source lines.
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
  - text: Apply the migration rule. Save priority service names to `~/evidence/pqc-priority.txt`, one per line.
    walkthrough:
      - Compare `cat ~/evidence/pqc-inventory.csv` with `cat /srv/pqc-inventory/services.csv`. In this sample, `X25519` and `secp384r1` use classical key exchange. Set aside the hybrid session even though its signature is still classical.
      - For each classical session, check exposure, criticality and retention. Include it if **any** condition holds. Long retention matters because someone could record encrypted traffic now and try to read it years later.
      - Read back the list. For each name, point to its observed group and a qualifying risk factor. One session tells you what that client negotiated. Other clients may negotiate differently.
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
The migration team captured one TLS 1.3 session per service. Use those records to decide which owners to contact first.

**Migration rule.** Prioritize classical key exchange on services that face the internet, are critical, or retain data for at least seven years. Track signature upgrades separately.

<!-- answer -->
```sh
{ openssl version; openssl list -tls-groups -tls1_3; } > ~/evidence/pqc-capabilities.txt
cd /srv/pqc-inventory
awk -F, -v OFS=, 'NR==FNR {owner[$1]=$2; next} FNR>1 {print $1,owner[$1],$3,$4}' services.csv sessions.csv > ~/evidence/pqc-inventory.csv
awk -F, 'NR==FNR {group[$1]=$3; next}
  FNR>1 && group[$1] !~ /MLKEM/ && ($3=="internet" || $4=="critical" || $5>=7) {print $1}' \
  sessions.csv services.csv > ~/evidence/pqc-priority.txt
```

Records retains data for ten years, payroll is critical and the portal faces the internet. The updates service already negotiated hybrid key exchange in this sample. Its ECDSA signature still needs review. A single observed session cannot establish what every client negotiates.
