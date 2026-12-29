# Migrating to Post-Quantum Cryptography with AI Agents

When an organization hands you a mandate like *"we need to migrate our servers to post-quantum cryptography"*, you will probably use an AI coding or ops agent (Claude Code, Codex, Cursor, etc.) to move fast across dozens of hosts.

The reason to practice the Linux fundamentals in the [PQC drills](../drills/pqc/) first is **not** to memorize OpenSSL flags. It is so you know **what constraints to give an agent** and **how to spot when it cuts corners or hallucinates a passing result**.

> **Rule of thumb:** Never ask an agent to *"migrate this server to PQC."* Split the work into three scoped phases—**read-only discovery**, **one guarded rollout with fallback**, and **artifact/key verification**—and require raw command output as receipts at every step.

---

## Phase 1: Read-only host & TLS inventory

Do not let an agent edit production configs during discovery. Force it to verify its own client capabilities first, inspect live listening sockets, and separate **cipher** from **key exchange** from **certificate signature**.

### Prompt template

```text
Read-only PQC inventory on this host — do not edit configs or restart services.
1. Print `openssl version` and `openssl list -tls-groups -tls1_3` to confirm this client can actually offer ML-KEM hybrid groups (no false negatives).
2. List every listening TLS socket (`sudo ss -tlnp`) and locate the corresponding proxy/web configs.
3. Probe each live `<host>:443` endpoint with `openssl s_client -connect <host>:443 -tls1_3 -brief -groups SecP384r1MLKEM1024:X25519MLKEM768:secp384r1:X25519 -verify_hostname <host> -verify_return_error </dev/null 2>&1`.
4. Record the negotiated key exchange group (`Negotiated TLS1.3 group:` or `Peer Temp Key:`) separately from the AES cipher and certificate signature.
5. Join the live probe results with `<asset-register.csv>` and prioritize classical key exchange on internet-facing, critical, or long-retention (>= 7 years) services. Save raw outputs and a CSV summary under `~/evidence/`.
```

### Verify the agent’s receipts

- **Cipher vs. key exchange:** `TLS_AES_256_GCM_SHA384` tells you nothing about post-quantum key exchange. Look specifically for `Negotiated TLS1.3 group: ...MLKEM...` (hybrid) vs. `Peer Temp Key: ECDH, secp384r1` / `X25519` (classical).
- **Live port vs. config grep:** Require `s_client` output against the live listening port. A config file change that was never reloaded is not running in production.
- **Client capability check:** An older OpenSSL client cannot offer hybrid groups and will report every PQC-ready server as classical.

---

## Phase 2: Enable hybrid TLS 1.3 (with classical fallback)

Once you know which service to migrate first, scope the agent to **one virtual host**, require a **before/after diff**, and insist on **classical fallback** so legacy clients do not break.

### Prompt template

```text
Enable hybrid TLS 1.3 key exchange on `<host>` (`/etc/nginx/conf.d/<site>.conf`) without breaking legacy clients or touching certificates/private keys.
1. Inspect `/etc/nginx/conf.d/<site>.conf` to read the host’s current classical curve (`<classical>`, e.g., `secp384r1` or `X25519`), then choose a matching supported hybrid group (`<hybrid>`, e.g., `SecP384r1MLKEM1024` or `X25519MLKEM768`) from `openssl list -tls-groups -tls1_3`.
2. Capture a live baseline probe offering that exact `<hybrid>:<classical>` pair (`openssl s_client -connect <host>:443 -tls1_3 -brief -groups <hybrid>:<classical> -verify_hostname <host> -verify_return_error </dev/null 2>&1`) and save it to `~/evidence/tls-before.txt`.
3. Update `ssl_ecdh_curve <hybrid>:<classical>;` in `/etc/nginx/conf.d/<site>.conf`, validate with `sudo nginx -t`, and reload gracefully with `sudo nginx -s reload`.
4. Probe `<host>:443` twice: first with the exact same `-groups <hybrid>:<classical>` command (save to `~/evidence/tls-after.txt`), then with `-groups <classical>` alone to prove legacy fallback still connects.
5. Show `diff -u ~/evidence/tls-before.txt ~/evidence/tls-after.txt` and state explicitly what stayed classical.
```

