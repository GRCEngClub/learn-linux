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
  - text: Inspect `trusted/vendor.pem` and verify each `mirror-*.bin` against `trusted/firmware.sig`. Save one line per file as `filename verified` or `filename rejected` in `~/evidence/pqc-signatures.txt`.
    check: |
      cd /srv/pqc-update
      sha256sum -c --quiet /root/pqc-update/inputs.sha256
      actual=$(awk 'NF {$1=$1; print}' /home/user/evidence/pqc-signatures.txt | sort)
      test "$actual" = "$(cat /root/pqc-update/results)" || { echo "Check each mirror separately with the trusted public key and detached signature."; exit 1; }
    hints:
      - "Use `openssl pkey -pubin -in trusted/vendor.pem -text_pub -noout` to identify the public key. Both files have the same size."
      - "Run `openssl pkeyutl -verify` on each image. Use its exit status in an `if` statement. Only a successful verification qualifies."
      - "openssl pkeyutl -verify -pubin -inkey PUBLIC_KEY -rawin -in IMAGE -sigfile SIGNATURE"
    answer: |
      cd /srv/pqc-update
      openssl pkey -pubin -in trusted/vendor.pem -text_pub -noout | sed -n '1p'
      for f in mirror-*.bin; do
        if openssl pkeyutl -verify -pubin -inkey trusted/vendor.pem -rawin -in "$f" -sigfile trusted/firmware.sig >/dev/null; then
          echo "$f verified"
        else
          echo "$f rejected"
        fi
      done > ~/evidence/pqc-signatures.txt
  - text: Copy only the verified image to `/srv/pqc-update/staged/firmware.bin`. Leave both original files in place. Do not execute or install the update.
    check: |
      cd /srv/pqc-update
      sha256sum -c --quiet /root/pqc-update/inputs.sha256
      test "$(find staged -mindepth 1 -print)" = staged/firmware.bin
      test -f staged/firmware.bin
      test ! -L staged/firmware.bin
      openssl pkeyutl -verify -pubin -inkey trusted/vendor.pem -rawin -in staged/firmware.bin -sigfile trusted/firmware.sig
    hints:
      - Read the verification report to select the source file. Each new attempt can have a different valid mirror.
      - "Use `cp` to preserve the original. Check the contents of `staged/` with `ls -la`."
      - "cp VERIFIED_IMAGE staged/firmware.bin"
    answer: |
      cd /srv/pqc-update
      cp "$(awk '$2=="verified" {print $1}' ~/evidence/pqc-signatures.txt)" staged/firmware.bin
  - text: From `rollout.csv`, record the remaining classical signature dependencies in `~/evidence/pqc-gaps.txt`. Use `component owner algorithm action` with spaces and one row per gap. Use `migrate` for ready components and `isolate` for blocked ones.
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
Two mirrors delivered different firmware for the same device. The release team supplied the ML-DSA-87 public key and detached signature through a separate trusted channel. Work in `/srv/pqc-update/`. Identify the authentic copy without running either file.

The team also needs a follow-up list. The lab policy calls for migrating classical signatures wherever an upgrade is ready. Isolate blocked components until their owners can upgrade them. The rollout covers more than firmware signing.

<!-- answer -->
```sh
cd /srv/pqc-update
openssl pkey -pubin -in trusted/vendor.pem -text_pub -noout | sed -n '1p'
for f in mirror-*.bin; do
  if openssl pkeyutl -verify -pubin -inkey trusted/vendor.pem -rawin -in "$f" -sigfile trusted/firmware.sig >/dev/null; then
    echo "$f verified"
  else
    echo "$f rejected"
  fi
done > ~/evidence/pqc-signatures.txt
cp "$(awk '$2=="verified" {print $1}' ~/evidence/pqc-signatures.txt)" staged/firmware.bin
awk -F, '$3 ~ /^(ECDSA|RSA)-/ {print $1,$2,$3,($4=="ready" ? "migrate" : "isolate")}' rollout.csv > ~/evidence/pqc-gaps.txt
```

Verification ties the exact staged bytes to the trusted signing key. The Identity team still needs to migrate the portal certificate. The Devices team should isolate the legacy recovery verifier and track its replacement.
