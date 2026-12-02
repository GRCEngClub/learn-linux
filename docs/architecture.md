# Architecture

A static site. Everything runs in the member's tab: the Linux machine, the drill engine and the progress
store. There is no server beyond static hosting (GitHub Pages).

## Modules

| File | Job |
|---|---|
| `src/main.ts` | Boots the machine, opens the store, sets task deps, `resume()`s durable tasks, starts the UI |
| `src/machine.ts` | Boots the selected Debian or Alpine image and its persistent practice disk in a dedicated worker |
| `src/target.ts` | Runs a script or a set of checks on the machine with `vm.exec` (one machine, no remote targets) |
| `src/drills.ts` | Parses drill Markdown; shared by the Vite build and the Node validator |
| `src/store.ts` | Pi Durable Harness on `IndexedDbStorage`; the `Progress` document |
| `src/tasks.ts` | Durable tasks `DrillAttempt` and `Review`, and the `Action` signal |
| `src/engine.ts` | What the learner does: start, check, hint, give up, pause, suspend and resume |
| `src/ui.ts` | The page: lessons, the drill panel, and an xterm.js terminal on `vm.spawn("bash")` as `user` |
| `scripts/bake-disk.ts` | Builds the data disk with the drill tools installed (the page has no network) |
| `scripts/publish-disk.ts` | Publishes the selected distro’s baked disk and pins its manifest |
| `scripts/fetch-disk.ts` | Prepares both system images and verifies both practice templates for CI or a fresh clone |
| `scripts/validate.ts` | Boots each distro in Node and tests the drills on its own practice disk |

```
clicks ──▶ UI ──▶ Engine ──▶ store.commit / store.signal ──▶ Pi Durable (IndexedDB "learn-linux.progress")
           ▲                                   │
           │                                   ▼
           └── watchDoc(Progress) ◀── DrillAttempt ──▶ Target ──▶ vm.exec (unkernel, practice disk)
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

- **Progress** lives in `learn-linux.progress` for Alpine and `learn-linux.progress.debian` for Debian. Forgetting progress affects the selected distro.
- **The Linux disk** uses OPFS at `kwdisk/kwdata-<DISK_VERSION>` where available. A Web Lock
  gives one tab at a time write access. Browsers without OPFS can still use an IndexedDB disk. Settings → "Reset the Linux machine" stops the worker
  and removes the active disk so the next boot can seed it from the template.
- **Migration** looks for the current template’s IndexedDB disk, `kwdisk:kwdata-<DISK_VERSION>`.
  Migrate copies it in a dedicated worker. Start fresh restores the baked template. The SDK marks
  the old disk as moved before removing its blocks, so an older client cannot reopen it.

## Practice images

The pinned unkernel SDK verifies each base image. The browser fetches the selected EROFS image
using byte ranges and seeds a writable disk from the matching template. Alpine keeps its original
template file (`data.kwsparse.gz`), disk version and progress store so existing learners can resume.

`disk.json` pins the Alpine template. `debian-disk.json` pins the Debian template
(`debian-data.kwsparse.gz`). Debian disk versions include a `debian-` prefix. CI verifies the
template digests and runs the drill catalog on both machines before deployment.

## Sizes (first visit)

The compressed practice templates are 19.6 MB for Alpine and 13.7 MB for Debian. The kernel is
13.5 MB before HTTP compression.
Alpine’s 4 MB and Debian’s 78 MB system images support range reads. Vite parses drill YAML at
build time. The main JavaScript entry is about 1.0 MB minified; xterm and the fit
addon load on the first drill or when resuming a drill.
