---
id: pqc-02-hybrid-tls
type: task
lesson: pqc
controls: [SC-8, SC-13, CIS 3.10, CSF PR.DS-02]
level: practitioner
title: Enable hybrid TLS 1.3 in nginx and prove it
target_seconds: 540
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
  install -d -m 755 /etc/nginx/conf.d /run/nginx /etc/ssl/pqc /usr/local/share/ca-certificates
  install -d -m 700 /root/pqc-tls
  rm -f /etc/nginx/conf.d/*.conf /etc/ssl/pqc/*
  sed -i '/\.example\.org$/d' /etc/hosts
  ca_key=/root/pqc-tls/ca.key
  trap 'rm -f "$ca_key" /tmp/pqc-tls.csr /root/pqc-tls/*.srl' EXIT
  openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:secp384r1 -sha384 -noenc \
    -subj "/CN=GRC Club Internal Root CA" -days 3650 \
    -addext "basicConstraints=critical,CA:TRUE" \
    -keyout "$ca_key" -out /usr/local/share/ca-certificates/club-lab-ca.crt 2>/dev/null
  update-ca-certificates >/dev/null 2>&1
  openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:secp384r1 \
    -out /etc/ssl/pqc/portal.key 2>/dev/null
  chmod 600 /etc/ssl/pqc/portal.key
  openssl req -new -key /etc/ssl/pqc/portal.key -subj "/CN=portal.example.org" \
    -out /tmp/pqc-tls.csr 2>/dev/null
  openssl x509 -req -in /tmp/pqc-tls.csr \
    -CA /usr/local/share/ca-certificates/club-lab-ca.crt -CAkey "$ca_key" \
    -CAcreateserial -CAserial /root/pqc-tls/ca.srl -days 365 -sha384 \
    -extfile <(printf 'subjectAltName=DNS:portal.example.org\n') \
    -out /etc/ssl/pqc/portal.pem 2>/dev/null
  chmod 644 /etc/ssl/pqc/portal.pem
  printf '127.0.0.13 portal.example.org\n' >> /etc/hosts
  cat > /etc/nginx/conf.d/portal.conf <<'VHOST'
  server {
    listen 127.0.0.13:443 ssl;
    server_name portal.example.org;
    ssl_certificate /etc/ssl/pqc/portal.pem;
    ssl_certificate_key /etc/ssl/pqc/portal.key;
    ssl_protocols TLSv1.3;
    ssl_ecdh_curve secp384r1;
    return 200 "portal ok\n";
  }
  VHOST
  chmod 644 /etc/nginx/conf.d/portal.conf
  sha256sum /etc/ssl/pqc/portal.pem /etc/ssl/pqc/portal.key > /root/pqc-tls/inputs.sha256
  nginx -t >/dev/null 2>&1
  nginx
  for _ in {1..40}; do
    grep -q '127\.0\.0\.13:443 ' <<<"$(ss -tln)" && break
    sleep 0.05
  done
  timeout 10 openssl s_client -connect portal.example.org:443 -tls1_3 -brief \
    -groups SecP384r1MLKEM1024:secp384r1 -verify_hostname portal.example.org \
    -verify_return_error </dev/null > /root/pqc-tls/before 2>&1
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
  rm -rf /root/pqc-tls /etc/ssl/pqc /etc/nginx/conf.d/*.conf
  rm -f /usr/local/share/ca-certificates/club-lab-ca.crt /home/user/evidence/pqc-tls-{before,after}.txt
  sed -i '/\.example\.org$/d' /etc/hosts
  update-ca-certificates --fresh >/dev/null 2>&1 || update-ca-certificates >/dev/null 2>&1 || true
steps:
  - text: Inspect the live `nginx` portal and save a baseline TLS 1.3 probe to `~/evidence/pqc-tls-before.txt`.
    walkthrough:
      - >-
        **Inspect the running service and its config.** Run `sudo ss -tlnp | grep :443` to confirm `nginx` is listening for `portal.example.org`, then read `cat /etc/nginx/conf.d/portal.conf`. Notice `ssl_protocols TLSv1.3;` and `ssl_ecdh_curve secp384r1;`.
      - |
        **Look up the `s_client` probe flags.** Check OpenSSL’s own help with `2>&1` instead of memorizing options:
        ```sh
        openssl s_client -help 2>&1 | grep -E \
          '^ -(connect|tls1_3|brief|groups|verify_hostname|verify_return_error)\b'
        ```
      - |
        **Capture the baseline handshake.** Offer both hybrid and classical groups so the probe reveals what nginx accepts. Redirect `2>&1` into `tee` because `-brief` writes its report to standard error:
        ```sh
        openssl s_client -connect portal.example.org:443 -tls1_3 -brief \
          -groups SecP384r1MLKEM1024:secp384r1 \
          -verify_hostname portal.example.org -verify_return_error \
          </dev/null 2>&1 | tee ~/evidence/pqc-tls-before.txt
        ```
      - >-
        **Read the baseline evidence.** Confirm `Verification: OK` and `Verified peername: portal.example.org`. `Peer Temp Key: ECDH, secp384r1, 384 bits` proves nginx negotiated classical key exchange despite the hybrid offer.
    check: diff -q /root/pqc-tls/before /home/user/evidence/pqc-tls-before.txt
    hints:
      - "`openssl s_client -brief` writes the handshake summary to standard error. Include `2>&1` before piping to `tee`."
      - "Use `</dev/null` so `s_client` closes cleanly right after the TLS handshake."
      - "openssl s_client -connect portal.example.org:443 -tls1_3 -brief -groups SecP384r1MLKEM1024:secp384r1 -verify_hostname portal.example.org -verify_return_error </dev/null 2>&1 | tee FILE"
    answer: |
      openssl s_client -connect portal.example.org:443 -tls1_3 -brief \
        -groups SecP384r1MLKEM1024:secp384r1 \
        -verify_hostname portal.example.org -verify_return_error \
        </dev/null 2>&1 | tee ~/evidence/pqc-tls-before.txt
  - text: Update `/etc/nginx/conf.d/portal.conf` so `nginx` prefers P-384 + ML-KEM-1024 with P-384 fallback, test the config, and reload `nginx`.
    walkthrough:
      - |
        **Discover the exact hybrid group name.** Check `openssl list -help 2>&1 | grep -i group` if you forget the flag, then print TLS 1.3 groups one per line and filter for ML-KEM:
        ```sh
        openssl list -tls-groups -tls1_3 | tr ':' '\n' | grep -i mlkem
        ```
        Locate the hybrid group combining P-384 (`SecP384r1`) with `MLKEM1024`.
      - >-
        **Edit `/etc/nginx/conf.d/portal.conf`.** Change `ssl_ecdh_curve` to `SecP384r1MLKEM1024:secp384r1;`. Putting the hybrid group first prefers post-quantum key exchange for modern clients while keeping `secp384r1` so legacy clients do not break in production.
      - |
        **Test syntax and reload live.** Editing a file does not update the running workers. Check `nginx -h 2>&1` for the test and reload flags, then validate and reload:
        ```sh
        sudo nginx -t && sudo nginx -s reload
        ```
    check: |
      nginx -t
      grep -Eq '^[[:space:]]*ssl_ecdh_curve[[:space:]]+SecP384r1MLKEM1024:(secp384r1|P-384)[[:space:]]*;' /etc/nginx/conf.d/portal.conf \
        || { echo "Set ssl_ecdh_curve SecP384r1MLKEM1024:secp384r1; in /etc/nginx/conf.d/portal.conf."; exit 1; }
      hybrid=$(timeout 10 openssl s_client -connect portal.example.org:443 -tls1_3 -brief \
        -groups SecP384r1MLKEM1024:secp384r1 -verify_hostname portal.example.org -verify_return_error </dev/null 2>&1)
      grep -Fxq 'Negotiated TLS1.3 group: SecP384r1MLKEM1024' <<<"$hybrid" \
        || { echo "Live probe did not negotiate SecP384r1MLKEM1024. Reload nginx with sudo nginx -s reload."; exit 1; }
      legacy=$(timeout 10 openssl s_client -connect portal.example.org:443 -tls1_3 -brief \
        -groups secp384r1 -verify_hostname portal.example.org -verify_return_error </dev/null 2>&1)
      grep -Fxq 'Peer Temp Key: ECDH, secp384r1, 384 bits' <<<"$legacy" \
        || { echo "Legacy secp384r1 clients failed to connect. Keep secp384r1 as fallback after SecP384r1MLKEM1024."; exit 1; }
    hints:
      - "`/etc/nginx/conf.d/portal.conf` is owned by root, so editing it and reloading nginx both need `sudo`."
      - "Use `sudo sed -i 's/ssl_ecdh_curve .*/ssl_ecdh_curve SecP384r1MLKEM1024:secp384r1;/' /etc/nginx/conf.d/portal.conf`, then validate with `sudo nginx -t`."
      - "sudo nginx -t && sudo nginx -s reload"
    answer: |
      sudo sed -i 's/ssl_ecdh_curve .*/ssl_ecdh_curve SecP384r1MLKEM1024:secp384r1;/' /etc/nginx/conf.d/portal.conf
      sudo nginx -t && sudo nginx -s reload
  - text: Probe `portal.example.org:443` again, save the full report to `~/evidence/pqc-tls-after.txt`, and compare it with the baseline.
    walkthrough:
      - >-
        **Capture the post-change handshake.** Run the same `openssl s_client` probe against `portal.example.org:443`, saving its output to `~/evidence/pqc-tls-after.txt`. You can also test a legacy client with `-groups secp384r1` to confirm fallback still connects.
      - >-
        **Check peer authentication first.** Require `Protocol version: TLSv1.3`, `Verification: OK` and `Verified peername: portal.example.org`. Stop if verification fails—a group name alone cannot tell you who answered.
      - |
        **Diff before and after.** Unified diff (`-u`; check options with `diff --help`) marks removed lines with `-` and replacements with `+`:
        ```sh
        diff -u ~/evidence/pqc-tls-before.txt ~/evidence/pqc-tls-after.txt
        ```
      - >-
        **Identify what changed — and what stayed classical.** `Peer Temp Key: ECDH, secp384r1, 384 bits` should give way to `Negotiated TLS1.3 group: SecP384r1MLKEM1024`. The `TLS_AES_256_GCM_SHA384` cipher and `ecdsa_secp384r1_sha384` signature stay identical—certificate authentication still needs its own migration.
    check: |
      nginx -t
      test -s /home/user/evidence/pqc-tls-after.txt
      sha256sum -c --quiet /root/pqc-tls/inputs.sha256
      report=$(timeout 10 openssl s_client -connect portal.example.org:443 -tls1_3 -brief \
        -groups SecP384r1MLKEM1024:secp384r1 -verify_hostname portal.example.org -verify_return_error </dev/null 2>&1)
      grep -Fxq 'Protocol version: TLSv1.3' <<<"$report"
      grep -Fxq 'Verification: OK' <<<"$report"
      grep -Fxq 'Negotiated TLS1.3 group: SecP384r1MLKEM1024' <<<"$report"
      diff -q <(printf '%s\n' "$report") /home/user/evidence/pqc-tls-after.txt \
        || { echo "Save the fresh live s_client report from portal.example.org:443 after reloading nginx."; exit 1; }
    hints:
      - Look for `Negotiated TLS1.3 group: SecP384r1MLKEM1024`. The cipher and ECDSA signature should stay unchanged.
      - Re-run the same `openssl s_client` command from Checkpoint 1 and save it to `~/evidence/pqc-tls-after.txt`.
      - "openssl s_client -connect portal.example.org:443 -tls1_3 -brief -groups SecP384r1MLKEM1024:secp384r1 -verify_hostname portal.example.org -verify_return_error </dev/null 2>&1 | tee FILE"
    answer: |
      openssl s_client -connect portal.example.org:443 -tls1_3 -brief \
        -groups SecP384r1MLKEM1024:secp384r1 \
        -verify_hostname portal.example.org -verify_return_error \
        </dev/null 2>&1 | tee ~/evidence/pqc-tls-after.txt
