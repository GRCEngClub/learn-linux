---
id: pqc-03-signed-update
type: task
lesson: pqc
controls: [SI-7(15), RA-7, CSF ID.RA-09, CSF ID.RA-06]
level: practitioner
title: Verify an ML-DSA update and audit classical keys
target_seconds: 600
setup: |
  install -d -m 755 /srv/pqc-update/trusted /srv/pqc-update/recovery /etc/ssl/pqc
  install -d -m 700 -o user /srv/pqc-update/staged
  install -d -m 700 /root/pqc-update
  cd /srv/pqc-update
  # Each attempt has a fresh vendor key and two different simulated firmware images.
  key=/root/pqc-update/vendor.key
  rec_key=/root/pqc-update/recovery.key
  portal_key=/root/pqc-update/portal.key
  trap 'rm -f "$key" "$rec_key" "$portal_key"' EXIT
  openssl genpkey -algorithm ML-DSA-87 -out "$key"
  openssl pkey -in "$key" -pubout -out trusted/vendor.pem
  openssl rand -out mirror-a.bin 4096
  openssl rand -out mirror-b.bin 4096
  signed=mirror-a.bin
  if (( RANDOM % 2 )); then signed=mirror-b.bin; fi
  openssl pkeyutl -sign -inkey "$key" -rawin -in "$signed" -out trusted/firmware.sig
  for f in mirror-*.bin; do
    if [[ $f == "$signed" ]]; then echo "$f verified"; else echo "$f rejected"; fi
  done > /root/pqc-update/results
  # Real host certificate and legacy verifier key for Checkpoint 3's on-disk crypto audit.
  openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:secp384r1 -sha384 -noenc \
    -subj /CN=portal.example.org -addext subjectAltName=DNS:portal.example.org \
    -days 365 -keyout "$portal_key" -out /etc/ssl/pqc/portal.pem 2>/dev/null
  openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:3072 -out "$rec_key" 2>/dev/null
  openssl pkey -in "$rec_key" -pubout -out recovery/verifier.pem 2>/dev/null
  chmod 644 /etc/ssl/pqc/portal.pem recovery/verifier.pem trusted/vendor.pem trusted/firmware.sig mirror-*.bin
  cat > rollout.csv <<'DATA'
  component,owner,artifact,upgrade
  portal-certificate,Identity,/etc/ssl/pqc/portal.pem,ready
  firmware-signing,Release,/srv/pqc-update/trusted/vendor.pem,ready
  recovery-verifier,Devices,/srv/pqc-update/recovery/verifier.pem,blocked
  DATA
  sha256sum trusted/vendor.pem trusted/firmware.sig mirror-*.bin recovery/verifier.pem /etc/ssl/pqc/portal.pem rollout.csv > /root/pqc-update/inputs.sha256
cleanup: |
  rm -rf /srv/pqc-update /root/pqc-update /etc/ssl/pqc
  rm -f /home/user/evidence/pqc-{signatures,gaps}.txt
