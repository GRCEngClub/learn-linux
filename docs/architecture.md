# Architecture

A static site. Everything runs in the member's tab: the Linux machine, the drill engine and the progress
store. There is no server beyond static hosting (GitHub Pages).

## Modules

| File | Job |
|---|---|
| `src/main.ts` | Boots the machine, opens the store, sets task deps, `resume()`s durable tasks, starts the UI |
| `src/machine.ts` | unkernel in the page: the Alpine image plus a persistent data disk (IndexedDB) seeded from `public/data.kwsparse.gz` |
| `src/target.ts` | Runs a script or a set of checks on the machine with `vm.exec` (one machine, no remote targets) |
| `src/drills.ts` | Parses drill Markdown; shared by the Vite build and the Node validator |
| `src/store.ts` | Pi Durable Harness on `IndexedDbStorage`; the `Progress` document |
| `src/tasks.ts` | Durable tasks `DrillAttempt` and `Review`, and the `Action` signal |
| `src/engine.ts` | What the learner does: start, check, hint, give up, pause, suspend and resume |
| `src/ui.ts` | The page: lessons, the drill panel, and an xterm.js terminal on `vm.spawn("bash")` as `user` |
| `scripts/bake-disk.ts` | Builds the data disk with the drill tools installed (the page has no network) |
| `scripts/publish-disk.ts` | Uploads the baked disk as a GitHub Release and pins it in `disk.json` |
| `scripts/fetch-disk.ts` | Downloads the pinned disk and checks its SHA-256 (CI, or a fresh clone) |
| `scripts/validate.ts` | Boots the same Linux in Node and runs each drill with its own answer as the test |

```
clicks ──▶ UI ──▶ Engine ──▶ store.commit / store.signal ──▶ Pi Durable (IndexedDB "learn-linux.progress")
           ▲                                   │
           │                                   ▼
           └── watchDoc(Progress) ◀── DrillAttempt ──▶ Target ──▶ vm.exec (unkernel, disk "kwdisk:kwdata-…")
keys ──▶ xterm.js ──▶ vm.spawn("bash -l") as user
```

## Design notes

- **One target, no guard.** The VM is already a sandbox in the tab, so checks need no safety check
  against touching a real machine.
- **No batching of checks.** `vm.exec` costs about 1 ms; checks run one after another.
- **No tutor model** (and so no `HintPrefetch`), **no mock exam**.
- **Ids stay numbers.** Pi Durable ids are numbers, and IndexedDB keys are typed: stored as `String()`,
  `"1"` does not find conversation `1`.
- **The clock pauses when the tab is hidden** (`visibilitychange`) instead of on quit.
- **Reviews** wake only while a tab is open; an overdue `Review` fires when the page next opens.

## State

- **Progress:** IndexedDB `learn-linux.progress` (Pi Durable). Settings → "Forget my progress" deletes it.
- **The Linux disk:** IndexedDB `kwdisk:kwdata-<DISK_VERSION>`. Settings → "Reset the Linux machine" deletes
  it; the next boot reseeds from the template.

## The same machine for everyone

- **Kernel:** `unkernel` is pinned exactly in `package-lock.json`, and its Alpine image is hash-checked by `fetchDistro`.
- **Data disk:** baked once (`apk add` reaches live mirrors, so two bakes differ), published as a GitHub Release
  named `disk-<first 12 of SHA-256>`, and pinned in `disk.json`. CI never bakes: it downloads that file, checks
  the hash, and validates the drills on it before deploying, so what was tested is what members get.
- **Members' copies:** `DISK_VERSION` is the pinned hash, so a new disk replaces every member's saved disk once.

## Sizes (first visit)

The current practice disk template is 19.6 MB compressed (previously 27.4 MB). The kernel is 11.3 MB
before HTTP compression, and the 4 MB Alpine image supports range reads. Vite parses drill YAML at
build time. The main JavaScript entry is 909 kB minified (previously 1,305 kB); xterm and the fit
addon load on the first drill or when resuming a drill.
