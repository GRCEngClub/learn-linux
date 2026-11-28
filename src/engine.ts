// What the learner can do. Code decides: checks, timing, hint levels.
// Hints are the drill author's text; there is no tutor model in the browser yet.
import type { Drill } from "./drills.ts";
import { ctx, ProgressDoc, read, rootConversationId, update, type Progress, type Store } from "./store.ts";
import { Action, DrillAttempt, firstOpen } from "./tasks.ts";

export class Engine {
  readonly store: Store;
  readonly drills: Drill[];
  private onError: (msg: string) => void;

  constructor(store: Store, drills: Drill[], onError: (msg: string) => void = () => {}) {
    this.store = store;
    this.drills = drills;
    this.onError = onError;
  }

  drill(id: string | null) {
    return this.drills.find((d) => d.id === id);
  }

  /** Start a drill: a durable DrillAttempt task does the setup and waits for the learner. */
  async start(drill: Drill) {
    await this.stopRunningAttempt();
    const root = await rootConversationId(this.store);
    await this.store.commit(async (tx) => {
      const q = (await tx.doc(ProgressDoc)) as unknown as Progress;
      q.phase = "setting-up";
      q.drillId = drill.id;
      q.lastCheck = null;
      q.error = null;
      await tx.createTask(DrillAttempt, { drillId: drill.id }, { ownership: { kind: "conversation" }, conversationId: root as never, background: true });
    }, ctx);
  }

  /** Abort an attempt that is still running (its abort handler cleans the machine). */
  private async stopRunningAttempt() {
    const p = await read(this.store);
    if (!p.drillTaskId) return;
    await this.store.abortTask(p.drillTaskId as never, ctx).catch(() => {});
    for (let i = 0; i < 300 && (await read(this.store)).drillTaskId === p.drillTaskId; i++) await new Promise((r) => setTimeout(r, 50));
  }

  /** Tell the sleeping DrillAttempt what the learner did. */
  private async act(kind: "check" | "giveup" | "grade", gotIt?: boolean) {
    const p = await read(this.store);
    if (!p.drillTaskId || !p.actionKey) return;
    const r = await this.store.signal(p.drillTaskId as never, Action, p.actionKey, gotIt === undefined ? { kind } : { kind, gotIt }, ctx);
    if (r !== "delivered" && r !== "duplicate") this.onError(`That drill is no longer running (${r}).`);
  }

  async check() {
    const p = await read(this.store);
    const drill = this.drill(p.drillId);
    if (!drill || drill.type === "recall" || p.phase !== "running" || p.checking) return;
    await this.act("check");
  }

  async giveUp() {
    if ((await read(this.store)).phase === "running") await this.act("giveup");
  }

  /** Recall cards: show the answer, then the learner grades themselves. */
  async reveal() {
    await update(this.store, (q) => {
      if (q.phase === "running") q.answerShown = true;
    });
  }

  async grade(gotIt: boolean) {
    if ((await read(this.store)).answerShown) await this.act("grade", gotIt);
  }

  /** Levels 1–3 are the author's hints for the current step; level 4 shows the answer (counts as a miss). */
  async hint(level: number) {
    const p = await read(this.store);
    const drill = this.drill(p.drillId);
    if (!drill || p.phase !== "running" || drill.steps.length === 0) return;
    const i = Math.min(firstOpen(p.passed), drill.steps.length - 1);
    const step = drill.steps[i];
    if (p.hints.some((h) => h.step === i && h.level === level)) return;
    const text = level >= 4 ? (step.answer ?? drill.answer) : step.hints[level - 1];
    if (!text) return;
    await update(this.store, (q) => {
      if (level >= 4) q.answerShown = true;
      q.hints.push({ step: i, level: Math.min(level, 4), text, at: Date.now() });
    });
  }

  async togglePause() {
    await update(this.store, (q) => {
      if (q.phase !== "running" || !q.startedAt) return;
      if (q.pausedAt) {
        q.pausedMs += Date.now() - q.pausedAt;
        q.pausedAt = null;
      } else q.pausedAt = Date.now();
    });
  }

  /** The tab is being hidden or closed: stop the clock so time away does not count. */
  async suspend() {
    await update(this.store, (q) => {
      if (q.phase !== "running" || !q.startedAt || q.pausedAt) return;
      q.pausedAt = Date.now();
      q.suspended = true;
    });
  }

  /** The page opened again: restart a clock that suspend() paused. A check cut off by closing is run again. */
  async resumeAfterRestart() {
    await update(this.store, (q) => {
      q.checking = false;
      if (q.phase === "running" && q.suspended && q.pausedAt) {
        q.pausedMs += Date.now() - q.pausedAt;
        q.pausedAt = null;
      }
      q.suspended = false;
    });
  }

  /** Drills whose review is due, oldest first. */
  dueReviews(p: Progress, now = Date.now()) {
    return Object.entries(p.reviews)
      .filter(([id, r]) => (r.due || r.dueAt <= now) && this.drill(id))
      .sort((a, b) => a[1].dueAt - b[1].dueAt)
      .map(([id]) => this.drill(id)!);
  }
}
