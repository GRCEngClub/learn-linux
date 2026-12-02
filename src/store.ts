// Durable state: one Pi Durable Harness over IndexedDB in the member's browser.
// The learner's progress is a Session document; drill attempts and reviews are tasks (tasks.ts).
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { createRegistry, defineDoc, Harness, type Extension } from "@earendil-works/pi-durable";
import { IndexedDbStorage } from "@earendil-works/pi-durable/storage/indexeddb";
import { createModels } from "@earendil-works/pi-ai/models";
import type { Distro } from "./distros.ts";

export const ctx = BACKGROUND_CONTEXT;
/** IndexedDB database holding progress. The Linux disk is managed separately by unkernel. */
export function progressDbName(distro: Distro) {
  return distro === "alpine" ? "learn-linux.progress" : "learn-linux.progress.debian";
}

export type Hint = { step: number; level: number; text: string; at: number };
export type CheckResult = { step: number; pass: boolean; output: string };
export type DrillResult = {
  drillId: string;
  at: number;
  seconds: number;
  pass: boolean;
  stepsPassed: number;
  steps: number;
  maxHint: number;
  answerShown: boolean;
};
/** Pi Durable ids are numbers. Keep them as numbers: IndexedDB keys are typed, so "1" does not find 1. */
export type DurableId = number;
export type ReviewEntry = { interval: number; dueAt: number; taskId: DurableId; due: boolean };

export type Progress = {
  drillId: string | null;
  phase: "idle" | "setting-up" | "running" | "done";
  startedAt: number | null;
  pausedAt: number | null;
  pausedMs: number;
  passed: boolean[];
  checking: boolean;
  lastCheck: { at: number; results: CheckResult[]; warnings: string[] } | null;
  hints: Hint[];
  answerShown: boolean;
  results: DrillResult[];
  /** The running DrillAttempt task and the signal key it is sleeping on. */
  drillTaskId: DurableId | null;
  actionKey: string | null;
  /** Spaced review schedule per drill. */
  reviews: Record<string, ReviewEntry>;
  /** True when the tab was closed mid-drill; the clock paused then and restarts when the page opens. */
  suspended: boolean;
  /** The last setup error, shown on the drill screen. */
  error: string | null;
};

export const ProgressDoc = defineDoc<Progress>({
  kind: "learn-linux.progress",
  version: 1,
  scope: "session",
  initial: () => ({
    drillId: null,
    phase: "idle",
    startedAt: null,
    pausedAt: null,
    pausedMs: 0,
    passed: [],
    checking: false,
    lastCheck: null,
    hints: [],
    answerShown: false,
    results: [],
    drillTaskId: null,
    actionKey: null,
    reviews: {},
    suspended: false,
    error: null,
  }),
  // Small document: store a full base every 50 changes so replay stays short.
  checkpointWhen: (_v, _ops, info) => info.deltasSinceBase >= 50,
});

/**
 * Open the Harness with the task extension installed. Tasks only resume once the caller calls
 * `harness.resume()`, after it has given them what they need (see `setTaskDeps`).
 * No model: hints are the drill author's text, so `models` is empty.
 */
export async function openStore(extensions: Extension[] = [], distro: Distro = "alpine") {
  const storage = await IndexedDbStorage.open(progressDbName(distro));
  const registry = createRegistry();
  for (const e of extensions) registry.install(e);
  return Harness.open(storage, { models: createModels(), registry }, ctx);
}

export type Store = Awaited<ReturnType<typeof openStore>>;

/** The conversation that owns the background tasks. It never talks to a model. */
export async function rootConversationId(h: Store) {
  return (await h.root(ctx)).id as unknown as DurableId;
}

export async function update(h: Store, fn: (p: Progress) => void) {
  await h.commit(async (tx) => fn((await tx.doc(ProgressDoc)) as unknown as Progress), ctx);
}

export async function read(h: Store): Promise<Progress> {
  const v = await h.snapshot(ProgressDoc, ctx);
  if (v) return v as unknown as Progress;
  await update(h, () => {}); // materialise the initial document
  return (await h.snapshot(ProgressDoc, ctx)) as unknown as Progress;
}

/** Forget all progress (the Linux disk is reset separately). */
export async function deleteStore(h?: Store, distro: Distro = "alpine") {
  await h?.close(ctx);
  await IndexedDbStorage.delete(progressDbName(distro));
}
