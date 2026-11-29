// Start the app: boot Linux in the tab, open the progress store, resume any durable tasks, draw the UI.
import "./style.css";
import { parseDrills } from "./drills.ts";
import { Engine } from "./engine.ts";
import { bootMachine, resetMachine } from "./machine.ts";
import { deleteStore, openStore } from "./store.ts";
import { Target } from "./target.ts";
import { LearnLinuxTasks, setDayMs, setTaskDeps } from "./tasks.ts";
import { UI } from "./ui.ts";

const sources = import.meta.glob("../drills/**/*.md", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const drills = parseDrills(Object.fromEntries(Object.entries(sources).map(([p, s]) => [p.replace("../drills/", ""), s])));

const boot = document.getElementById("boot")!;
const bootMsg = document.getElementById("boot-msg")!;
const params = new URLSearchParams(location.search);
if (params.has("dayMs")) setDayMs(Number(params.get("dayMs")));

document.getElementById("reset-machine")!.addEventListener("click", async () => {
  if (!confirmReset("Reset the Linux machine? Files you created there are deleted. Your drill progress stays.")) return;
  await resetMachine();
  location.reload();
});
document.getElementById("reset-progress")!.addEventListener("click", async () => {
  if (!confirmReset("Forget all drill progress and review dates in this browser?")) return;
  await deleteStore(store);
  location.reload();
});
function confirmReset(msg: string) {
  return window.confirm(msg);
}

let store: Awaited<ReturnType<typeof openStore>> | undefined;
try {
  const t0 = performance.now();
  const vm = await bootMachine((m) => (bootMsg.textContent = m));
  store = await openStore([LearnLinuxTasks]);
  const engine = new Engine(store, drills, (m) => ui.say(m));
  // Durable tasks (an attempt left open, review timers) pick up where they left off once deps are set.
  setTaskDeps({ target: new Target(vm), drills });
  store.resume();
  await engine.resumeAfterRestart();
  const ui = new UI(engine, vm);
  await ui.run();
  boot.hidden = true;
  console.log(`[learn-linux] ready in ${Math.round(performance.now() - t0)} ms, ${drills.length} drills`);
  (window as any).__ready = true;
} catch (e) {
  bootMsg.textContent = (e as Error).message;
  boot.classList.add("failed");
  console.error(e);
}
