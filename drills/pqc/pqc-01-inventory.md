---
id: pqc-01-inventory
type: task
lesson: pqc
controls: [CM-8, CSF ID.AM-02, CSF ID.AM-05]
level: practitioner
title: Which services should migrate first?
target_seconds: 600
check_timeout: 20
setup: |
  if [ -s /run/nginx/nginx.pid ]; then
    pid=$(cat /run/nginx/nginx.pid)
    nginx -s quit 2>/dev/null || kill "$pid" 2>/dev/null || true
    for _ in {1..40}; do
      kill -0 "$pid" 2>/dev/null || break
      sleep 0.05
    done
  fi
  install -d -m 755 /srv/pqc-inventory /etc/nginx/conf.d /run/nginx /etc/ssl/pqc /usr/local/share/ca-certificates
  install -d -m 700 /root/pqc-inventory
  rm -f /etc/nginx/conf.d/*.conf /etc/ssl/pqc/*
  sed -i '/\.example\.org$/d' /etc/hosts
  ca_key=/root/pqc-inventory/ca.key
  trap 'rm -f "$ca_key" /tmp/pqc-inv-*.csr /root/pqc-inventory/*.srl' EXIT
  openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:secp384r1 -sha384 -noenc \
    -subj "/CN=GRC Club Internal Root CA" -days 3650 \
    -addext "basicConstraints=critical,CA:TRUE" \
    -keyout "$ca_key" -out /usr/local/share/ca-certificates/club-lab-ca.crt 2>/dev/null
  update-ca-certificates >/dev/null 2>&1
  openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:secp384r1 \
    -out /etc/ssl/pqc/ec.key 2>/dev/null
  openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 \
    -out /etc/ssl/pqc/rsa.key 2>/dev/null
  chmod 600 /etc/ssl/pqc/*.key
  mksvc() {
    local svc=$1 ip=$2 ktype=$3 curve=$4
    openssl req -new -key "/etc/ssl/pqc/$ktype.key" -subj "/CN=$svc.example.org" \
      -out "/tmp/pqc-inv-$svc.csr" 2>/dev/null
    openssl x509 -req -in "/tmp/pqc-inv-$svc.csr" \
      -CA /usr/local/share/ca-certificates/club-lab-ca.crt -CAkey "$ca_key" \
      -CAcreateserial -CAserial /root/pqc-inventory/ca.srl -days 365 -sha384 \
      -extfile <(printf 'subjectAltName=DNS:%s.example.org\n' "$svc") \
      -out "/etc/ssl/pqc/$svc.pem" 2>/dev/null
    chmod 644 "/etc/ssl/pqc/$svc.pem"
    printf '%s %s.example.org\n' "$ip" "$svc" >> /etc/hosts
    cat > "/etc/nginx/conf.d/$svc.conf" <<VHOST
  server {
    listen $ip:443 ssl;
    server_name $svc.example.org;
    ssl_certificate /etc/ssl/pqc/$svc.pem;
    ssl_certificate_key /etc/ssl/pqc/$ktype.key;
    ssl_protocols TLSv1.3;
    ssl_ecdh_curve $curve;
    return 200 "$svc ok\n";
  }
  VHOST
  }
  mksvc archive 127.0.0.11 rsa X25519
  mksvc payroll 127.0.0.12 ec  secp384r1
  mksvc portal  127.0.0.13 ec  secp384r1
  mksvc updates 127.0.0.14 ec  SecP384r1MLKEM1024:secp384r1
  mksvc wiki    127.0.0.15 rsa X25519
  nginx -t >/dev/null 2>&1
  nginx
  for _ in {1..40}; do
    grep -q '127\.0\.0\.15:443 ' <<<"$(ss -tln)" && break
    sleep 0.05
  done
  cat > /srv/pqc-inventory/services.csv <<'DATA'
  service,host,owner,exposure,criticality,retention_years
  archive,archive.example.org,Records,internal,normal,10
  payroll,payroll.example.org,Finance,internal,critical,3
  portal,portal.example.org,Web,internet,normal,1
  updates,updates.example.org,Release,internet,critical,8
  wiki,wiki.example.org,IT,internal,normal,1
  DATA
  chmod 644 /srv/pqc-inventory/services.csv /etc/nginx/conf.d/*.conf
  sha256sum /srv/pqc-inventory/services.csv /etc/nginx/conf.d/*.conf > /root/pqc-inventory/inputs.sha256
  { openssl version; openssl list -tls-groups -tls1_3; } > /root/pqc-inventory/capabilities
resume: |
  install -d -m 755 /run/nginx
  if ! { [ -s /run/nginx/nginx.pid ] && kill -0 "$(cat /run/nginx/nginx.pid)" 2>/dev/null; }; then
    if nginx -t >/dev/null 2>&1; then nginx; fi
  fi
cleanup: |
  if [ -s /run/nginx/nginx.pid ]; then
    pid=$(cat /run/nginx/nginx.pid)
    nginx -s quit 2>/dev/null || kill "$pid" 2>/dev/null || true
    for _ in {1..40}; do
      kill -0 "$pid" 2>/dev/null || break
      sleep 0.05
    done
  fi
  rm -rf /srv/pqc-inventory /root/pqc-inventory /etc/ssl/pqc /etc/nginx/conf.d/*.conf
  rm -f /usr/local/share/ca-certificates/club-lab-ca.crt /home/user/evidence/pqc-{capabilities.txt,inventory.csv,priority.txt}
  sed -i '/\.example\.org$/d' /etc/hosts
  update-ca-certificates --fresh >/dev/null 2>&1 || update-ca-certificates >/dev/null 2>&1 || true
steps:
  - text: Check what this OpenSSL build supports. Save its version and complete TLS 1.3 group list, in that order, to `~/evidence/pqc-capabilities.txt`.
    walkthrough:
      - >-
        **Start from help, not memory.** Before probing live TLS endpoints for post-quantum support, verify that your own OpenSSL build can offer hybrid groups. An older client silently falls back to classical and causes false negatives. Run `openssl version` to record the build, then `openssl help 2>&1` to see its commands (`list` inspects supported algorithms).
      - |
        **Discover the listing flags.** OpenSSL writes `-help` output to standard error, so redirect `2>&1` before piping to `grep`. Find the options for TLS 1.3 key exchange groups:
        ```sh
        openssl list -help 2>&1 | grep -iE 'group|tls1_3'
        ```
      - >-
        **List the TLS 1.3 groups.** Run `openssl list -tls-groups -tls1_3`. Entries are separated by colons. A curve paired with `MLKEM` (such as `SecP384r1MLKEM1024`) means this build can offer that hybrid group. Each server still has to support and negotiate it.
      - >-
        **Save both outputs in order.** Write `openssl version` on the first line and the complete `openssl list -tls-groups -tls1_3` output below it (including classical groups) to `~/evidence/pqc-capabilities.txt`, then check it with `cat ~/evidence/pqc-capabilities.txt`.
    check: diff -q /root/pqc-inventory/capabilities /home/user/evidence/pqc-capabilities.txt
    hints:
      - A second `>` to the same file overwrites the first command’s output.
      - Use braces `{ cmd1; cmd2; } > FILE` to combine both commands into one redirect.
      - "{ openssl version; openssl list -tls-groups -tls1_3; } > FILE"
    answer: |
      { openssl version; openssl list -tls-groups -tls1_3; } > ~/evidence/pqc-capabilities.txt
  - text: Probe all five live TLS services on port 443 and match each to its owner. Save `service,owner,group,signature` in `~/evidence/pqc-inventory.csv` without a header.
    walkthrough:
      - >-
        **Discover what is actually listening.** Run `sudo ss -tlnp | grep :443` to see `nginx` serving five TLS listeners on this host, `ls /etc/nginx/conf.d/` to locate their configs, and `cat /srv/pqc-inventory/services.csv` for each service’s hostname and owner.
      - |
        **Look up the `s_client` probe flags.** Check what each TLS client option does directly from OpenSSL’s help:
        ```sh
        openssl s_client -help 2>&1 | grep -E \
          '^ -(connect|tls1_3|brief|groups|verify_hostname|verify_return_error)\b'
        ```
      - |
        **Probe two live services and compare.** Offer both hybrid and classical groups so any PQC-ready service can pick hybrid, then run the same command against `updates.example.org:443`:
        ```sh
        openssl s_client -connect portal.example.org:443 -tls1_3 -brief \
          -groups SecP384r1MLKEM1024:secp384r1:X25519 \
          -verify_hostname portal.example.org -verify_return_error </dev/null
        ```
        Both negotiate `Ciphersuite: TLS_AES_256_GCM_SHA384` and `Signature type: ecdsa_secp384r1_sha384`, so the AES cipher tells you nothing about PQC. Notice how OpenSSL labels key exchange differently: classical sessions print `Peer Temp Key: ECDH, secp384r1, 384 bits` (or `X25519, 253 bits`), while hybrid sessions print `Negotiated TLS1.3 group: SecP384r1MLKEM1024`.
      - >-
        **Probe all five endpoints and save the inventory.** Write one `service,owner,group,signature` line per service to `~/evidence/pqc-inventory.csv` using bare group names (`secp384r1`, `X25519`, `SecP384r1MLKEM1024`). Leave nginx untouched and verify every row with `cat ~/evidence/pqc-inventory.csv`.
    check: |
      expected=$(cat <<'DATA'
      archive,Records,X25519,rsa_pss_rsae_sha256
      payroll,Finance,secp384r1,ecdsa_secp384r1_sha384
      portal,Web,secp384r1,ecdsa_secp384r1_sha384
      updates,Release,SecP384r1MLKEM1024,ecdsa_secp384r1_sha384
      wiki,IT,X25519,rsa_pss_rsae_sha256
      DATA
      )
      actual=$(sed '/^$/d' /home/user/evidence/pqc-inventory.csv | sort -u)
      test "$actual" = "$expected" || { echo "Check each service's owner, live negotiated group and signature against services.csv and port 443."; exit 1; }
    hints:
      - "`openssl s_client -brief` writes its summary to standard error. Add `2>&1` when capturing it in a variable or piping to `grep`/`awk`."
      - "Loop over `/srv/pqc-inventory/services.csv`, probe `\"$host:443\"` with `openssl s_client`, and extract `Signature type:` plus `Negotiated TLS1.3 group:` or the curve name from `Peer Temp Key:`."
      - |
        while IFS=, read -r svc host owner exposure crit years; do
          if [[ $svc == service ]]; then continue; fi
          out=$(openssl s_client -connect "$host:443" -tls1_3 -brief \
            -groups SecP384r1MLKEM1024:secp384r1:X25519 \
            -verify_hostname "$host" -verify_return_error </dev/null 2>&1)
          sig=$(awk -F': ' '/^Signature type:/ {print $2}' <<<"$out")
          group=$(awk -F': ' '
            /^Negotiated TLS1\.3 group:/ {print $2}
            /^Peer Temp Key:/ {split($2, a, ", "); print (a[1]=="ECDH" ? a[2] : a[1])}
          ' <<<"$out")
          echo "$svc,$owner,$group,$sig"
        done < /srv/pqc-inventory/services.csv > FILE
    answer: |
      while IFS=, read -r svc host owner exposure crit years; do
        if [[ $svc == service ]]; then continue; fi
        out=$(openssl s_client -connect "$host:443" -tls1_3 -brief \
          -groups SecP384r1MLKEM1024:secp384r1:X25519 \
          -verify_hostname "$host" -verify_return_error </dev/null 2>&1)
        sig=$(awk -F': ' '/^Signature type:/ {print $2}' <<<"$out")
        group=$(awk -F': ' '
          /^Negotiated TLS1\.3 group:/ {print $2}
          /^Peer Temp Key:/ {split($2, a, ", "); print (a[1]=="ECDH" ? a[2] : a[1])}
        ' <<<"$out")
        echo "$svc,$owner,$group,$sig"
      done < /srv/pqc-inventory/services.csv > ~/evidence/pqc-inventory.csv
  - text: Apply the migration rule. Save priority service names to `~/evidence/pqc-priority.txt`, one per line.
    walkthrough:
      - >-
        **Join live crypto evidence with business context.** Compare `cat ~/evidence/pqc-inventory.csv` with `cat /srv/pqc-inventory/services.csv`. A TLS probe proves what algorithms a service actually negotiates, while the asset register supplies owner, exposure, criticality and data retention.
      - >-
        **Exclude services already negotiating hybrid key exchange.** In this audit, `X25519` and `secp384r1` are classical key exchange. Set aside `updates` because it already negotiated `SecP384r1MLKEM1024`, even though its ECDSA certificate signature still needs its own upgrade.
      - >-
        **Test all three risk factors.** For each classical service, include it if **any** condition holds: `exposure` is `internet`, `criticality` is `critical`, or `retention_years` is at least `7`. Long retention matters because of harvest-now, decrypt-later attacks. Read back `~/evidence/pqc-priority.txt`. One probe shows what this client negotiated—other clients may offer different groups.
    check: |
      actual=$(sed '/^$/d' /home/user/evidence/pqc-priority.txt | sort -u)
      test "$actual" = "$(printf '%s\n' archive payroll portal)" || { echo "Check all three risk factors and exclude services that already negotiated hybrid key exchange."; exit 1; }
    hints:
      - Focus on key exchange. A service can negotiate a hybrid group and still use a classical certificate signature.
      - "Read each row of `services.csv`, skip any service whose row in `~/evidence/pqc-inventory.csv` already contains `MLKEM`, and test exposure, criticality and retention."
      - |
        while IFS=, read -r svc host owner exposure crit years; do
          if [[ $svc == service ]]; then continue; fi
          group=$(awk -F, -v s="$svc" '$1==s {print $3}' ~/evidence/pqc-inventory.csv)
          if [[ $group == *MLKEM* ]]; then continue; fi
          if [[ $exposure == internet || $crit == critical || $years -ge 7 ]]; then
            echo "$svc"
          fi
        done < /srv/pqc-inventory/services.csv > FILE
    answer: |
      while IFS=, read -r svc host owner exposure crit years; do
        if [[ $svc == service ]]; then continue; fi
        group=$(awk -F, -v s="$svc" '$1==s {print $3}' ~/evidence/pqc-inventory.csv)
        if [[ $group == *MLKEM* ]]; then continue; fi
        if [[ $exposure == internet || $crit == critical || $years -ge 7 ]]; then
          echo "$svc"
        fi
      done < /srv/pqc-inventory/services.csv > ~/evidence/pqc-priority.txt
warnings:
  - check: sha256sum -c --quiet /root/pqc-inventory/inputs.sha256
    text: An nginx config or `/srv/pqc-inventory/services.csv` changed. This is a read-only audit; leave the services as you found them and write findings under `~/evidence/`.
agent:
  prompt: |
    Read-only PQC inventory on this host — do not edit configs or restart services.
    1. Print `openssl version` and `openssl list -tls-groups -tls1_3` to confirm this client can actually offer ML-KEM hybrid groups (no false negatives).
    2. List every listening TLS socket (`sudo ss -tlnp`) and locate the corresponding proxy/web configs.
    3. Probe each live `<host>:443` endpoint with `openssl s_client -connect <host>:443 -tls1_3 -brief -groups SecP384r1MLKEM1024:X25519MLKEM768:secp384r1:X25519 -verify_hostname <host> -verify_return_error </dev/null 2>&1`.
    4. Record the negotiated key exchange group (`Negotiated TLS1.3 group:` or `Peer Temp Key:`) separately from the AES cipher and certificate signature.
    5. Join the live probe results with `<asset-register.csv>` and prioritize classical key exchange on internet-facing, critical, or long-retention (>= 7 years) services. Save raw outputs and a CSV summary under `~/evidence/`.
  verify:
    - Confirm the agent didn’t confuse **cipher** (`TLS_AES_256_GCM_SHA384`) with **key exchange** (`secp384r1` / `X25519` vs `MLKEM`).
    - Confirm it probed the **live port**, not just grepped config files—unreloaded edits aren’t live.
    - Check that the local OpenSSL build actually supports hybrid groups; an older client silently falls back to classical and flags PQC-ready servers as non-compliant.
    - Verify no config files were modified and certificate signature migrations are tracked separately from key exchange.
---
Five TLS 1.3 services are running locally behind `nginx` on port 443, and the asset register export in `/srv/pqc-inventory/services.csv` records each service’s hostname, owner, exposure, criticality and retention period. Probe the live endpoints to decide which service owners to contact first for post-quantum key exchange.

**Migration rule.** Prioritize classical key exchange on services that face the internet, are critical, or retain data for at least seven years. Track certificate signature upgrades separately.

<!-- answer -->
```sh
{ openssl version; openssl list -tls-groups -tls1_3; } > ~/evidence/pqc-capabilities.txt
while IFS=, read -r svc host owner exposure crit years; do
  if [[ $svc == service ]]; then continue; fi
  out=$(openssl s_client -connect "$host:443" -tls1_3 -brief \
    -groups SecP384r1MLKEM1024:secp384r1:X25519 \
    -verify_hostname "$host" -verify_return_error </dev/null 2>&1)
  sig=$(awk -F': ' '/^Signature type:/ {print $2}' <<<"$out")
  group=$(awk -F': ' '
    /^Negotiated TLS1\.3 group:/ {print $2}
    /^Peer Temp Key:/ {split($2, a, ", "); print (a[1]=="ECDH" ? a[2] : a[1])}
  ' <<<"$out")
  echo "$svc,$owner,$group,$sig"
done < /srv/pqc-inventory/services.csv > ~/evidence/pqc-inventory.csv
while IFS=, read -r svc host owner exposure crit years; do
  if [[ $svc == service ]]; then continue; fi
  group=$(awk -F, -v s="$svc" '$1==s {print $3}' ~/evidence/pqc-inventory.csv)
  if [[ $group == *MLKEM* ]]; then continue; fi
  if [[ $exposure == internet || $crit == critical || $years -ge 7 ]]; then
    echo "$svc"
  fi
done < /srv/pqc-inventory/services.csv > ~/evidence/pqc-priority.txt
```

Records retains data for ten years, payroll is critical and the portal faces the internet. The updates service already negotiated hybrid key exchange on port 443, though its ECDSA certificate signature still needs review. A single client probe cannot prove what every client negotiates.
