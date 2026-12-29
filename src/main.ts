// Start the app: boot Linux in the tab, open the progress store, resume any durable tasks, draw the UI.
import "./style.css";
import { orderDrills, type Drill } from "./drills.ts";
import { Engine } from "./engine.ts";
import type { Distro } from "./distros.ts";
import { ALPINE_DISK_VERSION, bootMachine, resetMachine } from "./machine.ts";
import { deleteStore, openStore, progressDbName, read, update } from "./store.ts";
import { Target } from "./target.ts";
import { LearnLinuxTasks, setDayMs, setTaskDeps } from "./tasks.ts";
import { UI } from "./ui.ts";

const modules = import.meta.glob<Drill[]>("../drills/**/*.md", { query: "?drill", import: "default", eager: true });
const distroName = { alpine: "Alpine Linux", debian: "Debian 13" } as const;
const distroPreference = "learn-linux.distro";

const boot = document.getElementById("boot")!;
const bootMsg = document.getElementById("boot-msg")!;
const bootStatus = document.getElementById("boot-status")!;
const retry = document.getElementById("boot-retry")!;
const change = document.getElementById("boot-change")!;
const picker = document.querySelector<HTMLFormElement>("#distro-picker")!;
const switchButton = document.getElementById("switch-distro")!;
const workspace = document.querySelectorAll<HTMLElement>(".top, .drill-panels, .layout");
const migrationPaused = new Error("Disk migration paused. Your saved files are still in IndexedDB.");
const params = new URLSearchParams(location.search);
if (params.has("dayMs")) setDayMs(Number(params.get("dayMs")));

let distro: Distro;
let ui: UI;
let store: Awaited<ReturnType<typeof openStore>> | undefined;

function chooseDistro(): Promise<Distro> {
  retry.hidden = change.hidden = true;
  boot.classList.remove("failed");
  boot.classList.add("choosing");
  bootStatus.textContent = "setup";
  bootMsg.textContent = "Choose your Linux distribution";
  picker.hidden = false;
  picker.querySelector("button")!.focus();
  return new Promise(resolve => {
    picker.addEventListener("submit", (event) => {
      event.preventDefault();
      picker.hidden = true;
      boot.classList.remove("choosing");
      const choice = (event.submitter as HTMLButtonElement | null)?.value;
      resolve(choice === "debian" ? "debian" : "alpine");
    }, { once: true });
  });
}

async function initialDistro(): Promise<Distro> {
  // The tab URL pins its own machine across retries and reloads, even when a second tab switches.
  for (const value of [params.get("distro"), localStorage.getItem(distroPreference)]) {
    if (value === "alpine" || value === "debian") return value;
  }
  // Existing learners predate the preference. Open their original Alpine machine and migration flow.
  if (localStorage.getItem(`learn-linux.disk-backend.${ALPINE_DISK_VERSION}`)) return "alpine";
  const databases = await indexedDB.databases?.().catch(() => []) ?? [];
  if (databases.some(db => db.name === progressDbName("alpine") || db.name === `kwdisk:kwdata-${ALPINE_DISK_VERSION}`)) return "alpine";
  return chooseDistro();
}

function distroUrl(value: Distro) {
  const url = new URL(location.href);
  url.searchParams.set("distro", value);
  return url;
}

retry.addEventListener("click", () => location.reload());
change.addEventListener("click", async () => location.replace(distroUrl(await chooseDistro()).href));

switchButton.addEventListener("click", async () => {
  for (const section of workspace) section.inert = true;
  try {
    if (await ui.saveForSwitch()) {
      location.replace(distroUrl(distro === "alpine" ? "debian" : "alpine").href);
      return;
    }
  } catch (error) {
    ui.say(`Could not save your session. ${error instanceof Error ? error.message : String(error)}`);
  }
  for (const section of workspace) section.inert = false;
  switchButton.focus();
});

function showBootError(error: unknown) {
  const paused = error === migrationPaused;
  bootStatus.textContent = paused ? "paused" : "stopped";
  bootMsg.textContent = error instanceof Error ? error.message : String(error);
  boot.classList.add("failed");
  retry.hidden = change.hidden = false;
  retry.focus();
  if (!paused) console.error(error);
}

