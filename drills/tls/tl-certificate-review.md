---
id: tl-certificate-review
type: task
lesson: tls
controls: [SC-8, SC-13, SC-17, CIS 3.10, CSF PR.DS-02]
level: practitioner
title: Certificate review
target_seconds: 480
check_timeout: 20
setup: |
  rm -rf /srv/certs /home/user/evidence/expiring.txt /home/user/evidence/weak-keys.txt
  mkdir -p /srv/certs && cd /srv/certs
  mk() { openssl req -x509 -newkey "rsa:$2" -nodes -keyout "/tmp/$1.key" -out "$1.pem" -days "$3" -subj "/CN=$1.example.org" 2>/dev/null; rm -f "/tmp/$1.key"; }
  mk www 2048 365
  mk api 2048 12
  mk legacy-vpn 1024 700
  mk intranet 3072 200
  chmod 644 /srv/certs/*.pem
cleanup: |
  rm -rf /srv/certs /home/user/evidence/expiring.txt /home/user/evidence/weak-keys.txt
steps:
  - text: Save the file name of every certificate in `/srv/certs` that expires within 30 days to `~/evidence/expiring.txt`
    check: |
      diff <(echo api.pem) <(sed '/^$/d; s#.*/##' /home/user/evidence/expiring.txt | sort -u)
    hints:
      - "Every certificate has a `notAfter` date. `openssl x509` can print it, or test it against a number of seconds from now."
      - "`openssl x509 -help` lists `-checkend SECONDS`: exit status 1 means it expires within that time. 30 days is 2592000 seconds."
      - "for c in /srv/certs/*.pem; do openssl x509 -in \"$c\" -noout -checkend SECONDS >/dev/null || echo \"$c\"; done > FILE"
    answer: |
      for c in /srv/certs/*.pem; do openssl x509 -in "$c" -noout -checkend 2592000 >/dev/null || echo "$c"; done > ~/evidence/expiring.txt
  - text: Save the file name of every certificate with an RSA key under 2048 bits to `~/evidence/weak-keys.txt`
    check: |
      diff <(echo legacy-vpn.pem) <(sed '/^$/d; s#.*/##' /home/user/evidence/weak-keys.txt | sort -u)
    hints:
      - "The key size is in the certificate's public key section, printed as `Public-Key: (2048 bit)`."
      - "`openssl x509 -in FILE -noout -text` prints the whole certificate; `grep` the key line."
      - "for c in /srv/certs/*.pem; do openssl x509 -in \"$c\" -noout -text | grep -q '(BITS bit)' && echo \"$c\"; done > FILE"
    answer: |
      for c in /srv/certs/*.pem; do
        bits=$(openssl x509 -in "$c" -noout -text | grep -oE 'Public-Key: \([0-9]+' | grep -oE '[0-9]+$')
        [ "$bits" -lt 2048 ] && echo "$c"
      done > ~/evidence/weak-keys.txt || true
---
SC-8 and SC-13 call for strong, working encryption in transit, and SC-17 for managed certificates.
Four certificates are deployed in `/srv/certs`.

Find the ones that are about to expire, and the ones whose keys are too short.

<!-- answer -->
```sh
for c in /srv/certs/*.pem; do openssl x509 -in "$c" -noout -checkend 2592000 >/dev/null || echo "$c"; done > ~/evidence/expiring.txt
for c in /srv/certs/*.pem; do
  bits=$(openssl x509 -in "$c" -noout -text | grep -oE 'Public-Key: \([0-9]+' | grep -oE '[0-9]+$')
  [ "$bits" -lt 2048 ] && echo "$c"
done > ~/evidence/weak-keys.txt || true
```
