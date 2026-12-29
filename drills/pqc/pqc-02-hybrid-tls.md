---
id: pqc-02-hybrid-tls
type: task
lesson: pqc
controls: [SC-8, SC-13, CIS 3.10, CSF PR.DS-02]
level: practitioner
title: Prove a hybrid TLS 1.3 key exchange
target_seconds: 420
check_timeout: 20
setup: |
  install -d -m 755 /srv/pqc-tls
  install -d -m 700 /root/pqc-tls
  cd /srv/pqc-tls
  openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:secp384r1 -sha384 -noenc \
    -subj /CN=portal.example.org -addext subjectAltName=DNS:portal.example.org \
    -days 365 -keyout portal.key -out portal.pem
  printf '%s\n' secp384r1 > groups
  chown user portal.key groups
  chmod 600 portal.key
  cat > handshake <<'SH'
  #!/bin/bash
  set -eo pipefail
  cd /srv/pqc-tls
  group=$(cat groups)
  if [[ $1 == baseline ]]; then group=secp384r1; fi
  log=$(mktemp)
  openssl s_server -accept 127.0.0.1:0 -www -naccept 1 -tls1_3 \
    -groups "$group" -ciphersuites TLS_AES_256_GCM_SHA384 \
    -cert portal.pem -key portal.key > "$log" 2>&1 &
  pid=$!
  trap 'kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; rm -f "$log"' EXIT
  for _ in {1..100}; do
    addr=$(awk '/^ACCEPT / {print $2}' "$log")
    if [[ -n $addr ]] || ! kill -0 "$pid" 2>/dev/null; then break; fi
    sleep 0.05
  done
  [[ $addr == 127.0.0.1:* ]] || { cat "$log" >&2; exit 1; }
  openssl x509 -in portal.pem -noout -fingerprint -sha256
  timeout 10 openssl s_client -connect "$addr" -tls1_3 -brief \
    -groups SecP384r1MLKEM1024:secp384r1 -servername portal.example.org \
    -CAfile portal.pem -verify_hostname portal.example.org -verify_return_error </dev/null 2>&1
  SH
  chmod 755 handshake
  sha256sum handshake portal.pem portal.key > /root/pqc-tls/inputs.sha256
  ./handshake baseline > /root/pqc-tls/before
cleanup: |
  rm -rf /srv/pqc-tls /root/pqc-tls
  rm -f /home/user/evidence/pqc-tls-{before,after}.txt
steps:
  - text: From `/srv/pqc-tls/`, run `./handshake baseline`. Read the peer's temporary key and save the full report to `~/evidence/pqc-tls-before.txt`.
    check: diff -q /root/pqc-tls/before /home/user/evidence/pqc-tls-before.txt
    hints:
      - The baseline uses the original group even after an edit. Look for `Peer Temp Key` in the output.
      - "Use `tee` to read the report and save it at the same time."
      - "./handshake baseline | tee FILE"
    answer: |
      cd /srv/pqc-tls
      ./handshake baseline | tee ~/evidence/pqc-tls-before.txt
  - text: Change `/srv/pqc-tls/groups` to offer only the hybrid group combining P-384 and ML-KEM-1024. Use the exact name from OpenSSL's TLS 1.3 group list.
    check: |
      test "$(cat /srv/pqc-tls/groups)" = SecP384r1MLKEM1024 || { echo "Use a single hybrid group. The lab permits no classical fallback."; exit 1; }
    hints:
      - The server reads this file as the value of `openssl s_server -groups`. The AES cipher suite is a separate setting.
      - "Use `openssl list -tls-groups -tls1_3`. Convert the colons to newlines with `tr` and look for the entry containing both 384 and 1024."
      - "printf '%s\\n' GROUP > /srv/pqc-tls/groups"
    answer: |
      openssl list -tls-groups -tls1_3 | tr ':' '\n' | grep -Fx SecP384r1MLKEM1024 > /srv/pqc-tls/groups
  - text: >-
      Run `./handshake` with the new settings. Confirm `Verification: OK` and the negotiated hybrid group, then save the complete report to `~/evidence/pqc-tls-after.txt`.
    check: |
      cd /srv/pqc-tls
      test -s /home/user/evidence/pqc-tls-after.txt
      test "$(cat groups)" = SecP384r1MLKEM1024
      sha256sum -c --quiet /root/pqc-tls/inputs.sha256
      report=$(sudo -u user ./handshake)
      grep -Fxq 'Protocol version: TLSv1.3' <<<"$report"
      grep -Fxq 'Verification: OK' <<<"$report"
      grep -Fxq 'Negotiated TLS1.3 group: SecP384r1MLKEM1024' <<<"$report"
      diff -q <(printf '%s\n' "$report") /home/user/evidence/pqc-tls-after.txt || { echo "Save the full live handshake for this certificate, including the negotiated group."; exit 1; }
    hints:
      - Look for `Negotiated TLS1.3 group`. The cipher and the server's ECDSA signature should stay the same.
      - Run the helper without `baseline` to use the current group file. Save the certificate fingerprint with the report.
      - "./handshake | tee FILE"
    answer: |
      cd /srv/pqc-tls
      ./handshake | tee ~/evidence/pqc-tls-after.txt
warnings:
  - check: cd /srv/pqc-tls && sha256sum -c --quiet /root/pqc-tls/inputs.sha256
    text: The test helper or portal credentials changed. Edit only `groups` and keep the private key out of your evidence.
---
The portal already uses TLS 1.3 and AES-256-GCM. The change ticket asks for hybrid key establishment under RFC 10024. Prove what the client and server actually negotiated.

The `handshake` helper in `/srv/pqc-tls/` starts a one-connection OpenSSL server on loopback, checks its certificate and hostname, and prints the client's report. You can read the script with `cat handshake`. Only the server's group setting should change.

<!-- answer -->
```sh
cd /srv/pqc-tls
./handshake baseline | tee ~/evidence/pqc-tls-before.txt
openssl list -tls-groups -tls1_3 | tr ':' '\n' | grep -Fx SecP384r1MLKEM1024 > groups
./handshake | tee ~/evidence/pqc-tls-after.txt
```

The new group combines ephemeral P-384 ECDH with ML-KEM-1024. AES-256-GCM still protects the data, and the same ECDSA certificate authenticates the portal. The certificate and its trust chain remain a separate migration task.
