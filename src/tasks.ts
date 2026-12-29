// Durable work, as Pi Durable tasks. Each phase ends with a commit
// that stores the next checkpoint, so closing the tab mid-drill resumes at the last one.
//
//   DrillAttempt  setup → act (sleeps until the learner acts: a signal) → finish
//   Review        sleeps until a drill is due again, then puts it in the review queue
//
// Not copied: HintPrefetch (no tutor model in the browser yet) and MockExam (not planned for the club).
import { defineExtension, defineSignal, defineTask } from "@earendil-works/pi-durable";
import { bool, obj, oneOf, opt } from "@earendil-works/pi-schema";
import type { Drill } from "./drills.ts";
import { ProgressDoc, type Progress } from "./store.ts";
import type { Target } from "./target.ts";

// ─── host dependencies (set once at startup, before tasks resume) ─────────

type Deps = { target: Target; drills: Drill[] };
let deps: Deps | undefined;
export function setTaskDeps(d: Deps) {
  deps = d;
}
const D = () => {
  if (!deps) throw new Error("learn-linux task dependencies are not set");
  return deps;
};
const drillById = (id: string) => D().drills.find((d) => d.id === id);

/** How long a review "day" is. Shrink it to test spaced review (`?dayMs=5000` on the page). */
export let DAY_MS = 86_400_000;
export function setDayMs(ms: number) {
  DAY_MS = ms;
}
/** Review intervals in days: a miss resets to the first, a pass moves one rung up. */
export const LADDER = [1, 3, 7, 21, 60];

/** What the learner did, delivered to the sleeping DrillAttempt. */
export const Action = defineSignal({
  name: "learn-linux.action",
  version: 1,
  schema: obj({ kind: oneOf(["check", "giveup", "grade"] as const), gotIt: opt(bool()) }),
});

const owned = (conversationId: unknown) => ({ ownership: { kind: "conversation" as const }, conversationId: conversationId as never, background: true });
const terminal = <R>(result: R) => ({ status: "terminal" as const, outcome: { status: "completed" as const, result } });
const aborted = () => ({ status: "terminal" as const, outcome: { status: "aborted" as const } });
export const firstOpen = (passed: boolean[]) => {
  const i = passed.findIndex((x) => !x);
  return i === -1 ? passed.length : i;
};
export const elapsedMs = (p: Pick<Progress, "startedAt" | "pausedAt" | "pausedMs">, now = Date.now()) =>
  p.startedAt ? Math.max(0, (p.pausedAt ?? now) - p.startedAt - p.pausedMs) : 0;
const lastLines = (s: string, n = 3) => s.split("\n").slice(-n).join("\n");

// ─── Review ────────────────────────────────────────────────────────────────

type ReviewIn = { drillId: string; dueAt: number };
export const Review = defineTask<ReviewIn, { phase: "sleep" } | { phase: "due" }, null>({
  name: "learn-linux.review",
  version: 1,
  initial: () => ({ phase: "sleep" }),
  phases: {
    // In a browser the sleep only ends while a tab is open; an overdue review wakes when the page opens.
    sleep: (task, runtime, context) => runtime.sleepUntil(task.input.dueAt, { phase: "due" }, context),
    due: async (task, runtime, context) => {
      await runtime.commit(async (tx) => {
        const q = (await tx.doc(ProgressDoc)) as unknown as Progress;
        const r = q.reviews[task.input.drillId];
        // A newer attempt replaced this schedule; only the current review task may mark the drill due.
        if (r && r.taskId === (runtime.taskId as unknown)) r.due = true;
        return terminal(null);
      }, context);
    },
  },
  abort: (_t, runtime, context) => runtime.commit(() => aborted(), context),
});

// ─── DrillAttempt ──────────────────────────────────────────────────────────

type AttemptIn = { drillId: string };
type AttemptState = { phase: "setup" } | { phase: "act"; n: number } | { phase: "finish"; verdict: "checks" | "giveup" | "got" | "missed" };

const sleepFor = (n: number) => ({
  status: "sleeping" as const,
  checkpoint: { phase: "act" as const, n },
  signals: [Action.key(`a${n}`)],
});