steps:
  - text: Verify both images. Write one line per file as `filename verified` or `filename rejected` in `~/evidence/pqc-signatures.txt`.
    walkthrough:
      - >-
        **Inspect the artifacts first.** Run `cd /srv/pqc-update`, `ls -la`, `ls -la trusted/`, and `head -n 3 trusted/vendor.pem`. Seeing `-----BEGIN PUBLIC KEY-----` confirms `vendor.pem` is a PEM-encoded public key. Both mirror files are 4096 bytes, so size cannot distinguish them.
      - |
        **Discover the OpenSSL tools and flags.** Run `openssl help 2>&1` to find the key and signature commands (`list`, `pkey`, `pkeyutl`). Check that this OpenSSL build supports ML-DSA, then look up the exact options instead of memorizing them:
        ```sh
        openssl list -signature-algorithms | grep -i ml-dsa
        openssl pkey -help 2>&1 | grep -E '^ -(in|pubin|text_pub|noout)\b'
        openssl pkeyutl -help 2>&1 | grep -E '^ -(verify|pubin|inkey|rawin|in|sigfile)\b'
        ```
        Notice `-rawin`: ML-DSA computes its own message digest internally per FIPS 204, which is why you verify raw file bytes with `openssl pkeyutl -verify -rawin` instead of `openssl dgst`.
      - |
        **Identify the key and verify `mirror-a.bin`.** Check line 1 of `vendor.pem` for `ML-DSA-87 Public-Key` (the algorithm name never proves who owns the key; the separate trusted release channel does). Then verify `mirror-a.bin` and immediately print its exit status:
        ```sh
        openssl pkey -pubin -in trusted/vendor.pem -text_pub -noout | sed -n '1p'
        openssl pkeyutl -verify -pubin -inkey trusted/vendor.pem \
          -rawin -in mirror-a.bin -sigfile trusted/firmware.sig
        echo $?
        ```
      - >-
        **Read the result and repeat for `mirror-b.bin`.** `Signature Verified Successfully` with exit status `0` means the signature matches those exact bytes (`verified`). `Signature Verification Failure` with a nonzero status means reject that image (`rejected`). If OpenSSL reports a missing file or unreadable key, fix that error and retry. Run the same verification on `mirror-b.bin` and record both results in `~/evidence/pqc-signatures.txt`. Expect one match, which can change on a new attempt.
    check: |
      cd /srv/pqc-update
      sha256sum -c --quiet /root/pqc-update/inputs.sha256
      actual=$(awk 'NF {$1=$1; print}' /home/user/evidence/pqc-signatures.txt | sort)
      test "$actual" = "$(cat /root/pqc-update/results)" || { echo "Check each mirror separately with the trusted public key and detached signature."; exit 1; }
    hints:
      - The images are the same size. Use the verification outcome for each filename to build the report.
      - Loop over `mirror-*.bin` and use the OpenSSL command as the condition in an `if` statement. Keep its diagnostics separate from the two evidence lines.
      - "for f in mirror-*.bin; do if result=$(VERIFY_COMMAND); then echo \"$f verified\"; elif [ \"$result\" = 'Signature Verification Failure' ]; then echo \"$f rejected\"; fi; done > FILE"
    answer: |
      cd /srv/pqc-update
      openssl pkey -pubin -in trusted/vendor.pem -text_pub -noout | sed -n '1p'
      for f in mirror-*.bin; do
        if result=$(openssl pkeyutl -verify -pubin -inkey trusted/vendor.pem -rawin -in "$f" -sigfile trusted/firmware.sig); then
          echo "$f verified"
        elif [ "$result" = 'Signature Verification Failure' ]; then
          echo "$f rejected"
        else
          echo "Could not check $f. Review the OpenSSL error and retry." >&2
          break
        fi
      done > ~/evidence/pqc-signatures.txt
  - text: Stage only the verified image as `/srv/pqc-update/staged/firmware.bin`. Preserve both originals. Do not run or install the firmware.
    walkthrough:
      - Run `cat ~/evidence/pqc-signatures.txt`. Require one `verified` and one `rejected` result. Stop if either is missing.
      - In `/srv/pqc-update`, use `cp` to copy that file to `staged/firmware.bin`. Run `ls -la staged/` to check that it contains only the intended file, and confirm the copy matches byte for byte with `cmp`.
      - |
        **Verify the copy.** Check the bytes that would actually ship, using the same key and signature. Require `Signature Verified Successfully` and exit status zero. This confirms integrity and authenticity relative to `vendor.pem`. It says nothing about confidentiality or whether the firmware is safe to run.
        ```sh
        openssl pkeyutl -verify -pubin -inkey trusted/vendor.pem \
          -rawin -in staged/firmware.bin -sigfile trusted/firmware.sig
        echo $?
        ```
    check: |
      cd /srv/pqc-update
      sha256sum -c --quiet /root/pqc-update/inputs.sha256
      test "$(find staged -mindepth 1 -print)" = staged/firmware.bin
      test -f staged/firmware.bin
      test ! -L staged/firmware.bin
      openssl pkeyutl -verify -pubin -inkey trusted/vendor.pem -rawin -in staged/firmware.bin -sigfile trusted/firmware.sig
    hints:
      - Read the verification report to select the source file. Each new attempt can have a different valid mirror.
      - "The second field in each report line is the verdict. Use `awk` to print the first field for the matching line."
      - "cp VERIFIED_IMAGE staged/firmware.bin"
    answer: |
      cd /srv/pqc-update
      cp "$(awk '$2=="verified" {print $1}' ~/evidence/pqc-signatures.txt)" staged/firmware.bin
      openssl pkeyutl -verify -pubin -inkey trusted/vendor.pem -rawin -in staged/firmware.bin -sigfile trusted/firmware.sig
  - text: Inspect the real key and certificate files listed in `/srv/pqc-update/rollout.csv`. Record remaining classical signature dependencies in `~/evidence/pqc-gaps.txt` as `component owner algorithm action`.
    walkthrough:
      - |
        **Inspect the real PEM files on disk.** Run `cat /srv/pqc-update/rollout.csv`. The tracker gives each component’s owner, file path and upgrade status—not its algorithm. Inspect the actual files with `openssl x509` and `openssl pkey` instead of trusting a spreadsheet:
        ```sh
        openssl x509 -in /etc/ssl/pqc/portal.pem -noout -text | \
          grep -E 'Public Key Algorithm|ASN1 OID'
        openssl pkey -pubin -in /srv/pqc-update/recovery/verifier.pem \
          -text_pub -noout | sed -n '1p'
        ```
      - >-
        **Separate classical keys from post-quantum ones.** `/etc/ssl/pqc/portal.pem` uses an elliptic-curve key on `secp384r1` (`ECDSA-P384`). `/srv/pqc-update/recovery/verifier.pem` is a `3072 bit` RSA public key (`RSA-3072`). `/srv/pqc-update/trusted/vendor.pem` is already `ML-DSA-87`, so exclude it. You can also check host SSH key exchange with `sudo sshd -T | grep '^kexalgorithms '`—OpenSSH 10 already includes `mlkem768x25519-sha256`.
      - >-
        **Map readiness to action and verify.** Write one line per classical signature gap to `~/evidence/pqc-gaps.txt` as `component owner algorithm action`, replacing `ready` with `migrate` and `blocked` with `isolate`. Read back `~/evidence/pqc-gaps.txt` and check each line against the inspected files and `rollout.csv`.
    check: |
      actual=$(awk 'NF {$1=$1; print}' /home/user/evidence/pqc-gaps.txt | sort -u)
      expected=$(printf '%s\n' 'portal-certificate Identity ECDSA-P384 migrate' 'recovery-verifier Devices RSA-3072 isolate')
      test "$actual" = "$expected" || { echo "Inspect each PEM file in rollout.csv with openssl x509 or openssl pkey, then map ready->migrate and blocked->isolate."; exit 1; }
    hints:
      - "Use `head -n 1 FILE` to see whether a PEM file is a `CERTIFICATE` (`openssl x509`) or `PUBLIC KEY` (`openssl pkey -pubin`)."
      - "Record `ECDSA-P384` for the `secp384r1` portal certificate (`ready` -> `migrate`) and `RSA-3072` for the 3072-bit recovery verifier (`blocked` -> `isolate`)."
      - |
        while IFS=, read -r comp owner path status; do
          if [[ $comp == component ]]; then continue; fi
          if grep -q 'BEGIN CERTIFICATE' "$path"; then
            info=$(openssl x509 -in "$path" -noout -text)
          else
            info=$(openssl pkey -pubin -in "$path" -text_pub -noout)
          fi
          alg=""
          if grep -q 'ASN1 OID: secp384r1' <<<"$info"; then alg=ECDSA-P384
          elif grep -q 'Public-Key: (3072 bit)' <<<"$info"; then alg=RSA-3072
          fi
          if [[ -n $alg ]]; then
            action=isolate; if [[ $status == ready ]]; then action=migrate; fi
            echo "$comp $owner $alg $action"
          fi
        done < /srv/pqc-update/rollout.csv > FILE
    answer: |
      while IFS=, read -r comp owner path status; do
        if [[ $comp == component ]]; then continue; fi
        if grep -q 'BEGIN CERTIFICATE' "$path"; then
          info=$(openssl x509 -in "$path" -noout -text)
        else
          info=$(openssl pkey -pubin -in "$path" -text_pub -noout)
        fi
        alg=""
        if grep -q 'ASN1 OID: secp384r1' <<<"$info"; then alg=ECDSA-P384
        elif grep -q 'Public-Key: (3072 bit)' <<<"$info"; then alg=RSA-3072
        fi
        if [[ -n $alg ]]; then
          action=isolate
          if [[ $status == ready ]]; then action=migrate; fi
          echo "$comp $owner $alg $action"
        fi
      done < /srv/pqc-update/rollout.csv > ~/evidence/pqc-gaps.txt
