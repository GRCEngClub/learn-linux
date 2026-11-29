---
id: en-fips-status
type: task
lesson: encryption
controls: [SC-13, CSF PR.PS-01]
level: beginner
title: Is this server in FIPS mode?
setup: |
  install -d -m 700 /root/lab-fips
  flag=/proc/sys/crypto/fips_enabled
  if test -e "$flag"; then cat "$flag"; else echo 'fips_enabled missing'; fi > /root/lab-fips/kernel
  openssl list -providers > /root/lab-fips/providers
  printf 'audit sample' | openssl md5 > /root/lab-fips/digest
cleanup: |
  rm -rf /root/lab-fips
  rm -f /home/user/evidence/fips-{kernel,providers,md5}.txt
steps:
  - text: Save the value of `/proc/sys/crypto/fips_enabled` to `~/evidence/fips-kernel.txt`. If the file is absent, record `fips_enabled missing`.
    check: diff /root/lab-fips/kernel /home/user/evidence/fips-kernel.txt
    hints:
      - The kernel exposes its FIPS mode flag through procfs when available.
      - Inspect the path before interpreting the value. A missing file is evidence on this host.
    answer: |
      flag=/proc/sys/crypto/fips_enabled
      if test -e "$flag"; then cat "$flag"; else echo 'fips_enabled missing'; fi > ~/evidence/fips-kernel.txt
  - text: Save OpenSSL's active provider listing to `~/evidence/fips-providers.txt`.
    check: diff /root/lab-fips/providers /home/user/evidence/fips-providers.txt
    hints:
      - OpenSSL providers supply implementations of cryptographic operations.
      - Look for the providers option in `openssl list -help`.
    answer: openssl list -providers > ~/evidence/fips-providers.txt
  - text: Hash the exact text `audit sample` (without a newline) with `openssl md5` and save its output to `~/evidence/fips-md5.txt`.
    check: diff /root/lab-fips/digest /home/user/evidence/fips-md5.txt
    hints:
      - This tests whether this OpenSSL invocation permits MD5 for an ordinary digest.
      - Feed the bytes with `printf` so the input has no trailing newline.
    answer: printf 'audit sample' | openssl md5 > ~/evidence/fips-md5.txt
---
An auditor asks what evidence supports a claim that this Alpine server operates in FIPS mode. Collect the kernel indicator, the providers active in this OpenSSL invocation, and the result of a digest probe. Leave the configuration as you found it.

<!-- answer -->
```sh
flag=/proc/sys/crypto/fips_enabled
if test -e "$flag"; then cat "$flag"; else echo 'fips_enabled missing'; fi > ~/evidence/fips-kernel.txt
openssl list -providers > ~/evidence/fips-providers.txt
printf 'audit sample' | openssl md5 > ~/evidence/fips-md5.txt
```

Finding on the practice disk: the kernel flag is absent, OpenSSL lists only its default provider, and the ordinary MD5 digest succeeds. Record this server as not FIPS-enabled. On a system claiming validated cryptography, also check the module certificate, version, operating environment and security policy.