warnings:
  - check: nginx -t
    text: "`nginx -t` reports a syntax error. Fix `/etc/nginx/conf.d/portal.conf` before reloading or the portal will fail to reload."
  - check: sha256sum -c --quiet /root/pqc-tls/inputs.sha256
    text: The portal certificate or private key changed. Edit only `/etc/nginx/conf.d/portal.conf` and keep private keys out of `~/evidence/`.
agent:
  prompt: |
    Enable hybrid TLS 1.3 key exchange on `<host>` (`/etc/nginx/conf.d/<site>.conf`) without breaking legacy clients or touching certificates/private keys.
    1. Inspect `/etc/nginx/conf.d/<site>.conf` to read the host’s current classical curve (`<classical>`, e.g., `secp384r1` or `X25519`), then choose a matching supported hybrid group (`<hybrid>`, e.g., `SecP384r1MLKEM1024` or `X25519MLKEM768`) from `openssl list -tls-groups -tls1_3`.
    2. Capture a live baseline probe offering that exact `<hybrid>:<classical>` pair (`openssl s_client -connect <host>:443 -tls1_3 -brief -groups <hybrid>:<classical> -verify_hostname <host> -verify_return_error </dev/null 2>&1`) and save it to `~/evidence/tls-before.txt`.
    3. Update `ssl_ecdh_curve <hybrid>:<classical>;` in `/etc/nginx/conf.d/<site>.conf`, validate with `sudo nginx -t`, and reload gracefully with `sudo nginx -s reload`.
    4. Probe `<host>:443` twice: first with the exact same `-groups <hybrid>:<classical>` command (save to `~/evidence/tls-after.txt`), then with `-groups <classical>` alone to prove legacy fallback still connects.
    5. Show `diff -u ~/evidence/tls-before.txt ~/evidence/tls-after.txt` and state explicitly what stayed classical.
  verify:
    - >-
      Inspect the `diff -u`: verify the same `-groups <hybrid>:<classical>` offer was used before and after, `Peer Temp Key` switched to `Negotiated TLS1.3 group`, **and** `Verification: OK` + `Verified peername` still pass.
    - >-
      Confirm the agent actually ran a legacy-only probe with `-groups <classical>` matching the configured fallback curve—agents often drop classical fallback curves and silently break older clients.
    - >-
      Check that `nginx -t` and `nginx -s reload` ran (an un-reloaded edit passes a file grep but does nothing on port 443).
    - >-
      Confirm private keys and certs were untouched and the summary notes that certificate authentication (e.g., ECDSA/RSA) is still classical.