export const DrillAttempt = defineTask<AttemptIn, AttemptState, { pass: boolean }>({
  name: "learn-linux.drill-attempt",
  version: 1,
  initial: () => ({ phase: "setup" }),
  phases: {
    setup: async (task, runtime, context) => {
      const drill = drillById(task.input.drillId);
      if (!drill) return runtime.commit(() => terminal({ pass: false }), context);
      // Scripts are idempotent: closing the tab here simply runs them again.
      const t = D().target;
      if (drill.cleanup) await t.runScript(drill.cleanup, 60);
      const setup = drill.setup ? await t.runScript(drill.setup, 120) : { ok: true, output: "" };
      // Flush the Linux disk before moving past setup so a reload cannot resume in `act` without the scenario files.
      await t.vm.sync().catch(() => {});
      await runtime.commit(async (tx) => {
        const q = (await tx.doc(ProgressDoc)) as unknown as Progress;
        q.drillId = drill.id;
        q.drillTaskId = runtime.taskId as unknown as number;
        q.actionKey = "a0";
        q.phase = "running";
        q.startedAt = runtime.now();
        q.pausedAt = null;
        q.pausedMs = 0;
        q.passed = drill.steps.map(() => false);
        q.lastCheck = null;
        q.error = setup.ok ? null : `Setup failed: ${lastLines(setup.output, 1)}`;
        q.hints = [];
        q.answerShown = false;
        q.checking = false;
        return sleepFor(0);
      }, context);
    },
    act: async (task, runtime, context) => {
      const { n } = task.state.checkpoint;
      const drill = drillById(task.input.drillId)!;
      const sig = task.state.wake?.reason === "signal" ? await runtime.readSignal(Action, `a${n}`, context) : undefined;
      const action = sig?.kind === "value" ? sig.value : undefined;
      if (!action) return runtime.commit(() => sleepFor(n), context);
      if (action.kind === "giveup") return runtime.commit(() => ({ status: "running", checkpoint: { phase: "finish", verdict: "giveup" } }), context);
      if (action.kind === "grade") return runtime.commit(() => ({ status: "running", checkpoint: { phase: "finish", verdict: action.gotIt ? "got" : "missed" } }), context);

      // check: run every step check and every warning
      await runtime.commit(async (tx) => {
        const q = (await tx.doc(ProgressDoc)) as unknown as Progress;
        q.checking = true;
        return undefined;
      }, context);
      const all = await D().target.runChecks([...drill.steps.map((s) => s.check), ...drill.warnings.map((w) => w.check)], drill.checkTimeout);
      const results = all.slice(0, drill.steps.length);
      const warns = all.slice(drill.steps.length);
      await runtime.commit(async (tx) => {
        const q = (await tx.doc(ProgressDoc)) as unknown as Progress;
        const attempted = firstOpen(q.passed);
        q.passed = q.passed.map((was, i) => was || results[i].ok); // steps stay ticked
        q.lastCheck = {
          at: runtime.now(),
          // Grade every step, but don't greet a newly opened step with a failure.
          results: results.slice(0, attempted + 1).map((r, i) => ({ step: i, pass: r.ok, output: lastLines(r.output) })),
          warnings: drill.warnings.filter((_, i) => !warns[i].ok).map((w) => w.text),
        };
        q.checking = false;
        if (q.passed.every(Boolean)) return { status: "running", checkpoint: { phase: "finish", verdict: "checks" } };
        q.actionKey = `a${n + 1}`;
        return sleepFor(n + 1);
      }, context);
    },
    finish: async (task, runtime, context) => {
      const drill = drillById(task.input.drillId)!;
      if (drill.cleanup) {
        await D().target.runScript(drill.cleanup, 60);
        await D().target.vm.sync().catch(() => {});
      }
      const verdict = task.state.checkpoint.verdict;
      await runtime.commit(async (tx) => {
        const q = (await tx.doc(ProgressDoc)) as unknown as Progress;
        const now = runtime.now();
        const seconds = Math.round(elapsedMs(q, now) / 1000);
        const allPassed = q.passed.length > 0 && q.passed.every(Boolean);
        const pass = verdict === "got" ? true : verdict === "missed" || verdict === "giveup" ? false : allPassed && !q.answerShown && seconds <= drill.targetSeconds;
        q.results.push({
          drillId: drill.id,
          at: now,
          seconds,
          pass,
          stepsPassed: q.passed.filter(Boolean).length,
          steps: drill.steps.length,
          maxHint: Math.max(0, ...q.hints.map((h) => h.level)),
          answerShown: q.answerShown,
        });

        // Spaced review: a miss comes back tomorrow; a pass moves one rung up the ladder.
        const prev = q.reviews[drill.id];
        const rung = pass ? (prev ? Math.min(LADDER.length - 1, LADDER.indexOf(prev.interval) + 1) : 2) : 0;
        const interval = LADDER[Math.max(0, rung)];
        const dueAt = now + interval * DAY_MS;
        const reviewId = await tx.createTask(Review, { drillId: drill.id, dueAt }, owned(runtime.conversationId));
        q.reviews[drill.id] = { interval, dueAt, taskId: reviewId as unknown as number, due: false };

        q.phase = "done";
        q.drillTaskId = null;
        q.actionKey = null;
        q.pausedAt ??= now;
        return terminal({ pass });
      }, context);
    },
  },
  // Stopped (another drill started): clean the machine and go idle.
  abort: async (task, runtime, context) => {
    const drill = drillById(task.input.drillId);
    if (drill?.cleanup) {
      await D().target.runScript(drill.cleanup, 60);
      await D().target.vm.sync().catch(() => {});
    }
    await runtime.commit(async (tx) => {
      const q = (await tx.doc(ProgressDoc)) as unknown as Progress;
      if (q.drillTaskId === (runtime.taskId as unknown)) {
        q.drillTaskId = null;
        q.actionKey = null;
        q.phase = "idle";
        q.checking = false;
      }
      return aborted();
    }, context);
  },
});

export const LearnLinuxTasks = defineExtension({ name: "learn-linux", tasks: [DrillAttempt, Review] });
