# Learn Linux

Learn Linux by collecting audit evidence: short, hands-on drills on a real Linux machine that runs in your
browser tab. Built for the GRC Engineering Club.

> **Status: experimental.** 11 drills, one per lesson, each validated with its own answer. Expect things to change; open work is in [GitHub issues](https://github.com/GRCEngClub/learn-linux/issues).

## Who it is for

GRC people who want to read and verify a server themselves, and engineers who want the controls view.
Each drill is a small task framed by a NIST SP 800-53 control: find the evidence, save it to
`~/evidence/`, and fix what you find. You type every command; **Check** tells you which steps are done.

Nothing to install: the machine is [unkernel](https://unkernel.dev), a Linux kernel compiled to
WebAssembly, running Alpine Linux. Tested in Chrome; other browsers may work but are not tested yet
([#4](https://github.com/GRCEngClub/learn-linux/issues/4)). Your files and progress stay in your browser
(IndexedDB). The first visit downloads about 33 MB; later visits load from the browser cache.

## Principles

1. **Hands on the keyboard.** The learner types every command. The answer shows only when asked, and that counts as a miss.
2. **Code decides.** Steps, checks, timing and hint levels are code. Hints are the drill author's text for now (no model in the browser yet).
3. **Content is data.** Drills are Markdown files anyone can review (`docs/writing-drills.md`).
4. **Durable.** Drill attempts and review schedules are Pi Durable tasks stored in IndexedDB: close the tab mid-drill and it picks up where you left off.

## Run it

You need Node 24+.

```sh
npm install
npm run fetch-disk  # once: downloads the published practice disk pinned in disk.json
npm run dev         # the app at http://localhost:5173
npm run validate    # test every drill with its own answer
npm run check       # type-check
npm run build       # static site in dist/, ready for GitHub Pages
```

Pushing to `main` deploys to https://grcengclub.github.io/learn-linux/. To change the tools on the machine,
see "A new tool for drills" in `docs/writing-drills.md` (bake, publish, commit `disk.json`).

## Lessons

| Lesson | Controls |
|---|---|
| Finding evidence (find, grep, pipes) | AU-6, AC-2 |
| Accounts and sudo | AC-2, AC-6 |
| File permissions | AC-3, CM-6 |
| SSH hardening | AC-17, IA-2 |
| Logs | AU-2, AU-3, AU-6 |
| Package inventory | CM-8, SI-2 |
| File integrity (sha256sum) | SI-7 |
| TLS certificates | SC-8, SC-13, SC-17 |
| Encryption | SC-28 |
| Mount options | CM-6, CM-7 |
| Scheduled jobs (cron) | CM-7, SI-4 |

Not possible on this kernel: firewall rules (no netfilter), auditd, SELinux/AppArmor and LUKS. See
`spikes/RESULTS.md`.

## Documentation

- [docs/writing-drills.md](docs/writing-drills.md): the drill format, checks, hints, and testing a drill.
- [docs/architecture.md](docs/architecture.md): how the page, the Linux machine and Pi Durable fit together.

## License

Code: MIT. The practice machine is unkernel (SDK MIT; kernel GPL-2.0) running Alpine Linux packages under their own licenses.
