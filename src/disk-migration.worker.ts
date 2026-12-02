// OPFS writes require synchronous file handles, which browsers expose in dedicated workers.
import { migrateDataDisk } from "unkernel/web";

export type MigrationUpdate =
  | { type: "progress"; done: number; total: number }
  | { type: "complete" }
  | { type: "error"; message: string };

self.onmessage = async ({ data: version }: MessageEvent<string>) => {
  const send = (update: MigrationUpdate) => self.postMessage(update);
  try {
    await migrateDataDisk({
      version,
      onProgress: ({ done, total }) => send({ type: "progress", done, total }),
    });
    send({ type: "complete" });
  } catch (error) {
    send({ type: "error", message: error instanceof Error ? error.message : String(error) });
  }
};