function chooseMigration(savedBytes: number): Promise<"fresh" | "migrate"> {
  const units = ["B", "KiB", "MiB", "GiB", "TiB"];
  let size = savedBytes;
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024;
    unit++;
  }
  document.getElementById("disk-size")!.textContent =
    `${size.toLocaleString(undefined, { maximumFractionDigits: 1 })} ${units[unit]}`;
  const dialog = document.querySelector<HTMLDialogElement>("#disk-migration")!;
  dialog.returnValue = "";
  return new Promise((resolve, reject) => {
    dialog.addEventListener("close", () => {
      if (dialog.returnValue === "migrate" || dialog.returnValue === "fresh") resolve(dialog.returnValue);
      else reject(migrationPaused);
    }, { once: true });
    dialog.showModal();
  });
}

document.getElementById("reset-machine")!.addEventListener("click", async () => {
  if (!confirmReset(`Reset the ${distroName[distro]} machine? Files you created there are deleted. Your drill progress stays.`)) return;
  for (const section of workspace) section.inert = true;
  bootStatus.textContent = "resetting";
  bootMsg.textContent = "Resetting the practice disk…";
  boot.hidden = false;
  try {
    await resetMachine();
    location.reload();
  } catch (error) {
    showBootError(error);
  }
});
document.getElementById("reset-progress")!.addEventListener("click", async () => {
  if (!confirmReset(`Forget all ${distroName[distro]} drill progress and review dates in this browser?`)) return;
  await deleteStore(store, distro);
  location.reload();
});
function confirmReset(msg: string) {
  return window.confirm(msg);
}

try {
  const t0 = performance.now();
  distro = await initialDistro();
  history.replaceState(history.state, "", distroUrl(distro));
  bootStatus.textContent = distroName[distro];
  document.getElementById("current-distro")!.textContent = distroName[distro];
  switchButton.textContent = `Switch to ${distroName[distro === "alpine" ? "debian" : "alpine"]}`;
  const drills = orderDrills(Object.values(modules).flat(), distro);
  const { vm, seeded } = await bootMachine((m) => (bootMsg.textContent = m), chooseMigration, distro);
  store = await openStore([LearnLinuxTasks], distro);
  const engine = new Engine(store, drills, (m) => ui.say(m));
  const target = new Target(vm);
  // Durable tasks (an attempt left open, review timers) pick up where they left off once deps are set.
  setTaskDeps({ target, drills });
  store.resume();
  await engine.resumeAfterRestart();
  // If the practice disk was just seeded (e.g. after "Reset the Linux machine", "Start fresh", or a
  // disk version bump), restore the active drill's scenario files in place without losing progress.
  const activeProgress = await read(store);
  const activeDrill = activeProgress.phase === "running" ? engine.drill(activeProgress.drillId) : undefined;
  if (seeded) {
    if (activeDrill?.setup) {
      bootMsg.textContent = "Setting up the machine…";
      const setup = await target.runScript(activeDrill.setup, 120);
      await vm.sync().catch(() => {});
      await update(store, (q) => {
        if (q.phase === "running" && q.drillId === activeDrill.id) {
          q.error = setup.ok ? null : `Setup failed: ${setup.output.split("\n").pop()}`;
        }
      });
    }
  } else if (activeDrill?.resume) {
    // Reopen any background services (such as nginx) after a tab reload without overwriting edits.
    bootMsg.textContent = "Restarting drill services…";
    await target.runScript(activeDrill.resume, 30);
  }
  ui = new UI(engine, vm);
  await ui.run();
  localStorage.setItem(distroPreference, distro);
  for (const section of workspace) section.inert = false;
  boot.hidden = true;
  console.log(`[learn-linux] ready in ${Math.round(performance.now() - t0)} ms, ${drills.length} drills`);
  (window as any).__ready = true;
} catch (e) {
  for (const section of workspace) section.inert = true;
  showBootError(e);
}