warnings:
  - check: cd /srv/pqc-update && sha256sum -c --quiet /root/pqc-update/inputs.sha256
    text: A source image, trusted file, certificate, verifier key or rollout record changed. Preserve the originals, including the rejected image.
agent:
  prompt: |
    Verify a PQC-signed release artifact and audit on-disk keys without trusting algorithm columns in spreadsheets or tickets.
    1. Inspect the out-of-band trusted public key (`openssl pkey -pubin -in <trusted-key.pem> -text_pub -noout`) to confirm its algorithm (e.g., ML-DSA-87).
    2. Verify each candidate artifact’s raw bytes with `openssl pkeyutl -verify -pubin -inkey <trusted-key.pem> -rawin -in <artifact> -sigfile <artifact.sig>` and record each exact verdict and shell exit status (`0` vs nonzero). Do not use `openssl dgst` for ML-DSA.
    3. Stage only the verified copy, keep all original/rejected artifacts untouched for audit trail, and re-verify the staged bytes.
    4. For every certificate and public key path referenced on this host, inspect the actual PEM file (`openssl x509 -noout -text` or `openssl pkey -pubin -text_pub -noout`) and list remaining classical signature dependencies with owner and action (`migrate` vs `isolate`). Separately check `sudo sshd -T | grep -E '^(kexalgorithms|hostkeyalgorithms) '` to distinguish SSH key exchange from classical SSH host-key signatures.
  verify:
    - Make sure the agent used `openssl pkeyutl -verify -rawin` (ML-DSA hashes internally per FIPS 204; agents frequently hallucinate `openssl dgst -verify` flags that fail).
    - Check that it distinguishes a **signature mismatch** (`Signature Verification Failure`) from a broken file path or bad flag—both exit nonzero.
    - Confirm the staged copy itself was re-verified and rejected originals were preserved, not deleted.
    - Check that every reported key algorithm came from inspecting the actual PEM file on disk rather than repeating a tracker column, and that SSH key exchange (`kexalgorithms`) isn’t confused with classical SSH host-key signatures (`hostkeyalgorithms`).
