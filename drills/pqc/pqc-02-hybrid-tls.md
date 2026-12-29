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
  - text: Capture the original connection. Save the full report to `~/evidence/pqc-tls-before.txt`.
    walkthrough:
      - Run `cd /srv/pqc-tls` and `cat handshake`. The next two commands are excerpts. The script supplies their variables, waits for the server and cleans up after one connection.
      - |
        **Read the server command.** Port `0` asks Linux for a free port on loopback. The baseline fixes `$group` to `secp384r1`. The certificate and private key identify the portal.
        ```sh
        openssl s_server -accept 127.0.0.1:0 -www -naccept 1 -tls1_3 \
          -groups "$group" -ciphersuites TLS_AES_256_GCM_SHA384 \
          -cert portal.pem -key portal.key > "$log" 2>&1 &
        ```
      - |
        **Read the client command.** The script gets `$addr` from the server’s `ACCEPT` line. The client offers two groups. `-servername` requests the portal. `-CAfile` supplies the trust anchor and `-verify_hostname` checks the name. `-verify_return_error` makes verification errors fatal.
        ```sh
        timeout 10 openssl s_client -connect "$addr" -tls1_3 -brief \
          -groups SecP384r1MLKEM1024:secp384r1 -servername portal.example.org \
          -CAfile portal.pem -verify_hostname portal.example.org -verify_return_error </dev/null 2>&1
        ```
      - >-
        **Run `./handshake baseline`.** First, `openssl x509` prints the SHA-256 fingerprint of the local `portal.pem`. Check `Verification: OK` and `Verified peername: portal.example.org`. The line `Peer Temp Key: ECDH, secp384r1, 384 bits` shows the endpoints chose classical key exchange despite the hybrid offer.
    check: diff -q /root/pqc-tls/before /home/user/evidence/pqc-tls-before.txt
    hints:
      - Run `bash -x ./handshake baseline` to see the expanded commands, including the port Linux picked.
      - The script sends the client’s brief report to standard output with `2>&1`. Pipe the script to `tee` to see and save that report.
      - "./handshake baseline | tee FILE"
    answer: |
      cd /srv/pqc-tls
      ./handshake baseline | tee ~/evidence/pqc-tls-before.txt
  - text: Configure `/srv/pqc-tls/groups` to allow only the hybrid group combining P-384 and ML-KEM-1024.
    walkthrough:
      - Run `cat /srv/pqc-tls/groups` to see the server’s `-groups` value on a normal run. The client already offers both choices, so keep its command unchanged.
      - |
        **Find the exact name.** List TLS 1.3 groups one per line. Look for a single entry containing both the P-384 curve and ML-KEM-1024. They contribute to the same shared secret.
        ```sh
        openssl list -tls-groups -tls1_3 | tr ':' '\n'
        ```
      - Replace the file’s contents with that one name and read it back. Two names separated by a colon allow alternatives, including a possible classical fallback. You need a new connection to prove what the endpoints used.
    check: |
      test "$(cat /srv/pqc-tls/groups)" = SecP384r1MLKEM1024 || { echo "Use a single hybrid group. The lab permits no classical fallback."; exit 1; }
    hints:
      - The server reads this file as the value of `openssl s_server -groups`. The AES cipher suite is a separate setting.
      - "Use `openssl list -tls-groups -tls1_3`. Convert the colons to newlines with `tr` and look for the entry containing both 384 and 1024."
      - "printf '%s\\n' GROUP > /srv/pqc-tls/groups"
    answer: |
      openssl list -tls-groups -tls1_3 | tr ':' '\n' | grep -Fx SecP384r1MLKEM1024 > /srv/pqc-tls/groups
  - text: Make a fresh connection. Save the complete report to `~/evidence/pqc-tls-after.txt` and compare it with the original.
    walkthrough:
      - Run `./handshake` in `/srv/pqc-tls` without `baseline`. This time the server reads `groups`. Save the fingerprint and the entire client report. This probe stops at the handshake, before any application request.
      - >-
        **Check the peer first.** Require `Protocol version: TLSv1.3`, `Verification: OK` and `Verified peername: portal.example.org`. Stop if verification fails. A group name alone cannot tell you who answered.
      - |
        **Compare both reports.** A difference is expected. In `diff` output, `-` marks the old line and `+` marks its replacement.
        ```sh
        diff -u ~/evidence/pqc-tls-before.txt ~/evidence/pqc-tls-after.txt
        ```
      - >-
        **Identify the change.** The old `Peer Temp Key` line should give way to `Negotiated TLS1.3 group: SecP384r1MLKEM1024`. That line proves hybrid key establishment for this connection. The fingerprint, AES-256-GCM cipher and ECDSA signature type should stay the same. Certificate authentication still needs its own migration.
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
The portal already encrypts traffic with AES-256-GCM over TLS 1.3. The change ticket calls for hybrid key establishment under RFC 10024. Prove how the endpoints agreed on keys before and after the change. Only the server’s group setting should change.

<!-- answer -->
```sh
cd /srv/pqc-tls
cat handshake
./handshake baseline | tee ~/evidence/pqc-tls-before.txt
openssl list -tls-groups -tls1_3 | tr ':' '\n' | grep -Fx SecP384r1MLKEM1024 > groups
cat groups
./handshake | tee ~/evidence/pqc-tls-after.txt
diff -u ~/evidence/pqc-tls-before.txt ~/evidence/pqc-tls-after.txt || test "$?" -eq 1
```

The new group combines ephemeral P-384 ECDH with ML-KEM-1024. AES-256-GCM still protects the data, and the same ECDSA certificate authenticates the portal. The certificate and its trust chain remain a separate migration task.
