// Boot the practice machine in the page: unkernel's Alpine, plus a persistent data disk (IndexedDB)
// seeded on first use from public/data.kwsparse.gz, which has the drill tools baked in.
import {
  checkSupport, createKernel, openDataDisk, resetDataDisk, type KernelHandle,
} from "unkernel/web";
import disk from "../disk.json";

export type BootStatus = (msg: string) => void;

const asset = (name: string) => new URL(`${import.meta.env.BASE_URL}${name}`, location.href).href;

/** Named after the pinned template's hash (disk.json): publishing a new disk moves members onto it. */
export const DISK_VERSION = disk.sha256.slice(0, 12);

export async function bootMachine(status: BootStatus): Promise<KernelHandle> {
  status("Checking this browser…");
  const support = await checkSupport();
  if (!support.ok) {
    throw new Error(`This browser cannot run the practice machine: ${support.problems.join("; ")}. ` +
      "Use a current Chrome, Edge or Firefox, or Safari 27 or later.");
  }
  status("Loading the practice disk…");
  // The template is only read on first use; afterwards the disk comes from IndexedDB.
  // GitHub Pages serves it with an ETag, so a repeat visit revalidates instead of downloading again.
  const template = new Uint8Array(await (await fetch(asset("data.kwsparse.gz"))).arrayBuffer());
  const data = await openDataDisk({ template, version: DISK_VERSION });
  status("Starting Linux…");
  // The image is read lazily with Range requests. GitHub Pages gzips application/octet-stream on the fly
  // and then applies the range to the gzipped bytes, which breaks every read. A .gz name makes it serve
  // application/gzip, which it leaves alone. The file is the plain erofs image; it is not gzipped.
  const vm = await createKernel({ distro: asset("alpine.erofs.gz"), disks: [data] });
  await vm.exec("true", []); // the guest is ready once a program runs
  // The kernel boots as "unkernel"; give it the server's own name from the disk (app-prod-01).
  await vm.exec("hostname", ["-F", "/etc/hostname"], { user: "root" }).catch(() => {});
  return vm;
}

/** Throw away every change to the practice machine; the next boot starts from the template again. */
export async function resetMachine() {
  await resetDataDisk({ version: DISK_VERSION });
}
