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
                               # integrity | tls | encryption | pqc | mounts | scheduling
controls: [AC-3, CM-6, CIS 3.3, CSF PR.AA-05]
level: beginner                # beginner | practitioner
target_seconds: 300            # the pass time (default 300)
check_timeout: 10              # seconds per check (default 10)
setup: |                       # builds the scenario, as root; must leave a clean, known state
  rm -rf /srv/payroll ...
resume: |                      # optional: restarts background daemons (e.g. nginx) after a tab reload
  ...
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
agent:                         # optional: on-the-job AI agent prompt and verification checklist
  prompt: |
    Read-only audit prompt adaptable to production hosts...
  verify:
    - Concrete check to catch common agent mistakes.
---
What the learner reads: the control, the situation, the goal. Use `backticks` for names.

<!-- answer -->
The full solution, shown at the end of the drill (and as the answer to the last step).
```

## Walkthroughs and tooltips

Give a graded step an optional `walkthrough` when the learner needs to interpret several observations.
Each item appears in order under the active checkpoint. Use the same Markdown as the task, including
fenced command examples. Explain what to inspect, why it matters, what a successful result looks like
and where the evidence stops. Leave the full solution in `answer`.

```yaml
walkthrough:
  - Run `openssl version` to identify the build on this machine.
  - Run `openssl list -tls-groups -tls1_3` to see which groups it supports.
  - Compare the list with a client report to find out which group a connection actually used.
```

The first occurrence of a glossary term in the displayed instructions, hints or worked answer gets
a dotted underline. Hover, focus or tap it to read the definition. Escape dismisses it. Add aliases
and their shared explanation in `src/glossary.ts`. Keep commands and operators in `shell` so ordinary
prose like “find the file” stays plain. A definition should explain the term without revealing a
solution. Neither walkthroughs nor tooltips count as hints.

An optional `agent` block (`prompt` and `verify` list) adds an **On the job: prompting & verifying an
AI agent** panel with a copyable prompt and verification checklist. During an active drill it stays
collapsed so the learner works by hand first; after finishing the drill it opens alongside the worked
answer. Keep the prompt adaptable to real hosts (`<host>:443`, `<site>.conf`) rather than leaking the
drill’s exact solution.

## Who runs what

| Script | Runs as | Notes |
|---|---|---|
| `setup`, `resume`, `cleanup`, every `check` and warning | root, bash `set -eo pipefail` | A check passes when every line exits 0. |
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
- **No network; restart daemons on reload.** The page has no internet, and running processes do not survive
  a browser tab reload. Every tool must be in the baked disk (`scripts/bake-disk.ts`). If a drill runs a local
  daemon such as `nginx`, start it in `setup`, add a `resume` hook that restarts it without overwriting the
  learner’s edits, and stop it in `cleanup`.

## Alpine and Debian

Drills run on both distributions by default. Prefer common utilities such as `crontab -u root -l`
when the underlying system paths differ. Use `{{adminGroup}}` in a shared drill to name the
distribution's privileged group in its text, commands and checks. The build substitutes `wheel` for
Alpine and `sudo` for Debian.

For a task that teaches different tools on each distribution, give both versions the same drill ID
and lesson, and set `distro: alpine` or `distro: debian` in each file. See the two
`pk-package-inventory` files for the apk and dpkg-query versions. Each learner sees the version
for their selected machine.

## Testing a drill

Run `npm run fetch-disk` to prepare both pinned machines. Run `npm run validate -- my-drill-id` to
test the scenario on both distributions, or `npm run validate -- --distro debian my-drill-id` to
test a single machine. The validator starts from a clean scenario, runs the answer step by step as
the learner, checks the result and warnings, then repeats the drill. Exercise the drill's common
mistakes in the app too.

When a drill needs another tool, update the appropriate package list in `scripts/bake-disk.ts`.
For Debian, run `npm run bake -- debian` followed by `npm run validate -- --distro debian`. To
publish that template, run `npm run publish-disk -- debian` and commit the updated `debian-disk.json`.
The equivalent Alpine commands use `alpine` and write `disk.json`. The fetch script downloads each
template from its pinned GitHub Release and checks its hash against the manifest. A new template gives members a
fresh practice disk on that distribution. Their drill history stays saved.

## Content rules

Write drills from scratch. Do not copy text from paid courses, benchmarks or exam material without a
compatible license. Use documentation IP ranges (192.0.2.0/24, 198.51.100.0/24, 203.0.113.0/24) and
`example.org` names in scenarios.
