// Boot the selected Linux image with its own persistent practice disk.
import {
  checkSupport, clearMovedDataDisk, createKernel, dataDiskInfo, fenceDataDisk,
  opfsAvailable, resetDataDisk, type DataDiskBackend, type KernelHandle,
} from "unkernel/web";
import alpineDisk from "../disk.json";
import debianDisk from "../debian-disk.json";
import { ALPINE_SINGLE_CHUNK_BYTES, type Distro } from "./distros.ts";
import { LEARNER } from "./target.ts";
import type { MigrationUpdate } from "./disk-migration.worker.ts";

export type BootStatus = (msg: string) => void;
export type BootedMachine = { vm: KernelHandle; seeded: boolean };
type ChooseMigration = (savedBytes: number) => Promise<"migrate" | "fresh">;

const asset = (name: string) => new URL(`${import.meta.env.BASE_URL}${name}`, location.href).href;

// Alpine keeps its original version so returning learners reopen their existing disk.
export const ALPINE_DISK_VERSION = alpineDisk.sha256.slice(0, 12);
const images = {
  alpine: { template: "data.kwsparse.gz", version: ALPINE_DISK_VERSION },
  debian: { template: "debian-data.kwsparse.gz", version: `debian-${debianDisk.sha256.slice(0, 12)}` },
} satisfies Record<Distro, { template: string; version: string }>;

const backendKey = (version: string) => `learn-linux.disk-backend.${version}`;
type DiskPlan = { backend: DataDiskBackend; clearLegacy?: boolean };
let machine: { vm: KernelHandle; disk: DiskPlan; version: string } | undefined;

async function migrate(status: BootStatus, version: string) {
  const worker = new Worker(new URL("./disk-migration.worker.ts", import.meta.url), { type: "module" });
  try {
    await new Promise<void>((resolve, reject) => {
      worker.onmessage = ({ data }: MessageEvent<MigrationUpdate>) => {
        switch (data.type) {
          case "progress":
            status(`Copying your practice disk to OPFS… ${Math.floor(100 * data.done / (data.total || 1))}%`);
            break;
          case "complete": resolve(); break;
          case "error": reject(new Error(`Could not migrate the practice disk: ${data.message}`)); break;
        }
      };
      worker.onerror = (event) => reject(new Error(event.message || "The disk migration worker stopped."));
      worker.onmessageerror = () => reject(new Error("The disk migration worker could not report its result."));
      worker.postMessage(version);
    });
  } finally {
    worker.terminate();
  }
}

async function selectBackend(status: BootStatus, choose: ChooseMigration, version: string): Promise<DiskPlan> {
  const diskOptions = { version };
  const old = await dataDiskInfo(diskOptions);
  const lastBackend = localStorage.getItem(backendKey(version));
  if (!await opfsAvailable()) {
    // A machine created directly in OPFS has no IndexedDB migration marker.
    if (old.fenced || lastBackend === "opfs" || lastBackend === "resetting-opfs") {
      throw new Error("Your practice disk is in OPFS. Allow this site to use browser file storage and try again.");
    }
    return { backend: "idb" };
  }
  const opfs = await dataDiskInfo({ ...diskOptions, backend: "opfs" });
  if (opfs.inUse) throw new Error("Close the other tab using this practice disk and try again.");

  if (lastBackend === "opfs" && !opfs.complete) {
    throw new Error("Your saved OPFS practice disk could not be read. Reload to try opening it again.");
  }

  if (old.fenced) {
    // A crash between fencing the source and committing the OPFS header leaves the only
    // usable blocks in IndexedDB. Never seed over that destination or clear that source.
    const verified = opfs.complete && opfs.origin === "migrated" &&
      (old.uid ? opfs.uid === old.uid : old.fencedFor === "migrated");
    if (old.blocks && old.fencedFor !== "fresh" && !verified) {
      throw new Error("The OPFS copy of your disk could not be verified. Your remaining IndexedDB blocks have been kept.");
    }
    return { backend: "opfs", clearLegacy: !!old.blocks };
  }
  if (!old.exists || (!old.complete && old.blocks === 0)) return { backend: "opfs" };
  if (!old.complete || old.size === undefined) {
    throw new Error("The saved IndexedDB disk has an unrecognized format. Your files have been kept.");
  }
  if (opfs.complete) {
    throw new Error("This browser has independent practice disks in OPFS and IndexedDB. Both have been kept. Contact the club for help choosing a disk.");
  }
  if (await choose(old.bytes ?? 0) === "fresh") {
    status("Restoring the practice disk…");
    if (!await fenceDataDisk(diskOptions)) throw new Error("The saved disk changed. Reload and try again.");
  } else {
    status("Copying your practice disk to OPFS…");
    await migrate(status, version); // The SDK fences the source only after copying all blocks.
  }
  return { backend: "opfs", clearLegacy: true };
}

