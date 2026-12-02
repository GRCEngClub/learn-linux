// Validate drills on the same Linux the page runs, using each drill's own answer as the test:
//   cleanup → setup → checks must FAIL → run the answer as the learner → checks must PASS → cleanup
// Multi-step drills with an answer per step are run step by step, and each step must pass in turn.
//
//   node scripts/validate.ts [--distro alpine|debian] [ID_SUBSTRING...]
// Reconstruct a private sparse image from the same public template the browser will load.
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { parseArgs } from "node:util";
import { tmpdir } from "node:os";
import { diskTarget, diskTargets, type DiskTarget } from "./disk-targets.ts";
import { createImageFromKwsparse, createKernel, fetchDistro, openDisk } from "unkernel/node";
import { answerScript, parseDrills, type Drill } from "../src/drills.ts";
import { LEARNER, Target } from "../src/target.ts";

const DIR = "drills";
const files: Record<string, string> = {};
const walk = (d: string) => {
  for (const name of readdirSync(d).sort()) {
    const p = join(d, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (name.endsWith(".md")) files[relative(DIR, p)] = readFileSync(p, "utf8");
  }
};
walk(DIR);
const { values, positionals: filters } = parseArgs({
  options: { distro: { type: "string" } },
  allowPositionals: true,
});
const distros: DiskTarget[] = values.distro ? [diskTarget(values.distro)] : ["alpine", "debian"];

/** Rerun a failing check with bash tracing, so the log shows which line failed and what it saw. */
async function trace(t: Target, check: string, d: Drill) {
  const r = await t.runScript(`set -x\n${check}`, d.checkTimeout);
  return "\n    " + r.output.split("\n").slice(-8).join("\n    ");
}

async function validate(t: Target, d: Drill): Promise<string> {
  const checks = d.steps.map((s) => s.check);
  if (d.cleanup) await t.runScript(d.cleanup, 60);
  const setup = d.setup ? await t.runScript(d.setup, 120) : { ok: true, output: "" };
  if (!setup.ok) return `setup failed: ${setup.output.split("\n").pop()}`;
  const before = await t.runChecks(checks, d.checkTimeout);
  const stepwise = d.steps.length > 1 && d.steps.every((s) => s.answer);
  if (stepwise ? before.some((r) => r.ok) : before.every((r) => r.ok)) {
    return `step ${before.findIndex((r) => r.ok) + 1} passes before any work (check too weak)`;
  }
  if (stepwise) {
    for (const [i, step] of d.steps.entries()) {
      const ans = await t.runScript(answerScript(step.answer!), 60, LEARNER);
      const [r] = await t.runChecks([step.check], d.checkTimeout);
      if (!r.ok) return `step ${i + 1} did not pass: ${(r.output || ans.output).split("\n").pop()?.slice(0, 140)}${await trace(t, step.check, d)}`;
    }
  } else {
    const ans = await t.runScript(answerScript(d.answer), 60, LEARNER);
    const after = await t.runChecks(checks, d.checkTimeout);
    const bad = after.findIndex((r) => !r.ok);
    if (bad >= 0) return `step ${bad + 1} did not pass after the answer: ${(after[bad].output || ans.output).split("\n").pop()?.slice(0, 140)}${await trace(t, checks[bad], d)}`;
  }
  // The answer must not trip a warning: warnings are for mistakes.
  const warns = await t.runChecks(d.warnings.map((w) => w.check), d.checkTimeout);
  const w = warns.findIndex((r) => !r.ok);
  if (w >= 0) return `warning fires after the answer: ${d.warnings[w].text.slice(0, 80)}`;
  return "OK";
}

async function validateDistro(distro: DiskTarget, scratch: string) {
  const drills = parseDrills(files, distro).filter((d) =>
    d.type === "task" && (!filters.length || filters.some((f) => d.id.includes(f))));
  if (!drills.length) throw new Error(`No ${distro} drills matched: ${filters.join(", ")}`);
  const image = join(scratch, `${distro}.img`);
  await createImageFromKwsparse(image, readFileSync(diskTargets[distro].template));
  const vm = await createKernel({ distro: await fetchDistro(distro), disks: [await openDisk(image, { snapshot: true })] });
  try {
    return await runDrills(new Target(vm), drills, distro);
  } finally {
    await vm.stop();
  }
}

async function runDrills(t: Target, drills: Drill[], distro: DiskTarget) {
  await t.runScript("true");
  console.log(`Validating ${drills.length} task drills on ${distro}\n`);
  let ok = 0;
  for (const d of drills) {
    const t0 = performance.now();
    let verdict: string;
    try {
      // Twice: members replay drills (reviews, "practice again"), so setup must work after a full run and cleanup.
      verdict = await validate(t, d);
      if (verdict === "OK") {
        verdict = await validate(t, d);
        if (verdict !== "OK") verdict = `replay: ${verdict}`;
      }
    } catch (e) {
      verdict = `error: ${(e as Error).message}`;
    }
    if (d.cleanup) await t.runScript(d.cleanup, 60);
    if (verdict === "OK") ok++;
    console.log(`${verdict === "OK" ? "✓" : "✗"} ${d.id.padEnd(30)} ${String(Math.round(performance.now() - t0)).padStart(6)} ms  ${verdict === "OK" ? "" : verdict}`);
  }
  console.log(`\n${ok}/${drills.length} ${distro} drills validated`);
  return ok === drills.length;
}

let passed = true;
const scratch = mkdtempSync(join(tmpdir(), "learn-linux-validate-"));
try {
  for (const distro of distros) {
    if (!await validateDistro(distro, scratch)) passed = false;
  }
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
process.exit(passed ? 0 : 1);