---
`nginx` is serving `portal.example.org:443` with TLS 1.3 and AES-256-GCM. The change ticket calls for hybrid key establishment under RFC 10024 while keeping classical P-384 fallback for legacy clients. Capture a live baseline probe, update `/etc/nginx/conf.d/portal.conf`, validate and reload `nginx`, and prove what changed.

<!-- answer -->
```sh
sudo ss -tlnp | grep :443
cat /etc/nginx/conf.d/portal.conf
openssl s_client -connect portal.example.org:443 -tls1_3 -brief \
  -groups SecP384r1MLKEM1024:secp384r1 \
  -verify_hostname portal.example.org -verify_return_error \
  </dev/null 2>&1 | tee ~/evidence/pqc-tls-before.txt
sudo sed -i 's/ssl_ecdh_curve .*/ssl_ecdh_curve SecP384r1MLKEM1024:secp384r1;/' /etc/nginx/conf.d/portal.conf
sudo nginx -t && sudo nginx -s reload
openssl s_client -connect portal.example.org:443 -tls1_3 -brief \
  -groups SecP384r1MLKEM1024:secp384r1 \
  -verify_hostname portal.example.org -verify_return_error \
  </dev/null 2>&1 | tee ~/evidence/pqc-tls-after.txt
diff -u ~/evidence/pqc-tls-before.txt ~/evidence/pqc-tls-after.txt || test "$?" -eq 1
```

Modern clients now negotiate `SecP384r1MLKEM1024` (ephemeral P-384 ECDH + ML-KEM-1024), while legacy clients still fall back cleanly to `secp384r1`. AES-256-GCM still protects the data, and the same ECDSA certificate authenticates the portal.