async function startMachine(status: BootStatus, choose: ChooseMigration, distro: Distro): Promise<BootedMachine> {
  const image = images[distro];
  const version = image.version;
  status("Loading the practice disk…");
  const response = await fetch(asset(image.template));
  if (!response.ok) throw new Error(`Could not load the practice disk (HTTP ${response.status}).`);
  const template = new Uint8Array(await response.arrayBuffer());
  const disk = await selectBackend(status, choose, version);
  status("Starting Linux…");
  // Pages serves these plain EROFS images as application/gzip to preserve byte ranges.
  // Fetch Alpine in one chunk so follow-up range requests cannot fail with EIO when GitHub Pages
  // edge nodes serve 1-second-drifted ETags for the same file (pithings/unkernel#239).
  const distroUrl = asset(`${distro}.erofs.gz`);
  const distroSource = distro === "alpine"
    ? { kind: "http" as const, url: distroUrl, readOnly: true, chunkSize: ALPINE_SINGLE_CHUNK_BYTES, prefetch: false as const }
    : distroUrl;
  const vm = await createKernel({
    worker: true,
    distro: distroSource,
    disks: [{ kind: "data", template, version, backend: disk.backend }],
  });
  try {
    // The SDK may attach a temporary in-memory disk if it cannot open persistent storage.
    const data = vm.disks.find((d) => d.index === 0 && d.kind === "data");
    if (!data?.persistent) {
      const cause = data?.notice?.split("; this tab's /data")[0];
      const action = /QuotaExceeded|no space/i.test(cause ?? "")
        ? " Free up browser storage or disk space and try again." : "";
      throw new Error(`Could not open the practice disk for saving. ${cause ?? ""}${action}`.trim());
    }
    // A running kernel can answer commands even if its distro image failed to mount.
    const release = await vm.exec("sh", ["-c", '. /etc/os-release && printf "%s" "$ID" && id -u "$1" >/dev/null', "sh", LEARNER], { user: "root" });
    if (release.exitCode !== 0 || release.stdout.trim() !== distro) {
      throw new Error(`The ${distro} practice image did not finish loading. Reload to try again.`);
    }
    await vm.exec("hostname", ["-F", "/etc/hostname"], { user: "root" }).catch(() => {});
    if (disk.backend === "opfs") localStorage.setItem(backendKey(version), "opfs");
    if (disk.clearLegacy) {
      status("Removing the old IndexedDB copy…");
      try {
        await clearMovedDataDisk({ version });
        disk.clearLegacy = false;
      } catch (error) {
        // The OPFS disk is already usable. The next boot resumes the batched deletion.
        console.warn("Could not finish removing the old practice disk.", error);
      }
    }
    machine = { vm, disk, version };
    return { vm, seeded: Boolean(data.seeded) };
  } catch (error) {
    await vm.stop();
    throw error;
  }
}

export async function bootMachine(status: BootStatus, choose: ChooseMigration, distro: Distro = "alpine"): Promise<BootedMachine> {
  status("Checking this browser…");
  const support = await checkSupport();
  if (!support.ok) {
    throw new Error(`This browser cannot run the practice machine: ${support.problems.join("; ")}. ` +
      "Use a current Chrome, Edge or Firefox, or Safari 27 or later.");
  }
  if (!navigator.locks) throw new Error("The practice disk needs browser locking. Open this page using HTTPS or localhost.");
  return new Promise((resolve, reject) => {
    void navigator.locks.request(`kwdisk:kwdata-${images[distro].version}`, { ifAvailable: true }, async (lock) => {
      if (!lock) throw new Error("Close the other Learn Linux tab using this practice disk and try again.");
      resolve(await startMachine(status, choose, distro));
      // Keep one writer through boot, guest writes, and any reset. Closing or reloading releases it.
      await new Promise<void>(() => {});
    }).catch(reject);
  });
}

/** Called after confirmation. Release the worker's disk handles before deleting its storage. */
export async function resetMachine() {
  if (!machine) throw new Error("The practice machine has not started.");
  const { vm, disk, version } = machine;
  if (disk.clearLegacy) await clearMovedDataDisk({ version });
  await vm.stop();
  if (disk.backend === "opfs") localStorage.setItem(backendKey(version), "resetting-opfs");
  await resetDataDisk({ version, backend: disk.backend });
}
