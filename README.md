# Learn Linux

Learn Linux by collecting audit evidence: short, hands-on drills on a real Linux machine that runs in your
browser tab. Built for the GRC Engineering Club.

> **Status: experimental.** 20 drills across 12 lessons, each validated with its own answer. Expect things to change; open work is in [GitHub issues](https://github.com/GRCEngClub/learn-linux/issues).

## Who it is for

GRC people who want to read and verify a server themselves, and engineers who want the controls view.
Each drill is a small task framed by a NIST SP 800-53 control, with related CIS Controls v8 safeguards and NIST CSF 2.0 outcomes: find the evidence, save it to
`~/evidence/`, and fix what you find. You type every command; **Check** tells you which steps are done.

Nothing to install: the machine is [unkernel](https://unkernel.dev), a Linux kernel compiled to
WebAssembly. Choose Debian 13 or Alpine Linux when you first open the app, or switch distributions
in Settings. Each machine keeps its own files, drill attempts and review dates. The package
inventory drill uses `dpkg-query` on Debian and `apk` on Alpine. The terminal and drill checks have been exercised in Chromium,
Firefox and WebKit. Safari requires version 27 or later for WebAssembly JavaScript Promise Integration.
See [WebKit’s release notes](https://webkit.org/blog/18325/webkit-features-for-safari-27-0/) and
[browser test results](https://github.com/GRCEngClub/learn-linux/issues/4).
Your files and progress stay in your browser. The practice machine saves files in the origin private
file system (OPFS) on supported browsers. If your current practice disk is in IndexedDB, choose **Migrate**
to keep your files or **Start fresh** to restore the practice machine from its template. Your drill
history and review dates stay in IndexedDB with either choice. The app loads only the selected distribution’s disk and system image.
The terminal JavaScript loads when you start or resume a drill.

## Principles

1. **Hands on the keyboard.** The learner types every command. The answer shows only when asked, and that counts as a miss.
2. **Code decides.** Steps, checks, timing and hint levels are code. Hints are the drill author's text for now (no model in the browser yet).
3. **Content is data.** Drills are Markdown files anyone can review (`docs/writing-drills.md`).
4. **Durable.** Drill attempts and review schedules are Pi Durable tasks stored in IndexedDB: close the tab mid-drill and it picks up where you left off.

## Run it

You need Node 24+.

```sh
npm install
npm run fetch-disk  # once: prepares both pinned practice disks and system images
npm run dev         # the app at http://localhost:5173
npm run validate    # test every drill on both distributions
npm run check       # type-check and test lesson guidance
npm run build       # static site in dist/, ready for GitHub Pages
```

Pushing to `main` deploys to https://grcengclub.github.io/learn-linux/. To change the tools on the machine,
see "A new tool for drills" in `docs/writing-drills.md` for the baking and publication commands.

## Lessons

| Lesson | NIST SP 800-53 controls |
|---|---|
| Finding evidence and reconciling change approvals | AU-6, AC-2, CM-3 |
| Accounts and sudo | AC-2, AC-6 |
| File permissions and private evidence extracts | AC-3, CM-6, SI-12(1) |
| SSH hardening | AC-17, IA-2, SC-13, SC-8 |
| Logs | AU-2, AU-3, AU-6 |
| Package inventory | CM-8, SI-2 |
| File integrity and backup restore testing | SI-7, CP-9(1) |
| TLS certificates | SC-8, SC-13, SC-17 |
| Encryption | SC-28, SC-13 |
| Post-quantum cryptography (PQC) | CM-8, SC-8, SC-13, SI-7(15), RA-7 |
| Mount options | CM-6, CM-7 |
| Scheduled jobs (cron) | CM-7, SI-4 |

The [PQC lesson](drills/pqc/) follows the NSA advisory [Immediate Actions to Push Toward Post-Quantum](https://www.nsa.gov/Press-Room/Press-Releases-Statements/Press-Release-View/Article/4662430/NSA-advises-immediate-transition-to-post-quantum-cryptography-to-protect-nation/).
Probe live `nginx` TLS 1.3 services to prioritize migrations, enable and prove a [hybrid TLS 1.3 key exchange](https://www.rfc-editor.org/rfc/rfc10024.html)
with classical fallback, and verify a signed update with [ML-DSA](https://csrc.nist.gov/pubs/fips/204/final) while auditing PEM keys on disk.
Each PQC drill also includes an **On the job: prompting & verifying an AI agent** section (see [docs/pqc-with-agents.md](docs/pqc-with-agents.md)) showing how to direct an AI agent on real servers and verify its receipts.
All three drills run offline. Their migration priorities are lab policy. A passing result makes no
claim of CNSA 2.0 compliance.

Not possible on this kernel: firewall rules (no netfilter), auditd, SELinux/AppArmor and LUKS. See
`spikes/RESULTS.md`.

## Documentation

- [docs/pqc-with-agents.md](docs/pqc-with-agents.md): prompting and verifying AI agents during a PQC migration.
- [docs/writing-drills.md](docs/writing-drills.md): the drill format, checks, hints, and testing a drill.
- [docs/architecture.md](docs/architecture.md): how the page, the Linux machine and Pi Durable fit together.

## License

Code: MIT. The practice machine is unkernel (SDK MIT; kernel GPL-2.0) running Debian and Alpine Linux packages under their respective licenses.
