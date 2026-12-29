---
id: pqc-01-inventory
type: task
lesson: pqc
controls: [CM-8, CSF ID.AM-02, CSF ID.AM-05]
level: practitioner
title: Which services should migrate first?
target_seconds: 600
setup: |
  install -d -m 755 /srv/pqc-inventory/probes
  install -d -m 700 /root/pqc-inventory/keys
  pid=""
  log=""
  trap 'kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; rm -rf /root/pqc-inventory/keys "$log"' EXIT
  cd /srv/pqc-inventory
  cat > services.csv <<'DATA'
  service,owner,exposure,criticality,retention_years
  archive,Records,internal,normal,10
  payroll,Finance,internal,critical,3
  portal,Web,internet,normal,1
  updates,Release,internet,critical,8
  wiki,IT,internal,normal,1
  DATA
  cat > README <<'NOTE'
  PQC TLS inventory inputs
  - services.csv: asset register export (owner, exposure, criticality, retention)
  - probes/<service>.txt: raw `openssl s_client -tls1_3 -brief` probe captures

  Against live network hosts, collect each capture with:
    openssl s_client -connect HOST:443 -tls1_3 -brief \
      -groups SecP384r1MLKEM1024:secp384r1:X25519 \
      -servername HOST -verify_hostname HOST -verify_return_error </dev/null

  This practice machine has no internet access, so setup probed five local
  loopback endpoints and saved the unmodified OpenSSL output under probes/.
  NOTE
  openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:secp384r1 \
    -out /root/pqc-inventory/keys/ec.key 2>/dev/null
  openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 \
    -out /root/pqc-inventory/keys/rsa.key 2>/dev/null
  probe() {
    local svc=$1 ktype=$2 grp=$3 sigalg=$4
    openssl req -x509 -key "/root/pqc-inventory/keys/$ktype.key" -sha384 \
      -subj "/CN=$svc.example.org" -addext "subjectAltName=DNS:$svc.example.org" \
      -days 365 -out "/root/pqc-inventory/keys/$svc.pem" 2>/dev/null
    log=$(mktemp)
    local extra=()
    if [[ -n $sigalg ]]; then extra=(-sigalgs "$sigalg"); fi
    openssl s_server -accept 127.0.0.1:0 -www -naccept 1 -tls1_3 \
      -groups "$grp" -ciphersuites TLS_AES_256_GCM_SHA384 "${extra[@]}" \
      -cert "/root/pqc-inventory/keys/$svc.pem" \
      -key "/root/pqc-inventory/keys/$ktype.key" >"$log" 2>&1 &
    pid=$!
    local addr=""
    for _ in {1..100}; do
      addr=$(awk '/^ACCEPT / {print $2}' "$log")
      if [[ -n $addr ]] || ! kill -0 "$pid" 2>/dev/null; then break; fi
      sleep 0.05
    done
    [[ $addr == 127.0.0.1:* ]] || { cat "$log" >&2; exit 1; }
    timeout 10 openssl s_client -connect "$addr" -tls1_3 -brief \
      -groups SecP384r1MLKEM1024:secp384r1:X25519 -servername "$svc.example.org" \
      -CAfile "/root/pqc-inventory/keys/$svc.pem" \
      -verify_hostname "$svc.example.org" -verify_return_error \
      </dev/null >"probes/$svc.txt" 2>&1
    kill "$pid" 2>/dev/null || true
    wait "$pid" 2>/dev/null || true
    pid=""
    rm -f "$log"
    log=""
  }
  probe portal  ec  secp384r1          ""
  probe wiki    rsa X25519             "rsa_pss_rsae_sha256"
  probe updates ec  SecP384r1MLKEM1024 ""
  probe archive rsa X25519             "rsa_pss_rsae_sha384"
  probe payroll ec  secp384r1          ""
  chmod 644 README services.csv probes/*.txt
  sha256sum README services.csv probes/*.txt > /root/pqc-inventory/inputs.sha256
  { openssl version; openssl list -tls-groups -tls1_3; } > /root/pqc-inventory/capabilities
cleanup: |
  rm -rf /srv/pqc-inventory /root/pqc-inventory
  rm -f /home/user/evidence/pqc-{capabilities.txt,inventory.csv,priority.txt}
steps:
  - text: Check what this OpenSSL build supports. Save its version and complete TLS 1.3 group list, in that order, to `~/evidence/pqc-capabilities.txt`.
    walkthrough:
      - >-
        **Start from help, not memory.** Before probing servers for post-quantum TLS, verify that your own client can offer hybrid groups. An older OpenSSL falls back to classical and causes false negatives. Run `openssl version` to identify the build, then `openssl help 2>&1` to see its commands (`list` inspects supported algorithms).
      - |
        **Discover the listing flags.** OpenSSL writes `-help` output to standard error, so redirect `2>&1` before piping to `grep`. Look for the flags that list TLS key exchange groups for TLS 1.3:
        ```sh
        openssl list -help 2>&1 | grep -iE 'group|tls1_3'
        ```
      - >-
        **List the TLS 1.3 groups.** Run `openssl list -tls-groups -tls1_3`. Entries are separated by colons. A curve paired with `MLKEM` (such as `SecP384r1MLKEM1024`) means this build can offer that hybrid group. The server still has to support and negotiate it.
      - >-
        **Save both outputs in order.** Write `openssl version` on the first line and the complete `openssl list -tls-groups -tls1_3` output below it (including classical groups) into `~/evidence/pqc-capabilities.txt`, then verify with `cat ~/evidence/pqc-capabilities.txt`.
    check: diff -q /root/pqc-inventory/capabilities /home/user/evidence/pqc-capabilities.txt
    hints:
      - A second `>` to the same file overwrites the first command’s output.
      - Use braces `{ cmd1; cmd2; } > FILE` to combine both commands into one redirect.
      - "{ openssl version; openssl list -tls-groups -tls1_3; } > FILE"
    answer: |
      { openssl version; openssl list -tls-groups -tls1_3; } > ~/evidence/pqc-capabilities.txt
  - text: Extract each service’s negotiated group and signature from the raw TLS probes and match it to its owner. Save `service,owner,group,signature` in `~/evidence/pqc-inventory.csv` without a header.
    walkthrough:
      - |
        **Inspect the raw inputs and how they were collected.** Run `cd /srv/pqc-inventory`, `ls -la`, and `cat README`. Real TLS inventories don’t start as a clean CSV — they come from probing endpoints with `openssl s_client`. Check what the probe flags do directly from OpenSSL’s own help:
        ```sh
        openssl s_client -help 2>&1 | grep -E '^ -(connect|tls1_3|brief|groups|servername)\b'
        ```
      - >-
        **Compare two raw captures.** Run `cat probes/portal.txt` and `cat probes/updates.txt`. Both show `Ciphersuite: TLS_AES_256_GCM_SHA384` and `Signature type: ecdsa_secp384r1_sha384`, so the AES cipher alone tells you nothing about PQC. Notice how OpenSSL labels key exchange differently: classical sessions print `Peer Temp Key: ECDH, secp384r1, 384 bits` (or `X25519, 253 bits`), while hybrid sessions print `Negotiated TLS1.3 group: SecP384r1MLKEM1024`.
      - |
        **Scan all five probes and check the asset register.** Pull the cipher, signature and key-exchange lines across every capture, then run `cat services.csv` for each service’s owner:
        ```sh
        grep -E '^(Ciphersuite|Signature type|Peer Temp Key|Negotiated TLS1\.3 group):' \
          probes/*.txt
        ```
      - >-
        **Save and verify the inventory.** Write one `service,owner,group,signature` row per service to `~/evidence/pqc-inventory.csv` using bare group names (`secp384r1`, `X25519`, `SecP384r1MLKEM1024`). Read the file back and check each row against `services.csv` and `probes/*.txt`.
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
      test "$actual" = "$expected" || { echo "Check each service's owner, negotiated group and signature against services.csv and probes/*.txt."; exit 1; }
    hints:
      - Each probe filename (`probes/<service>.txt`) matches the first column of `services.csv`. Strip labels like `ECDH, ` and `, 384 bits` so column 3 holds only the group name.
      - "You can review the five `grep` matches alongside `services.csv`, or loop over `probes/*.txt`, strip `.txt` with `basename \"$f\" .txt`, and pull the matching owner, group and signature."
      - |
        for f in probes/*.txt; do
          svc=$(basename "$f" .txt)
          owner=$(awk -F, -v s="$svc" '$1==s {print $2}' services.csv)
          sig=$(awk -F': ' '/^Signature type:/ {print $2}' "$f")
          group=$(awk -F': ' '
            /^Negotiated TLS1\.3 group:/ {print $2}
            /^Peer Temp Key:/ {split($2, a, ", "); print (a[1]=="ECDH" ? a[2] : a[1])}
          ' "$f")
          echo "$svc,$owner,$group,$sig"
        done > FILE
    answer: |
      cd /srv/pqc-inventory
      for f in probes/*.txt; do
        svc=$(basename "$f" .txt)
        owner=$(awk -F, -v s="$svc" '$1==s {print $2}' services.csv)
        sig=$(awk -F': ' '/^Signature type:/ {print $2}' "$f")
        group=$(awk -F': ' '
          /^Negotiated TLS1\.3 group:/ {print $2}
          /^Peer Temp Key:/ {split($2, a, ", "); print (a[1]=="ECDH" ? a[2] : a[1])}
        ' "$f")
        echo "$svc,$owner,$group,$sig"
      done > ~/evidence/pqc-inventory.csv
  - text: Apply the migration rule. Save priority service names to `~/evidence/pqc-priority.txt`, one per line.
    walkthrough:
      - >-
        **Join crypto posture with business context.** Compare `cat ~/evidence/pqc-inventory.csv` with `cat /srv/pqc-inventory/services.csv`. A TLS probe shows what algorithms negotiated, while the asset register supplies owner, exposure, criticality and retention period.
      - >-
        **Exclude services already on hybrid key exchange.** In this sample, `X25519` and `secp384r1` are classical key exchange. Set aside `updates` because it already negotiated `SecP384r1MLKEM1024`, even though its ECDSA signature still needs its own upgrade.
      - >-
        **Test all three risk factors.** For each classical service, include it if **any** condition holds: `exposure` is `internet`, `criticality` is `critical`, or `retention_years` is at least `7`. Long retention matters because of harvest-now, decrypt-later attacks. Read back `~/evidence/pqc-priority.txt`. One probe only shows what one client negotiated — other clients may negotiate differently.
    check: |
      actual=$(sed '/^$/d' /home/user/evidence/pqc-priority.txt | sort -u)
      test "$actual" = "$(printf '%s\n' archive payroll portal)" || { echo "Check all three risk factors and exclude sessions that already used hybrid key exchange."; exit 1; }
    hints:
      - Focus on key exchange. A service can negotiate a hybrid group and still have a classical signature.
      - "Read each row of `services.csv`, skip any service whose row in `~/evidence/pqc-inventory.csv` already has `MLKEM`, and test exposure, criticality and retention."
      - |
        while IFS=, read -r svc owner exposure crit years; do
          if [[ $svc == service ]]; then continue; fi
          group=$(awk -F, -v s="$svc" '$1==s {print $3}' ~/evidence/pqc-inventory.csv)
          if [[ $group == *MLKEM* ]]; then continue; fi
          if [[ $exposure == internet || $crit == critical || $years -ge 7 ]]; then
            echo "$svc"
          fi
        done < services.csv > FILE
    answer: |
      cd /srv/pqc-inventory
      while IFS=, read -r svc owner exposure crit years; do
        if [[ $svc == service ]]; then continue; fi
        group=$(awk -F, -v s="$svc" '$1==s {print $3}' ~/evidence/pqc-inventory.csv)
        if [[ $group == *MLKEM* ]]; then continue; fi
        if [[ $exposure == internet || $crit == critical || $years -ge 7 ]]; then
          echo "$svc"
        fi
      done < services.csv > ~/evidence/pqc-priority.txt
warnings:
  - check: cd /srv/pqc-inventory && sha256sum -c --quiet /root/pqc-inventory/inputs.sha256
    text: A source file or probe capture changed. Preserve `/srv/pqc-inventory/` and save your findings under `~/evidence/`.
---
You need to decide which service owners to contact first for post-quantum key exchange. In `/srv/pqc-inventory`, you have two real inputs: an asset register export (`services.csv`) with business context, and raw `openssl s_client` probe captures under `probes/` (captured offline against local test endpoints because this practice machine has no internet access).

**Migration rule.** Prioritize classical key exchange on services that face the internet, are critical, or retain data for at least seven years. Track signature upgrades separately.

<!-- answer -->
```sh
{ openssl version; openssl list -tls-groups -tls1_3; } > ~/evidence/pqc-capabilities.txt
cd /srv/pqc-inventory
for f in probes/*.txt; do
  svc=$(basename "$f" .txt)
  owner=$(awk -F, -v s="$svc" '$1==s {print $2}' services.csv)
  sig=$(awk -F': ' '/^Signature type:/ {print $2}' "$f")
  group=$(awk -F': ' '
    /^Negotiated TLS1\.3 group:/ {print $2}
    /^Peer Temp Key:/ {split($2, a, ", "); print (a[1]=="ECDH" ? a[2] : a[1])}
  ' "$f")
  echo "$svc,$owner,$group,$sig"
done > ~/evidence/pqc-inventory.csv
while IFS=, read -r svc owner exposure crit years; do
  if [[ $svc == service ]]; then continue; fi
  group=$(awk -F, -v s="$svc" '$1==s {print $3}' ~/evidence/pqc-inventory.csv)
  if [[ $group == *MLKEM* ]]; then continue; fi
  if [[ $exposure == internet || $crit == critical || $years -ge 7 ]]; then
    echo "$svc"
  fi
done < services.csv > ~/evidence/pqc-priority.txt
```

Records retains data for ten years, payroll is critical and the portal faces the internet. The updates service already negotiated hybrid key exchange in its probe capture, though its ECDSA signature still needs review. A single observed handshake cannot establish what every client negotiates.
