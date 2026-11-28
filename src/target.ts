// The practice machine: one unkernel VM. Runs a script or a set of checks over vm.exec, with no
// safety guard: the VM is already a sandbox inside the tab (or the validator's Node process), so
// drills cannot touch the host.
//
// Drill scripts run as root with bash `set -eo pipefail`. The learner's terminal runs as LEARNER, who
// has passwordless sudo (baked into the data disk), so least-privilege drills feel like a real server.
import type { KernelHandle } from "unkernel";

export const LEARNER = "user";
export const LEARNER_HOME = "/home/user";

export type RunResult = { ok: boolean; code: number | null; output: string };

export class Target {
  readonly vm: KernelHandle;
  constructor(vm: KernelHandle) {
    this.vm = vm;
  }

  /** Run a bash script, as root unless `user` says otherwise. Times out after `timeoutSec` (SIGKILL). */
  async runScript(script: string, timeoutSec = 30, user = "root"): Promise<RunResult> {
    try {
      const r = await this.vm.exec("bash", ["-eo", "pipefail", "-c", script], {
        user,
        cwd: user === "root" ? "/root" : LEARNER_HOME,
        signal: AbortSignal.timeout(timeoutSec * 1000),
      });
      return { ok: r.exitCode === 0, code: r.exitCode, output: (r.stdout + r.stderr).trimEnd() };
    } catch (e) {
      const err = e as { code?: string; message?: string };
      const output = err.code === "ABORTED" ? `timed out after ${timeoutSec} s` : String(err.message ?? e);
      return { ok: false, code: null, output };
    }
  }

  /**
   * Run checks, each on its own. A check passes when every line exits 0. Checks are independent and
   * take about a millisecond each in the browser, so they run one after another (no batching needed:
   * the spike measured 10 checks at 12 ms batched, about the same one by one).
   */
  async runChecks(checks: string[], timeoutSec = 10): Promise<RunResult[]> {
    const out: RunResult[] = [];
    for (const c of checks) out.push(await this.runScript(c, timeoutSec));
    return out;
  }
}