### Verify the agent’s receipts

- **Check the diff:** Confirm both before and after probes used the same `-groups <hybrid>:<classical>` offer, `-Peer Temp Key` became `+Negotiated TLS1.3 group: <hybrid>`, and `Verification: OK` + `Verified peername: <host>` remain intact.
- **Check fallback explicitly:** Agents frequently configure hybrid-only curves (`ssl_ecdh_curve <hybrid>;`), which breaks older browsers, curl builds, and internal clients. Require proof of a passing `-groups <classical>` handshake matching the configured fallback curve.
- **Check what stayed classical:** Enabling ML-KEM protects key establishment against harvest-now, decrypt-later attacks, but the server’s TLS certificate signature (typically ECDSA or RSA) still requires its own migration path.

---

## Phase 3: Verify PQC signatures & audit real PEM keys on disk

Spreadsheets, CMDBs, and rollout tickets drift out of date. Direct the agent to verify raw bytes and inspect the actual PEM files on disk.

### Prompt template

```text
Verify a PQC-signed release artifact and audit on-disk keys without trusting algorithm columns in spreadsheets or tickets.
1. Inspect the out-of-band trusted public key (`openssl pkey -pubin -in <trusted-key.pem> -text_pub -noout`) to confirm its algorithm (e.g., ML-DSA-87).
2. Verify each candidate artifact’s raw bytes with `openssl pkeyutl -verify -pubin -inkey <trusted-key.pem> -rawin -in <artifact> -sigfile <artifact.sig>` and record each exact verdict and shell exit status (`0` vs nonzero). Do not use `openssl dgst` for ML-DSA.
3. Stage only the verified copy, keep all original/rejected artifacts untouched for audit trail, and re-verify the staged bytes.
4. For every certificate and public key path referenced on this host, inspect the actual PEM file (`openssl x509 -noout -text` or `openssl pkey -pubin -text_pub -noout`) and list remaining classical signature dependencies with owner and action (`migrate` vs `isolate`). Separately check `sudo sshd -T | grep -E '^(kexalgorithms|hostkeyalgorithms) '` to distinguish SSH key exchange from classical SSH host-key signatures.
```

### Verify the agent’s receipts

- **Right OpenSSL subcommand:** ML-DSA hashes internally per FIPS 204, so `openssl dgst -verify` fails; verify with `openssl pkeyutl -verify -rawin`.
- **Nonzero exit status triage:** Confirm the agent distinguishes `Signature Verification Failure` (tampered/wrong artifact) from an operational error like a missing file or unreadable key.
- **On-disk PEM ground truth:** Every reported key type (`ECDSA-P384`, `RSA-3072`, `ML-DSA-87`) should trace back to `openssl x509` / `openssl pkey` output, and SSH findings should keep key exchange (`kexalgorithms`) separate from host-key signatures (`hostkeyalgorithms`) using effective config (`sudo sshd -T`), not raw `sshd_config` lines.

---

## Five classic PQC mistakes AI agents make

| Mistake | Why it happens | Quick check to catch it |
| --- | --- | --- |
| Calling AES-256 "quantum-safe" | Confuses symmetric data encryption with asymmetric key exchange | Check `Peer Temp Key` vs. `Negotiated TLS1.3 group` in `s_client -brief` |
| Dropping classical fallback | Hardens `ssl_ecdh_curve` to hybrid-only, breaking legacy clients | Run `openssl s_client -connect <host>:443 -tls1_3 -brief -groups <classical> </dev/null` matching the configured fallback curve |
| Editing nginx without reloading | Edits `/etc/nginx/conf.d/*.conf` and greps the file as "proof" | Require `sudo nginx -t && sudo nginx -s reload` plus a fresh live `s_client` probe |
| Running `openssl dgst` on ML-DSA | Treats FIPS 204 like RSA/ECDSA hash-then-sign | Require `openssl pkeyutl -verify -pubin -rawin` and exact exit status |
| Trusting a tracker’s algorithm column | Summarizes CSV/ticket metadata without reading files on disk | Require `openssl x509` / `openssl pkey` output for each PEM path and `sudo sshd -T` for SSH |
