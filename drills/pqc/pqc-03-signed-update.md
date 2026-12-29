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
      - |
        **Identify the key.** Run `cd /srv/pqc-update`. Check the first line for `ML-DSA-87 Public-Key`. The release team supplied this key separately. The algorithm name alone cannot establish who owns it.
        ```sh
        openssl pkey -pubin -in trusted/vendor.pem -text_pub -noout | sed -n '1p'
        ```
      - |
        **Verify the first image.** `-verify` checks a signature. `-pubin` and `-inkey` select the trusted public key. `-rawin` passes the original image bytes as the message. `-sigfile` points to the detached signature.
        ```sh
        openssl pkeyutl -verify -pubin -inkey trusted/vendor.pem \
          -rawin -in mirror-a.bin -sigfile trusted/firmware.sig
        echo $?
        ```
      - >-
        **Read the result.** Run `echo $?` immediately after OpenSSL to see its exit status. `Signature Verified Successfully` with zero means the signature matches these bytes. `Signature Verification Failure` with a nonzero status means reject this image. If OpenSSL cannot open a file or read the key, fix that error and retry.
      - >-
        **Repeat for `mirror-b.bin`.** Change only the file after `-in`. Keep the public key and signature fixed. Record both results. Expect exactly one match, which may change on a new attempt.
    check: |
      cd /srv/pqc-update
      sha256sum -c --quiet /root/pqc-update/inputs.sha256
      actual=$(awk 'NF {$1=$1; print}' /home/user/evidence/pqc-signatures.txt | sort)
      test "$actual" = "$(cat /root/pqc-update/results)" || { echo "Check each mirror separately with the trusted public key and detached signature."; exit 1; }
    hints:
      - The images are the same size. Use the result for each filename to build the report.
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
      - In `/srv/pqc-update`, use `cp` to copy that file to `staged/firmware.bin`. Run `ls -la staged/` and check that it contains only the intended file.
      - |
        **Verify the copy.** Check the bytes that would actually ship, using the same key and signature. Require a successful verification and exit status zero. This confirms integrity and authenticity relative to that key. It says nothing about confidentiality or whether the firmware is safe to run.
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
      - Run `cat /srv/pqc-update/rollout.csv`. Follow each component to its owner, algorithm and upgrade status. Verifying one update only tested the firmware signing path.
      - Identify signature dependencies that still use ECDSA or RSA. ML-DSA already covers post-quantum signatures. The hybrid group establishes session keys and AES protects stored data. Neither belongs in a list of signature gaps.
      - Keep the first three fields of each qualifying row. For this rollout, replace `ready` with `migrate` and `blocked` with `isolate`. Read back your report and check each action against the source status.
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
Two mirrors delivered different firmware for the same device. The release team supplied an ML-DSA-87 public key and a detached signature through a separate trusted channel. Find the authentic copy, then identify which other components still rely on classical signatures.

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
