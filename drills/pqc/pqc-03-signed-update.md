---
id: pqc-03-signed-update
type: task
lesson: pqc
controls: [SI-7(15), RA-7, CSF ID.RA-09, CSF ID.RA-06]
level: practitioner
title: Verify an ML-DSA update and record migration gaps
target_seconds: 600
setup: |
  install -d -m 755 /srv/pqc-update/trusted
  install -d -m 700 -o user /srv/pqc-update/staged
  install -d -m 700 /root/pqc-update
  cd /srv/pqc-update
  # Each attempt has a fresh vendor key and two different simulated firmware images.
  key=/root/pqc-update/vendor.key
  trap 'rm -f "$key"' EXIT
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
  cat > rollout.csv <<'DATA'
  component,owner,algorithm,upgrade
  portal-key-exchange,Web,SecP384r1MLKEM1024,ready
  portal-certificate,Identity,ECDSA-P384,ready
  firmware-signing,Release,ML-DSA-87,ready
  recovery-verifier,Devices,RSA-3072,blocked
  backup-encryption,Storage,AES-256-GCM,ready
  DATA
  sha256sum trusted/vendor.pem trusted/firmware.sig mirror-*.bin rollout.csv > /root/pqc-update/inputs.sha256
cleanup: |
  rm -rf /srv/pqc-update /root/pqc-update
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
  - text: Record remaining classical signature dependencies in `~/evidence/pqc-gaps.txt`. Use `component owner algorithm action` with spaces, one row per gap.
    walkthrough:
      - >-
        **Read the migration tracker.** Run `cat /srv/pqc-update/rollout.csv`. Each row comes from the engineering teams’ rollout register: component, owning team, current algorithm and whether the vendor or platform is `ready` or `blocked`. Verifying one firmware release only proved the `firmware-signing` path.
      - >-
        **Separate signature gaps from other cryptography.** Identify components still using classical signature algorithms (`ECDSA` or `RSA`). `ML-DSA-87` already covers post-quantum signatures. The hybrid group establishes session keys and AES protects stored backups. Neither belongs in a list of signature gaps.
      - >-
        **Map readiness to action and verify.** Keep the first three fields of each qualifying row, replacing `ready` with `migrate` and `blocked` with `isolate`. Read back `~/evidence/pqc-gaps.txt` and check each action against `rollout.csv`.
    check: |
      actual=$(awk 'NF {$1=$1; print}' /home/user/evidence/pqc-gaps.txt | sort -u)
      expected=$(printf '%s\n' 'portal-certificate Identity ECDSA-P384 migrate' 'recovery-verifier Devices RSA-3072 isolate')
      test "$actual" = "$expected" || { echo "Review the certificate and recovery path. Check the owner and upgrade status for each classical signature."; exit 1; }
    hints:
      - A verified firmware image covers one signing path. The portal certificate and the recovery verifier have their own dependencies.
      - "Filter the algorithm column for ECDSA or RSA. AES protects stored data and the hybrid group establishes session keys."
      - "awk -F, 'CONDITION {print $1,$2,$3,($4==\"ready\" ? \"migrate\" : \"isolate\")}' rollout.csv"
    answer: |
      awk -F, '$3 ~ /^(ECDSA|RSA)-/ {print $1,$2,$3,($4=="ready" ? "migrate" : "isolate")}' /srv/pqc-update/rollout.csv > ~/evidence/pqc-gaps.txt
warnings:
  - check: cd /srv/pqc-update && sha256sum -c --quiet /root/pqc-update/inputs.sha256
    text: A source image, trusted file or rollout record changed. Preserve the originals, including the rejected image.
---
Two mirrors delivered different firmware for the same device. Through a separate trusted channel, the release team supplied an ML-DSA-87 public key and a detached signature under `/srv/pqc-update/trusted/`. The program team also placed their migration readiness tracker in `/srv/pqc-update/rollout.csv`, combining each owner’s current algorithm and upgrade status across all five crypto surfaces.

Find the authentic copy, stage and re-verify it, then record which other components still rely on classical signatures.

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
awk -F, '$3 ~ /^(ECDSA|RSA)-/ {print $1,$2,$3,($4=="ready" ? "migrate" : "isolate")}' rollout.csv > ~/evidence/pqc-gaps.txt
```

Verification ties the exact staged bytes to the trusted signing key. The Identity team still needs to migrate the portal certificate. The Devices team should isolate the legacy recovery verifier and track its replacement.
