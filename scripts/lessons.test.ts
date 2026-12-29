import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { answerScript, parseDrill, parseDrills } from "../src/drills.ts";
import { codeTerms, proseTerms } from "../src/glossary.ts";

const files = Object.fromEntries(globSync("drills/**/*.md").map(file => [file, readFileSync(file, "utf8")]));

test("shell syntax is case sensitive and matched as complete expressions", () => {
  const names = (text: string) => [...codeTerms(text)].map(match => match.name);
  assert.deepEqual(names("sudo sshd -T && sudo sshd -t"), ["sudo", "sshd -T", "sudo", "sshd -t"]);
  assert.deepEqual(names("awk -F, -v OFS=, 'NR==FNR {next} FNR>1 {print $1}' | tee FILE"),
    ["awk -F,", "OFS=,", "NR==FNR", "FNR>1", "|", "tee"]);
  assert.deepEqual(names("2>&1 | grep VALUE > FILE"), ["2>&1", "|", "grep", ">"]);
  assert.deepEqual(names("foo.tar.gz /srv/backup.tar /root/filename $find $1>=7 || x >> log"), []);
  assert.deepEqual(names("openssl list -help 2>&1 | grep -i group"), ["openssl list", "-help", "2>&1", "|", "grep"]);
  assert.deepEqual(names("diff --help"), []);
  assert.deepEqual([...proseTerms("Use the list to find, sort and cut records.")], []);
  assert.deepEqual([...proseTerms("FIPS mode and extended test mode")].map(m => m.name),
    ["FIPS mode", "extended test mode"]);
});

for (const distro of ["alpine", "debian"] as const) {
  const drills = parseDrills(files, distro);
  test(`${distro} drills introduce a term before the first hint`, () => {
    for (const d of drills) {
      const visible = [d.task, ...d.steps.map(s => s.text), ...(d.steps[0]?.walkthrough ?? [])].join("\n");
      const found = visible.split("`").some((text, i) => {
        const terms = i % 2 ? codeTerms(text) : proseTerms(text);
        return !terms.next().done;
      });
      assert.ok(found, d.file);
    }
  });

  test(`${distro} PQC drills each have three guided, graded checkpoints`, () => {
    const pqc = drills.filter(d => d.lesson === "pqc");
    assert.equal(pqc.length, 3);
    for (const d of pqc) {
      assert.equal(d.steps.length, 3, d.file);
      for (const s of d.steps) {
        assert.ok(s.walkthrough?.length && s.check && s.answer, s.text);
        assert.equal(s.hints.length, 3, s.text);
      }
    }
  });
}

test("the TLS walkthrough shows the actual lab server and client commands", () => {
  const tls = parseDrills(files).find(d => d.id === "pqc-02-hybrid-tls")!;
  const examples = tls.steps[0].walkthrough!.filter(part => part.includes("```sh")).map(answerScript);
  for (const command of ["openssl s_server", "openssl s_client"]) {
    assert.ok(examples.some(text => text.includes(command) && tls.setup?.includes(text.trim())), command);
  }
});

test("PQC inventory generates real OpenSSL TLS probes instead of a prebuilt sessions CSV", () => {
  const inv = parseDrills(files).find(d => d.id === "pqc-01-inventory")!;
  assert.ok(inv.setup?.includes("openssl s_server"), "setup should run local OpenSSL servers");
  assert.ok(inv.setup?.includes("openssl s_client"), "setup should capture real s_client output");
  assert.ok(inv.setup?.includes("probes/$svc.txt"), "setup should save per-service probe captures");
  assert.ok(!inv.setup?.includes("sessions.csv"), "setup should not fabricate a prebuilt sessions.csv");
});

test("PQC walkthroughs teach OpenSSL command discovery with stderr redirection", () => {
  const pqc = parseDrills(files).filter(d => d.lesson === "pqc");
  assert.equal(pqc.length, 3);
  for (const d of pqc) {
    const walkthrough = d.steps.flatMap(s => s.walkthrough ?? []).join("\n");
    assert.match(walkthrough, /openssl \S+ -help 2>&1/, d.id);
  }
});

test("an invalid walkthrough fails at build time with its file and step", () => {
  const source = "---\nid: test\ntype: task\nlesson: pqc\nsteps:\n  - text: Read\n    check: test -s report\n    walkthrough: [one, ' ']\n---\n";
  assert.throws(() => parseDrill(source, "bad.md"), /bad\.md: step 1 walkthrough/);
});
