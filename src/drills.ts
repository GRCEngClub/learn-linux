// Drills are Markdown files with YAML frontmatter (see docs/writing-drills.md).
// This module only parses text, and is shared by Vite at build time and the Node validator.
//
//   ---
//   id: pm-world-writable
//   type: task                # task | recall
//   lesson: permissions       # see LESSONS
//   controls: [AC-3, CM-6]    # NIST SP 800-53, plus CIS and CSF mappings where relevant
//   level: beginner           # beginner | practitioner
//   target_seconds: 300
//   setup: | ...              # builds the scenario (bash, as root)
//   cleanup: | ...
//   steps:
//     - text: Find every world-writable file under /srv
//       check: test -f /home/user/evidence/world-writable.txt
//       hints: [concept, where to look, command pattern]
//       answer: find /srv -type f -perm -0002 > ~/evidence/world-writable.txt
//   warnings:                 # optional; a failing check shows its text
//     - check: test -e /srv/app/config.ini
//       text: The config file is gone. Fix the permission, do not delete the file.
//   ---
//   Task text for the learner.
//   <!-- answer -->
//   Full answer.
import { parse } from "yaml";
import type { Distro } from "./distros.ts";

export const LESSONS = {
  evidence: { title: "Finding evidence", blurb: "file searches and change approval records" },
  accounts: { title: "Accounts and sudo", blurb: "access reviews and least privilege" },
  permissions: { title: "File permissions", blurb: "file modes and private evidence extracts" },
  ssh: { title: "SSH hardening", blurb: "sshd configuration checks" },
  logs: { title: "Logs", blurb: "/var/log, syslog, timelines" },
  packages: { title: "Package inventory", blurb: "what is installed, which version" },
  integrity: { title: "File integrity", blurb: "checksum baselines and backup restore tests" },
  tls: { title: "TLS certificates", blurb: "openssl, expiry, key sizes" },
  encryption: { title: "Encryption", blurb: "cryptography settings and data at rest" },
  pqc: { title: "Post-quantum cryptography (PQC)", blurb: "service inventories, hybrid TLS and ML-DSA signatures" },
  mounts: { title: "Mount options", blurb: "noexec, nodev, nosuid" },
  scheduling: { title: "Scheduled jobs", blurb: "cron" },
} as const;
export type Lesson = keyof typeof LESSONS;
export type Level = "beginner" | "practitioner";

export interface Step {
  text: string;
  walkthrough?: string[];
  check: string;
  hints: string[];
  answer?: string;
}

export interface AgentGuide {
  prompt: string;
  verify: string[];
}

export interface Drill {
  id: string;
  file: string;
  distro?: Distro;
  type: "task" | "recall";
  lesson: Lesson;
  controls: string[];
  level: Level;
  title: string;
  task: string;
  answer: string;
  targetSeconds: number;
  checkTimeout: number;
  setup?: string;
  resume?: string;
  cleanup?: string;
  steps: Step[];
  warnings: { check: string; text: string }[];
  agent?: AgentGuide;
}

const FRONTMATTER = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/;
const CONTROL = /^(?:[A-Z]{2}-\d+(?:\(\d+\))?|CIS \d+\.\d+|CSF [A-Z]{2}\.[A-Z]{2}-\d{2})$/;

