# Writing a drill

A drill is one Markdown file under `drills/<lesson>/`, named after its `id`: YAML frontmatter for the
steps, checks and hints, then the task text. The parser is `src/drills.ts`; a good
reference drill is `drills/permissions/pm-world-writable.md`.

## Skeleton

```markdown
---
id: pm-world-writable          # unique; prefix matches the lesson
type: task                     # task | recall
lesson: permissions            # evidence | accounts | permissions | ssh | logs | packages |
                               # integrity | tls | encryption | mounts | scheduling
controls: [AC-3, CM-6, CIS 3.3, CSF PR.AA-05]
level: beginner                # beginner | practitioner
target_seconds: 300            # the pass time (default 300)
check_timeout: 10              # seconds per check (default 10)
setup: |                       # builds the scenario, as root; must leave a clean, known state
  rm -rf /srv/payroll ...
cleanup: |                     # removes everything the drill and the learner created
  rm -rf /srv/payroll ...
steps:
  - text: Save the full path of every world-writable file under `/srv/payroll` to `~/evidence/world-writable.txt`
    check: |
      diff <(printf '%s\n' /srv/payroll/a.csv /srv/payroll/b.csv) <(sed '/^$/d' /home/user/evidence/world-writable.txt | sort -u)
    hints:
      - The idea, in one sentence, without commands.
      - Where to look (a man page or --help).
      - The command pattern with CAPS placeholders.
    answer: find /srv/payroll -type f -perm -0002 > ~/evidence/world-writable.txt
warnings:
  - check: test -f /srv/payroll/bank-details.csv
    text: A payroll file is missing. Fix permissions; never delete evidence or data.
---
What the learner reads: the control, the situation, the goal. Use `backticks` for names.

<!-- answer -->
The full solution, shown at the end of the drill (and as the answer to the last step).
```

## Who runs what

| Script | Runs as | Notes |
|---|---|---|
| `setup`, `cleanup`, every `check` and warning | root, bash `set -eo pipefail` | A check passes when every line exits 0. |
| The learner's terminal, and each `answer` in the validator | `user` (uid 1000, home `/home/user`), passwordless `sudo` | Answers that need root say `sudo`, exactly as the learner would type them. |

## Mapping controls

Map the evidence or change the learner actually produces. Use bare identifiers for NIST SP 800-53
(e.g. `AC-6`), `CIS 3.3` for a CIS Controls v8 safeguard, and `CSF PR.AA-05` for a NIST CSF 2.0
outcome. A world-writable payroll file connects file access permissions to both CIS 3.3 and CSF
PR.AA-05. A drill can cover part of a safeguard or outcome. Verify identifiers against the
[CIS v8 Navigator](https://www.cisecurity.org/controls/cis-controls-navigator/v8) and
[NIST CSF 2.0 Core](https://doi.org/10.6028/NIST.CSWP.29).

## Writing checks

- **Evidence steps** save output to `~/evidence/NAME` and compare it with a list the setup *knows*
  (`printf '%s\n' … | diff`), not with a fresh `find`: the next step usually changes what `find` would print,
  and a step must keep passing after the next one is done.
- **Normalise** what the learner saved: `sed '/^$/d' FILE | sort -u` ignores blank lines, order and duplicates.
- **Fix steps** check the system itself (`stat -c %a`, `sshd -T`, `findmnt`, `id -nG`).
- **Warnings** catch the common destructive mistake (deleting instead of fixing, removing the wrong user).
  Write the condition that should hold; a failing warning shows its text.
- **No `| grep -q` in checks.** `grep -q` exits at its first match; the command still writing into the pipe
  gets SIGPIPE, and `pipefail` fails the check (or, after `!`, passes it) depending on timing. Use a
  here-string: `grep -qx 'permitrootlogin no' <<<"$(sshd -T)"`.
- **Use full paths** in checks (`/home/user/evidence/...`): checks run as root, whose `~` is `/root`.
- **YAML:** a value containing `: ` or ` #` must be quoted or written as a block (`answer: |`).
- **Heredocs** in `setup`: indent the body and the terminator exactly like the other lines, so YAML strips
  them to column 0.
- **No network, no daemons.** The page has no internet, and processes do not survive a reload. Every tool
  must be in the baked disk (`scripts/bake-disk.ts`); a drill that needs a running service starts it in its checks.

## Testing a drill

`npm run validate [ID...]` boots the same Linux in Node and, for each drill: cleanup, setup, the checks must
**fail**, run the answer as `user` (step by step when every step has an `answer`), the checks must **pass**, no
warning may fire, cleanup.

1. `npm run validate my-drill-id` until it prints `✓`.
2. Run the drill once in the app (`npm run dev`) and make each common mistake, to see the warnings fire.

A new tool for drills means a new practice disk:

1. Add it to `PACKAGES` in `scripts/bake-disk.ts`, then `npm run bake` and `npm run validate`.
2. `npm run publish-disk` uploads the template as a GitHub Release named after its SHA-256 and rewrites `disk.json`.
3. Commit `disk.json`. CI fetches exactly that file, checks its hash, validates every drill on it and deploys.
   Members move onto the new disk on their next visit (files they made in the terminal are reset; progress stays).

## Content rules

Write drills from scratch. Do not copy text from paid courses, benchmarks or exam material without a
compatible license. Use documentation IP ranges (192.0.2.0/24, 198.51.100.0/24, 203.0.113.0/24) and
`example.org` names in scenarios.