---
Two mirrors delivered different firmware for the same device. Through a separate trusted channel, the release team supplied an ML-DSA-87 public key and a detached signature under `/srv/pqc-update/trusted/`. The migration tracker in `/srv/pqc-update/rollout.csv` points to the key and certificate files on this server without assuming their algorithms.

Find the authentic firmware copy, stage and re-verify it, then inspect the PEM files on disk to record which components still rely on classical signatures.

<!-- answer -->
```sh
cd /srv/pqc-update
openssl pkey -pubin -in trusted/vendor.pem -text_pub -noout | sed -n '1p'
for f in mirror-*.bin; do
  if result=$(openssl pkeyutl -verify -pubin -inkey trusted/vendor.pem -rawin -in "$f" -sigfile trusted/firmware.sig); then
    echo "$f verified"
  elif [ "$result" = 'Signature Verification Failure' ]; then
    echo "$f rejected"
  else
    echo "Could not check $f. Review the OpenSSL error and retry." >&2
    break
  fi
done > ~/evidence/pqc-signatures.txt
report=~/evidence/pqc-signatures.txt
cat "$report"
if [ "$(grep -c ' verified$' "$report")" -eq 1 ] && [ "$(grep -c ' rejected$' "$report")" -eq 1 ]; then
  cp "$(awk '$2=="verified" {print $1}' "$report")" staged/firmware.bin &&
    openssl pkeyutl -verify -pubin -inkey trusted/vendor.pem -rawin -in staged/firmware.bin -sigfile trusted/firmware.sig
fi
while IFS=, read -r comp owner path status; do
  if [[ $comp == component ]]; then continue; fi
  if grep -q 'BEGIN CERTIFICATE' "$path"; then
    info=$(openssl x509 -in "$path" -noout -text)
  else
    info=$(openssl pkey -pubin -in "$path" -text_pub -noout)
  fi
  alg=""
  if grep -q 'ASN1 OID: secp384r1' <<<"$info"; then alg=ECDSA-P384
  elif grep -q 'Public-Key: (3072 bit)' <<<"$info"; then alg=RSA-3072
  fi
  if [[ -n $alg ]]; then
    action=isolate
    if [[ $status == ready ]]; then action=migrate; fi
    echo "$comp $owner $alg $action"
  fi
done < /srv/pqc-update/rollout.csv > ~/evidence/pqc-gaps.txt
```

Verification ties the exact staged bytes to the trusted signing key. Inspecting the PEM files on disk confirms the Identity team still needs to migrate the portal certificate and the Devices team should isolate the legacy RSA-3072 recovery verifier.