export function parseDrill(source: string, file: string, distro?: Distro): Drill {
  if (source.includes("{{adminGroup}}")) {
    distro ??= "alpine";
    source = source.replaceAll("{{adminGroup}}", distro === "alpine" ? "wheel" : "sudo");
  }
  const m = FRONTMATTER.exec(source.replace(/\r\n/g, "\n"));
  if (!m) throw new Error(`${file}: missing --- frontmatter ---`);
  const fm = parse(m[1]) as Record<string, any>;
  const [taskPart, answerPart = ""] = m[2].split("<!-- answer -->");
  const task = taskPart.trim();
  for (const key of ["id", "type", "lesson"]) if (!fm[key]) throw new Error(`${file}: missing ${key}`);
  if (fm.distro !== undefined && fm.distro !== "alpine" && fm.distro !== "debian") throw new Error(`${file}: unknown distro ${fm.distro}`);
  if (!(fm.lesson in LESSONS)) throw new Error(`${file}: unknown lesson ${fm.lesson}`);
  if (fm.type !== "task" && fm.type !== "recall") throw new Error(`${file}: type must be task or recall`);
  const level = fm.level ?? "beginner";
  if (level !== "beginner" && level !== "practitioner") throw new Error(`${file}: level must be beginner or practitioner`);
  const controls: string[] = (fm.controls ?? []).map(String);
  for (const c of controls) if (!CONTROL.test(c)) throw new Error(`${file}: unknown control format: ${c}`);

  let steps: Step[] = (fm.steps ?? []).map((s: any, i: number) => {
    if (!s.text || !s.check) throw new Error(`${file}: step ${i + 1} needs text and check`);
    const walkthrough = s.walkthrough;
    if (walkthrough !== undefined && (!Array.isArray(walkthrough) || !walkthrough.length ||
      walkthrough.some((part) => typeof part !== "string" || !part.trim()))) {
      throw new Error(`${file}: step ${i + 1} walkthrough must be a list of non-empty strings`);
    }
    return { text: String(s.text), walkthrough, check: String(s.check), hints: (s.hints ?? []).map(String), answer: s.answer && String(s.answer) };
  });
  if (steps.length === 0 && fm.type === "task") {
    if (!fm.check) throw new Error(`${file}: a task needs check or steps`);
    steps = [{ text: firstSentence(task), check: String(fm.check), hints: (fm.hints ?? []).map(String) }];
  }
  let agent: AgentGuide | undefined;
  if (fm.agent !== undefined) {
    const prompt = typeof fm.agent?.prompt === "string" ? fm.agent.prompt.trim() : "";
    const verify = fm.agent?.verify;
    if (!prompt || !Array.isArray(verify) || !verify.length ||
      verify.some((item) => typeof item !== "string" || !item.trim())) {
      throw new Error(`${file}: agent needs a non-empty prompt and verify list`);
    }
    agent = { prompt, verify: verify.map((item) => item.trim()) };
  }
  return {
    id: String(fm.id),
    file,
    distro: fm.distro ?? distro,
    type: fm.type,
    lesson: fm.lesson,
    controls,
    level,
    title: String(fm.title ?? titleFromId(fm.id)),
    task,
    answer: answerPart.trim(),
    targetSeconds: Number(fm.target_seconds ?? 300),
    checkTimeout: Number(fm.check_timeout ?? 10),
    setup: fm.setup,
    resume: fm.resume,
    cleanup: fm.cleanup,
    steps,
    warnings: (fm.warnings ?? []).map((w: any) => ({ check: String(w.check), text: String(w.text) })),
    agent,
  };
}

/** Compile the native admin group into instructions and scripts before YAML parsing. */
export function parseDrillVariants(source: string, file: string): Drill[] {
  if (!source.includes("{{adminGroup}}")) return [parseDrill(source, file)];
  const variants: Drill[] = [];
  for (const distro of ["alpine", "debian"] as const) {
    const drill = parseDrill(source, file, distro);
    if (drill.distro === distro) variants.push(drill);
  }
  return variants;
}

/** Parse a set of drill files ({ path: source }), sorted by lesson order then path; ids must be unique. */
export function parseDrills(files: Record<string, string>, distro: Distro = "alpine"): Drill[] {
  return orderDrills(Object.entries(files).flatMap(([file, src]) => parseDrillVariants(src, file)), distro);
}

export function orderDrills(variants: Drill[], distro: Distro = "alpine"): Drill[] {
  const drills = variants.filter((d) => !d.distro || d.distro === distro);
  const order = Object.keys(LESSONS);
  drills.sort((a, b) => order.indexOf(a.lesson) - order.indexOf(b.lesson) || a.file.localeCompare(b.file));
  const seen = new Set<string>();
  for (const d of drills) {
    if (seen.has(d.id)) throw new Error(`duplicate drill id ${d.id}`);
    seen.add(d.id);
  }
  return drills;
}

/** The runnable part of an answer: fenced code if there is any, otherwise the whole text. */
export function answerScript(answer: string) {
  const fenced = [...answer.matchAll(/```[a-z]*\n([\s\S]*?)```/g)].map((m) => m[1]);
  return fenced.length ? fenced.join("\n") : answer;
}

function firstSentence(text: string) {
  const flat = text.replace(/\s+/g, " ").trim();
  const end = flat.search(/[.!?](\s|$)/);
  return end > 0 ? flat.slice(0, end + 1) : flat;
}

function titleFromId(id: string) {
  return String(id)
    .replace(/^[a-z]{2}-/, "")
    .replace(/-/g, " ")
    .replace(/\b(ssh|tls|suid|sha256|cron)\b/g, (w) => w.toUpperCase())
    .replace(/^\w/, (c) => c.toUpperCase());
}
