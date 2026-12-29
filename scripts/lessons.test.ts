import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { parseDrill, parseDrills } from "../src/drills.ts";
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
  assert.deepEqual(names("sudo ss -tlnp | grep :443"), ["sudo", "ss -tlnp", "|", "grep"]);
  assert.deepEqual(names("sudo nginx -t && sudo nginx -s reload"), ["sudo", "nginx -t", "sudo", "nginx -s reload"]);
  assert.deepEqual(names("cat /etc/nginx/conf.d/portal.conf"), []);
  assert.deepEqual(names("ssl_ecdh_curve SecP384r1MLKEM1024:secp384r1;"), ["ssl_ecdh_curve", "secp384r1"]);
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

test("PQC inventory probes live nginx TLS services instead of pre-captured files", () => {
  const inv = parseDrills(files).find(d => d.id === "pqc-01-inventory")!;
  assert.ok(inv.setup?.includes("/etc/nginx/conf.d/"), "setup should configure nginx virtual hosts");
  assert.ok(inv.setup?.includes("update-ca-certificates"), "setup should install an internal CA in the OS trust store");
  assert.ok(inv.resume?.includes("nginx"), "drill should define a resume hook to restart nginx after reload");
  assert.ok(!inv.setup?.includes("sessions.csv"), "setup should not fabricate a prebuilt sessions.csv");
  assert.ok(!inv.setup?.includes("probes/$svc.txt"), "setup should not pre-capture static probes");
  assert.ok(!inv.setup?.includes("openssl s_server"), "setup should serve TLS via nginx rather than one-shot s_server");
  const probeWalkthrough = inv.steps[1].walkthrough!.join("\n");
  assert.ok(probeWalkthrough.includes("ss -tlnp"), "inventory walkthrough should show listener discovery");
  assert.ok(probeWalkthrough.includes("openssl s_client"), "inventory walkthrough should probe live endpoints");
});

test("PQC hybrid TLS edits real nginx ssl_ecdh_curve with classical fallback", () => {
  const tls = parseDrills(files).find(d => d.id === "pqc-02-hybrid-tls")!;
  assert.ok(tls.setup?.includes("/etc/nginx/conf.d/portal.conf"), "setup should configure nginx portal.conf");
  assert.ok(tls.setup?.includes("update-ca-certificates"), "setup should install an internal CA in the OS trust store");
  assert.ok(tls.resume?.includes("nginx"), "drill should define a resume hook to restart nginx after reload");
  assert.ok(!tls.setup?.includes("./handshake"), "setup should not hide TLS behind a custom handshake wrapper");
  assert.ok(!tls.setup?.includes("openssl s_server"), "setup should use nginx instead of openssl s_server");
  assert.ok(tls.steps[1].check.includes("nginx -t"), "checkpoint 2 should validate nginx config");
  assert.ok(tls.steps[1].check.includes("SecP384r1MLKEM1024"), "checkpoint 2 should verify live hybrid negotiation");
  assert.ok(tls.steps[1].check.includes("-groups secp384r1"), "checkpoint 2 should verify classical fallback works");
});

test("PQC signed update audits real PEM certificates and keys on disk", () => {
  const upd = parseDrills(files).find(d => d.id === "pqc-03-signed-update")!;
  assert.ok(upd.setup?.includes("/etc/ssl/pqc/portal.pem"), "setup should generate a real portal certificate");
  assert.ok(upd.setup?.includes("recovery/verifier.pem"), "setup should generate a real RSA verifier key");
  assert.ok(upd.setup?.includes("component,owner,artifact,upgrade"), "rollout.csv should list file paths, not pre-filled algorithms");
  const auditWalkthrough = upd.steps[2].walkthrough!.join("\n");
  assert.ok(auditWalkthrough.includes("openssl x509"), "audit walkthrough should inspect certificates with openssl x509");
  assert.ok(auditWalkthrough.includes("openssl pkey"), "audit walkthrough should inspect public keys with openssl pkey");
});

test("parseDrill preserves optional resume scripts", () => {
  const withResume = parseDrill("---\nid: r\ntype: task\nlesson: pqc\nresume: nginx\nsteps:\n  - text: Check\n    check: true\n---\n", "r.md");
  const withoutResume = parseDrill("---\nid: n\ntype: task\nlesson: pqc\nsteps:\n  - text: Check\n    check: true\n---\n", "n.md");
  assert.equal(withResume.resume, "nginx");
  assert.equal(withoutResume.resume, undefined);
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

test("PQC drills include adaptable AI agent prompts and receipt checks without leaking lab paths", () => {
  for (const distro of ["alpine", "debian"] as const) {
    const pqc = parseDrills(files, distro).filter(d => d.lesson === "pqc");
    assert.equal(pqc.length, 3);
    for (const d of pqc) {
      assert.ok(d.agent, `${d.id} should define an agent guide`);
      assert.ok(d.agent.prompt.length > 80, `${d.id} prompt should be substantive`);
      assert.ok(d.agent.verify.length >= 3, `${d.id} should list at least 3 verification checks`);
      assert.match(d.agent.prompt, /<[a-z0-9._-]+>/i, `${d.id} prompt should use production placeholders`);
      assert.doesNotMatch(d.agent.prompt, /\/srv\/pqc-|\/etc\/nginx\/conf\.d\/portal\.conf/,
        `${d.id} prompt should stay generic instead of leaking exact lab file paths`);
    }
    const [inv, tls, upd] = pqc;
    assert.ok(inv.agent!.prompt.includes("-connect <host>:443"), "inventory agent prompt should include -connect <host>:443");
    assert.ok(tls.agent!.prompt.includes("-groups <hybrid>:<classical>"), "hybrid TLS agent prompt should pin identical before/after groups");
    assert.ok(tls.agent!.prompt.includes("-groups <classical>"), "hybrid TLS agent prompt should test the configured fallback curve");
    assert.ok(upd.agent!.prompt.includes("hostkeyalgorithms"), "signed update agent prompt should separate SSH kex from hostkey signatures");
  }
});

test("parseDrill validates optional agent guides", () => {
  const ok = parseDrill(
    "---\nid: a\ntype: task\nlesson: pqc\nsteps:\n  - text: Check\n    check: true\nagent:\n  prompt: Audit <host>:443 read-only.\n  verify:\n    - Check live s_client output.\n---\n",
    "a.md",
  );
  assert.deepEqual(ok.agent, { prompt: "Audit <host>:443 read-only.", verify: ["Check live s_client output."] });
  const bad = "---\nid: b\ntype: task\nlesson: pqc\nsteps:\n  - text: Check\n    check: true\nagent:\n  prompt: ' '\n  verify: []\n---\n";
  assert.throws(() => parseDrill(bad, "bad-agent.md"), /bad-agent\.md: agent needs a non-empty prompt and verify list/);
});
