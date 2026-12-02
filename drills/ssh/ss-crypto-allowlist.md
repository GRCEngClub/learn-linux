---
id: ss-crypto-allowlist
type: task
lesson: ssh
controls: [SC-13, SC-8, CIS 3.10, CSF PR.DS-02]
level: practitioner
title: Restrict SSH algorithms
target_seconds: 480
setup: |
  install -d -m 755 /run/sshd
  install -d /etc/ssh/sshd_config.d
  printf '%s\n' 'Ciphers chacha20-poly1305@openssh.com,aes256-ctr' 'MACs hmac-sha2-256,umac-128@openssh.com' 'KexAlgorithms curve25519-sha256,ecdh-sha2-nistp256' > /etc/ssh/sshd_config.d/00-lab-crypto.conf
  sshd -T | grep -E '^(ciphers|macs|kexalgorithms) ' | sort > /root/lab-ssh-algorithms
cleanup: |
  rm -f /etc/ssh/sshd_config.d/00-lab-crypto.conf /root/lab-ssh-algorithms /home/user/evidence/ssh-algorithms.txt
steps:
  - text: Save the three effective algorithm lists from `sudo sshd -T` to `~/evidence/ssh-algorithms.txt` before editing.
    check: diff /root/lab-ssh-algorithms <(sort /home/user/evidence/ssh-algorithms.txt)
    hints:
      - Capture what sshd would offer with the current configuration.
      - Filter lines beginning with ciphers, macs or kexalgorithms followed by a space.
    answer: sudo sshd -T | grep -E '^(ciphers|macs|kexalgorithms) ' > ~/evidence/ssh-algorithms.txt
  - text: Edit `/etc/ssh/sshd_config.d/00-lab-crypto.conf` so every effective algorithm is on the baseline below. Keep at least one from each group.
    check: |
      sshd -t
      config=$(sshd -T)
      c='(aes(128|192|256)-ctr|aes(128|256)-gcm@openssh\.com)'
      m='hmac-sha2-(256|512)(-etm@openssh\.com)?'
      k='ecdh-sha2-nistp(256|384|521)'
      grep -Ex "ciphers ${c}(,${c})*" <<<"$config"
      grep -Ex "macs ${m}(,${m})*" <<<"$config"
      grep -Ex "kexalgorithms ${k}(,${k})*" <<<"$config"
    hints:
      - OpenSSH accepts comma-separated lists. Supply the complete desired list for each setting.
      - Check syntax with `sudo sshd -t` and inspect the effective settings again before restarting a real service.
    answer: |
      printf '%s\n' 'Ciphers aes256-gcm@openssh.com,aes256-ctr' 'MACs hmac-sha2-256-etm@openssh.com' 'KexAlgorithms ecdh-sha2-nistp256' | sudo tee /etc/ssh/sshd_config.d/00-lab-crypto.conf
warnings:
  - check: sshd -t
    text: The configuration fails syntax validation. Fix it before restarting sshd or remote administrators could lose access.
---
The SSH configuration review calls for algorithms from the following club baseline. Capture the original settings, then restrict what this server offers.

- Ciphers: AES-128/256-GCM (OpenSSH names) or AES-128/192/256-CTR.
- MACs: HMAC-SHA2-256 or HMAC-SHA2-512, including their OpenSSH encrypt-then-MAC variants.
- Key exchange: ECDH on NIST P-256, P-384 or P-521.

This exercise tests algorithm selection. A claim of FIPS validation also requires evidence about the cryptographic module and its operating environment.

<!-- answer -->
```sh
sudo sshd -T | grep -E '^(ciphers|macs|kexalgorithms) ' > ~/evidence/ssh-algorithms.txt
printf '%s\n' 'Ciphers aes256-gcm@openssh.com,aes256-ctr' 'MACs hmac-sha2-256-etm@openssh.com' 'KexAlgorithms ecdh-sha2-nistp256' | sudo tee /etc/ssh/sshd_config.d/00-lab-crypto.conf
sudo sshd -t
sudo sshd -T | grep -E '^(ciphers|macs|kexalgorithms) '
```
