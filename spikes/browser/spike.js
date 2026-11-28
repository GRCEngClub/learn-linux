// Spike: boot unkernel in the page with a persistent data disk seeded from
// our baked template, then time boot and checks, prove persistence across a
// reload, and run one drill end to end (setup → check fails → answer → check
// passes → cleanup). Results land in window.__spike for Playwright.
import {
  checkSupport, createKernel, openDataDisk, resetDataDisk,
} from "../../node_modules/unkernel/dist/web.mjs";

const logEl = document.getElementById("log");
const results = (window.__spike = { done: false, timings: {}, checks: {}, errors: [] });
const log = (msg, cls) => {
  const line = document.createElement("div");
  if (cls) line.className = cls;
  line.textContent = msg;
  logEl.append(line);
  console.log("[spike]", msg);
};
const t = () => performance.now();
const ms = (x) => `${x.toFixed(0)} ms`;

document.getElementById("reset").onclick = async () => { await resetDataDisk(); location.reload(); };
document.getElementById("reload").onclick = () => location.reload();

try {
  const t0 = t();
  const support = await checkSupport();
  results.support = support;
  log(`support: ${support.ok ? "ok" : "MISSING " + support.problems.join("; ")}  crossOriginIsolated=${self.crossOriginIsolated}`, support.ok ? "ok" : "bad");
  if (!support.ok) throw new Error("unsupported browser");

  // The template is only needed the first time; after that the disk is in IndexedDB.
  let tA = t();
  const template = new Uint8Array(await (await fetch("./public/data.kwsparse.gz")).arrayBuffer());
  results.timings.templateFetch = t() - tA;
  tA = t();
  const data = await openDataDisk({ template, log: (m) => console.log("[disk]", m) });
  results.timings.openDataDisk = t() - tA;
  results.persistent = data.persistent;
  log(`template fetch ${ms(results.timings.templateFetch)}, openDataDisk ${ms(results.timings.openDataDisk)}, persistent=${data.persistent}${data.notice ? " (" + data.notice + ")" : ""}`);

  tA = t();
  const stages = [];
  const vm = await createKernel({
    distro: "./public/alpine.erofs",
    disks: [data],
    onProgress: (p) => stages.push(`${p.stage}@${(t() - tA).toFixed(0)}`),
  });
  results.timings.createKernel = t() - tA;
  await vm.exec("true", []);
  results.timings.bootToExec = t() - tA;
  results.stages = stages;
  log(`createKernel ${ms(results.timings.createKernel)}, boot→first exec ${ms(results.timings.bootToExec)} (page load → ready ${ms(t() - t0)})`, "ok");
  log(`  stages: ${stages.join(" ")}`);

  const sh = (script, user = "root") => vm.exec("sh", ["-c", script], { user });

  // Persistence: a counter in the learner's home, on the data disk.
  const boots = await sh("n=$(cat /home/user/.spike-boots 2>/dev/null || echo 0); n=$((n+1)); echo $n > /home/user/.spike-boots; echo $n", "user");
  await vm.sync();
  results.boots = Number(boots.stdout.trim());
  log(`boot count on data disk: ${results.boots}  (reload: it should go up)`, "ok");

  // Baked tools present (no network in the page).
  const tools = await sh("for x in bash openssl sshd mkfs.ext4 getfacl visudo useradd chage; do command -v $x >/dev/null && printf '+%s ' $x || printf -- '-%s ' $x; done");
  results.tools = tools.stdout.trim();
  log(`tools: ${results.tools}`, results.tools.includes("-") ? "bad" : "ok");

  // Check latency: one exec per check, and a batch of 10.
  const lat = [];
  for (let i = 0; i < 10; i++) { const s = t(); await sh("test -f /etc/passwd"); lat.push(t() - s); }
  lat.sort((a, b) => a - b);
  results.timings.checkMedian = lat[5];
  const checks = Array.from({ length: 10 }, (_, i) => `grep -q root /etc/passwd && test ${i} -ge 0`);
  let s = t();
  await sh(checks.map((c, i) => `( ${c} ) >/dev/null 2>&1; echo "@@LL-CHECK ${i} $?"`).join("\n"));
  results.timings.batch10 = t() - s;
  log(`single check median ${ms(lat[5])} (min ${ms(lat[0])}, max ${ms(lat[9])}); batch of 10 ${ms(results.timings.batch10)}`);

  // One drill, end to end: CM-6 world-writable file scan.
  const drill = {
    setup: "rm -rf /srv/evidence; mkdir -p /srv/evidence && echo secret > /srv/evidence/payroll.csv && chmod 666 /srv/evidence/payroll.csv",
    check: 'test -z "$(find /srv/evidence -type f -perm -0002)"',
    answer: "chmod o-w /srv/evidence/payroll.csv",
    cleanup: "rm -rf /srv/evidence",
  };
  s = t();
  await sh(drill.cleanup); await sh(drill.setup);
  const before = (await sh(drill.check)).exitCode;
  await sh(drill.answer);
  const after = (await sh(drill.check)).exitCode;
  await sh(drill.cleanup);
  results.checks.drill = { before, after, ms: t() - s };
  log(`drill world-writable: check before answer exit ${before} (want ≠0), after exit ${after} (want 0), ${ms(t() - s)}`, before !== 0 && after === 0 ? "ok" : "bad");

  // A heavier evidence command, to feel CPU cost in the page.
  s = t();
  const cert = await sh("cd /tmp && openssl req -x509 -newkey rsa:2048 -nodes -keyout k.pem -out c.pem -days 30 -subj /CN=lab 2>/dev/null && openssl x509 -in c.pem -noout -enddate; rm -f k.pem c.pem");
  results.timings.opensslRsa2048 = t() - s;
  log(`openssl RSA-2048 self-signed cert: ${ms(t() - s)} → ${cert.stdout.trim()}`);
  s = t();
  const suid = await sh("find / -xdev -perm -4000 -type f 2>/dev/null | wc -l");
  results.timings.suidScan = t() - s;
  log(`SUID scan of / : ${suid.stdout.trim()} files in ${ms(t() - s)}`);

  results.stats = vm.stats();
  log(`memory: ${JSON.stringify(results.stats.memory ?? {}).slice(0, 160)}`);
  log("done", "ok");
} catch (e) {
  results.errors.push(String(e?.stack ?? e));
  log(`ERROR ${e?.stack ?? e}`, "bad");
} finally {
  results.done = true;
}
