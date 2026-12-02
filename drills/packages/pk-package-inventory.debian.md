---
id: pk-package-inventory
type: task
lesson: packages
distro: debian
controls: [CM-8, SI-2, CIS 2.1, CSF ID.AM-02]
level: beginner
title: Package inventory
target_seconds: 300
setup: |
  rm -f /home/user/evidence/packages.txt /home/user/evidence/openssl-version.txt
cleanup: |
  rm -f /home/user/evidence/packages.txt /home/user/evidence/openssl-version.txt
steps:
  - text: Save the binary package name and installed version of every installed Debian package to `~/evidence/packages.txt`, one whitespace-separated pair per line. Retain any architecture suffix printed in the binary package name.
    check: |
      expected=$(dpkg-query -W -f='${db:Status-Status} ${binary:Package} ${Version}\n' | awk '$1 == "installed" {print $2, $3}' | sort)
      test -n "$expected"
      diff -b <(printf '%s\n' "$expected") <(sed '/^[[:space:]]*$/d' /home/user/evidence/packages.txt | sort)
    hints:
      - APT installs packages, and dpkg tracks their installed state. Query the local dpkg database for this inventory.
      - Use `dpkg-query -W` with a format string that prints the status, binary package name and version. Filter the results to installed packages.
      - "Format fields include `${db:Status-Status}`, `${binary:Package}` and `${Version}`. Single quotes keep the shell from expanding them."
    answer: |
      dpkg-query -W -f='${db:Status-Status} ${binary:Package} ${Version}\n' | awk '$1 == "installed" {print $2, $3}' > ~/evidence/packages.txt
  - text: Save the installed Debian package version of `openssl` to `~/evidence/openssl-version.txt`. Include the complete Debian revision.
    check: test "$(cat /home/user/evidence/openssl-version.txt)" = "$(dpkg-query -W -f='${Version}' openssl)"
    hints:
      - A vendor advisory usually refers to a package version, including any distribution-specific revision.
      - The last argument to `dpkg-query -W` can be an exact package name.
      - |-
        dpkg-query -W -f='${Version}\n' PACKAGE > FILE
    answer: |
      dpkg-query -W -f='${Version}\n' openssl > ~/evidence/openssl-version.txt
---
A reviewer needs the package inventory for this Debian server and its exact OpenSSL package version to compare against a Debian security advisory. Query the installed software on the server, including the distribution revision in each version number.

<!-- answer -->
```sh
dpkg-query -W -f='${db:Status-Status} ${binary:Package} ${Version}\n' | awk '$1 == "installed" {print $2, $3}' > ~/evidence/packages.txt
dpkg-query -W -f='${Version}\n' openssl > ~/evidence/openssl-version.txt
```
