---
id: pk-package-inventory
type: task
lesson: packages
distro: alpine
controls: [CM-8, SI-2, CIS 2.1, CSF ID.AM-02]
level: beginner
title: Package inventory
target_seconds: 300
setup: |
  rm -f /home/user/evidence/packages.txt /home/user/evidence/openssl-version.txt
cleanup: |
  rm -f /home/user/evidence/packages.txt /home/user/evidence/openssl-version.txt
steps:
  - text: Save every installed package with its version (one per line, like `bash-5.3.3-r1`) to `~/evidence/packages.txt`
    check: |
      grep -E '^[PV]:' /lib/apk/db/installed | awk '
        FILENAME == ARGV[1] {
          if (/^P:/) name = substr($0, 3)
          if (/^V:/ && name != "") {
            expected[name "-" substr($0, 3)] = 1
            packages++
            name = ""
          }
          next
        }
        /^$/ { next }
        !($0 in expected) {
          print "Unexpected or duplicate entry: " $0
          failed = 1
        }
        { delete expected[$0] }
        END {
          for (entry in expected) {
            print "Missing entry: " entry
            failed = 1
          }
          exit (failed || !packages)
        }
      ' - /home/user/evidence/packages.txt
    hints:
      - "Alpine's package manager is `apk`. Its `info` command lists installed packages; one flag adds the versions."
      - "`apk info --help` lists the options; `-v` means verbose."
      - apk info -v > FILE
    answer: apk info -v > ~/evidence/packages.txt
  - text: Save the installed version of the `openssl` package (for example `3.5.9-r1`) to `~/evidence/openssl-version.txt`
    check: |
      grep -E '^[PV]:' /lib/apk/db/installed | awk '
        FILENAME == ARGV[1] {
          if (/^P:/) name = substr($0, 3)
          if (/^V:/ && name == "openssl") version = substr($0, 3)
          next
        }
        $0 == version { found = 1 }
        END { exit !(version != "" && found) }
      ' - /home/user/evidence/openssl-version.txt
    hints:
      - The inventory you just saved has a line for `openssl`; patch checks compare that version with the vendor advisory.
      - "`grep '^openssl-[0-9]'` finds the package itself, not `openssl-doc` or `libssl`. Or ask apk: `apk list -I openssl`."
      - grep '^openssl-[0-9]' ~/evidence/packages.txt | sed 's/^openssl-//' > FILE
    answer: grep '^openssl-[0-9]' ~/evidence/packages.txt | sed 's/^openssl-//' > ~/evidence/openssl-version.txt
---
CM-8 needs an inventory of what runs on each system, and SI-2 needs to show that it is patched.

Export this server's installed packages with versions, then pull out the OpenSSL version that a
vulnerability advisory asks about.

<!-- answer -->
```sh
apk info -v > ~/evidence/packages.txt
grep '^openssl-[0-9]' ~/evidence/packages.txt | sed 's/^openssl-//' > ~/evidence/openssl-version.txt
```
