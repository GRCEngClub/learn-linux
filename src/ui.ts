// The page: a lesson list, and a drill view with the steps beside a real terminal.
// Everything shown comes from the committed Progress document (redrawn on each change).
import type { Terminal } from "@xterm/xterm";
import type { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import type { KernelHandle } from "unkernel/web";
import { LESSONS, type Drill } from "./drills.ts";
import type { Engine } from "./engine.ts";
import { ctx, ProgressDoc, read, type Progress } from "./store.ts";
import { LEARNER } from "./target.ts";
import { elapsedMs, firstOpen } from "./tasks.ts";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const inline = (s: string) =>
  esc(s)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|\W)\*([^*\s][^*]*)\*(?=\W|$)/g, "$1<em>$2</em>");

/** Just enough Markdown for drill text: paragraphs, `-` lists, fenced code, inline code, bold, italics. */
export function md(text: string) {
  const out: string[] = [];
  const blocks = text.replace(/\r\n/g, "\n").split(/```[a-z]*\n([\s\S]*?)```/);
  blocks.forEach((b, i) => {
    if (i % 2) return void out.push(`<pre class="code">${esc(b.trimEnd())}</pre>`);
    for (const para of b.split(/\n\s*\n/)) {
      const lines = para.trim().split("\n");
      if (!lines[0]) continue;
      if (lines.every((l) => /^\s*- /.test(l))) out.push(`<ul>${lines.map((l) => `<li>${inline(l.replace(/^\s*- /, ""))}</li>`).join("")}</ul>`);
      else out.push(`<p>${inline(lines.join(" "))}</p>`);
    }
  });
  return out.join("");
}

const clock = (ms: number) => {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
const levelLabel = { beginner: "beginner", practitioner: "practitioner" } as const;

// Lucide line icons (lucide.dev, ISC), inlined so the page makes no CDN requests.
const ICONS = {
  arrowLeft: '<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>',
  arrowRight: '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  terminal: '<path d="M12 19h8"/><path d="m4 17 6-6-6-6"/>',
  pause: '<rect x="14" y="3" width="5" height="18" rx="1"/><rect x="5" y="3" width="5" height="18" rx="1"/>',
  play: '<path d="M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z"/>',
} as const;
const icon = (name: keyof typeof ICONS) => `<svg class="icon-svg" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;
const tags = (d: Drill) => d.controls.map((c) => `<span class="tag">${esc(c)}</span>`).join("");
const terminalKeys: Record<string, string> = { escape: "\x1b", tab: "\t", interrupt: "\x03", enter: "\r", pipe: "|", redirect: ">", tilde: "~" };

export class UI {
  private engine: Engine;
  private vm: KernelHandle;
  private p!: Progress;
  private view: "home" | "drill" = "home";
  private main = document.getElementById("main")!;
  private termHost = document.getElementById("terminal")!;
  private instructionsButton = document.getElementById("show-instructions")!;
  private terminalButton = document.getElementById("show-terminal")!;
  private toast = document.getElementById("toast")!;
  private term?: Terminal;
  private fit?: FitAddon;
  private terminalReady?: Promise<void>;

  constructor(engine: Engine, vm: KernelHandle) {
    this.engine = engine;
    this.vm = vm;
  }

  async run() {
    this.p = await read(this.engine.store);
    if (this.p.phase === "running" || this.p.phase === "setting-up") this.view = "drill";
    const watch = await this.engine.store.watchDoc(ProgressDoc, ctx);
    watch?.start(async (call) => {
      if (call.kind === "value") {
        this.p = call.value as unknown as Progress;
        this.draw();
      }
    });
    this.main.addEventListener("click", (e) => this.onClick(e));
    this.instructionsButton.addEventListener("click", () => {
      this.term?.blur();
      this.setPanel("instructions");
    });
    this.terminalButton.addEventListener("click", () => this.focusTerminal());
    const viewport = window.visualViewport;
    if (viewport) {
      // On iOS the keyboard shrinks the visual viewport without resizing the layout viewport.
      const resize = () => {
        if (viewport.scale === 1) document.body.style.setProperty("--visible-height", `${viewport.height}px`);
      };
      viewport.addEventListener("resize", resize);
      resize();
    }
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        void this.engine.suspend();
        void this.flushDisk();
      } else void this.engine.resumeAfterRestart();
    });
    setInterval(() => this.tick(), 1000);
    this.draw();
    if (this.view === "drill") await this.ensureTerminal();
  }

  say(msg: string, ms = 5000) {
    this.toast.textContent = msg;
    this.toast.hidden = false;
    clearTimeout((this.toast as any)._t);
    (this.toast as any)._t = setTimeout(() => (this.toast.hidden = true), ms);
  }

  // ─── terminal ──────────────────────────────────────────────────────────

  private async flushDisk() {
    // A committed progress document can survive reload before Linux has written its dirty pages.
    if (!await this.vm.sync().catch(() => false)) {
      this.say("Disk save is still unconfirmed. Keep this tab open and check again before reloading.");
    }
  }

  private ensureTerminal() {
    return this.terminalReady ??= this.startTerminal().catch((error) => {
      this.terminalReady = undefined;
      throw error;
    });
  }

  private async startTerminal() {
    const [{ Terminal }, { FitAddon }] = await Promise.all([import("@xterm/xterm"), import("@xterm/addon-fit")]);
    const term = new Terminal({
      fontFamily: '"JetBrains Mono", ui-monospace, Menlo, Consolas, monospace',
      fontSize: 13,
      lineHeight: 1.35,
      cursorBlink: false,
      // The graphite ramp from the design system; orange only on the cursor.
      theme: {
        background: "#1C1B19", foreground: "#EFE9DE", cursor: "#E8650A", cursorAccent: "#1C1B19", selectionBackground: "#2B2925",
        black: "#2B2925", brightBlack: "#8A847A", white: "#AAA398", brightWhite: "#EFE9DE",
        green: "#4CC38A", brightGreen: "#4CC38A", red: "#E5484D", brightRed: "#E5484D",
        yellow: "#FF8533", brightYellow: "#FF8533", blue: "#AAA398", brightBlue: "#EFE9DE",
        magenta: "#AAA398", brightMagenta: "#EFE9DE", cyan: "#AAA398", brightCyan: "#EFE9DE",
      },
      scrollback: 5000,
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(this.termHost);
    this.term = term;
    this.fit = fit;
    try {
      await this.spawnShell();
    } catch (error) {
      term.dispose();
      this.term = undefined;
      this.fit = undefined;
      throw error;
    }
    const keys = document.getElementById("terminal-keys")!;
    keys.addEventListener("pointerdown", (e) => {
      if (document.activeElement === term.textarea && (e.target as HTMLElement).closest("button")) {
        e.preventDefault();
      }
    });
    keys.addEventListener("click", (e) => {
      const key = (e.target as HTMLElement).closest("button")?.dataset.key;
      if (!key) return;
      const arrowPrefix = term.modes.applicationCursorKeysMode ? "\x1bO" : "\x1b[";
      term.input(terminalKeys[key] ?? arrowPrefix + key, true);
    });
    new ResizeObserver(() => {
      if (this.termHost.offsetParent) fit.fit();
    }).observe(this.termHost);
    if (this.termHost.offsetParent) fit.fit();
  }

  private async spawnShell() {
    const term = this.term!;
    const pty = await this.vm.spawn("bash", ["-l"], { user: LEARNER, cols: term.cols, rows: term.rows }); // the prompt and login banner come from the disk, as on a real server
    const enc = new TextEncoder();
    const input = term.onData((d) => void pty.write(enc.encode(d)));
    const resize = term.onResize(({ cols, rows }) => pty.resize(cols, rows));
    const dec = new TextDecoder();
    void pty.output.pipeTo(new WritableStream({ write: (b) => term.write(dec.decode(b, { stream: true })) })).catch(() => {});
    void pty.ended.then(() => {
      input.dispose();
      resize.dispose();
      term.write("\r\n\x1b[2m[shell ended: press any key for a new one]\x1b[0m\r\n");
      const again = term.onData(() => {
        again.dispose();
        void this.spawnShell();
      });
    });
  }

  // ─── actions ───────────────────────────────────────────────────────────

  private setPanel(panel: "instructions" | "terminal") {
    document.body.dataset.panel = panel;
    this.instructionsButton.setAttribute("aria-pressed", String(panel === "instructions"));
    this.terminalButton.setAttribute("aria-pressed", String(panel === "terminal"));
  }

  private focusTerminal() {
    this.setPanel("terminal");
    this.fit?.fit();
    this.term?.focus();
  }

  private async onClick(e: Event) {
    const el = (e.target as HTMLElement).closest<HTMLElement>("[data-act]");
    if (!el || el.hasAttribute("disabled")) return;
    const { act, id, level } = el.dataset;
    const drill = id ? this.engine.drill(id) : undefined;
    switch (act) {
      case "start":
        if (drill) {
          try {
            await this.ensureTerminal();
          } catch (error) {
            this.say(`Could not start the terminal: ${error}`);
            break;
          }
          // No draw here: the commit that starts the drill redraws (through watchDoc) with the new drill in it.
          this.view = "drill";
          this.setPanel("instructions");
          await this.engine.start(drill);
          if (!this.terminalButton.offsetParent) this.term?.focus();
        }
        break;
      case "home":
      case "continue":
        this.view = act === "home" ? "home" : "drill";
        this.setPanel("instructions");
        this.draw();
        break;
      case "check":
        await this.flushDisk();
        await this.engine.check();
        break;
      case "hint":
        await this.engine.hint(Number(level));
        break;
      case "pause":
        await this.engine.togglePause();
        break;
      case "giveup":
        await this.engine.giveUp();
        break;
      case "reveal":
        await this.engine.reveal();
        break;
      case "grade":
        await this.engine.grade(el.dataset.got === "1");
        break;
      case "focus-term":
        this.focusTerminal();
        break;
    }
  }

  private tick() {
    const t = document.getElementById("clock");
    if (t && this.p.phase === "running") t.textContent = clock(elapsedMs(this.p));
  }

  // ─── views ─────────────────────────────────────────────────────────────

  private draw() {
    document.body.dataset.view = this.view;
    this.main.innerHTML = this.view === "home" ? this.home() : this.drillView();
    if (this.termHost.offsetParent) this.fit?.fit();
  }

  private lastResult(id: string) {
    const rs = this.p.results.filter((r) => r.drillId === id);
    return rs.length ? rs[rs.length - 1] : undefined;
  }

  private home() {
    const due = this.engine.dueReviews(this.p);
    const running = this.p.phase === "running" ? this.engine.drill(this.p.drillId) : undefined;
    const done = new Set(this.p.results.filter((r) => r.pass).map((r) => r.drillId));
    const total = this.engine.drills.length;
    const lessons = (Object.keys(LESSONS) as (keyof typeof LESSONS)[])
      .map((key) => ({ key, ...LESSONS[key], drills: this.engine.drills.filter((d) => d.lesson === key) }))
      .filter((l) => l.drills.length);
    return `
      <section class="intro">
        <div class="meta">Linux drills for audit evidence</div>
        <h1>Collect the evidence a control asks for, on a real Linux machine</h1>
        <p>Each drill is a small task on a Linux machine running in this tab: find the evidence, save it, and fix
        what you find. Type the commands in the terminal, then <strong>Check</strong> shows which steps are done.
        Nothing to install, and your work stays in this browser.</p>
        <div class="progress">
          <div class="progress-figure"><b>${done.size}</b><span>of ${total} drills passed</span></div>
          <div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${done.size}"><i style="width:${total ? (done.size / total) * 100 : 0}%"></i></div>
        </div>
      </section>
      ${running ? `<section class="callout"><div><div class="meta">In progress</div><div class="callout-text">${esc(running.title)}</div></div>
        <button class="primary" data-act="continue">Continue ${icon("arrowRight")}</button></section>` : ""}
      ${due.length ? `<section class="callout due"><div><div class="meta">Due for review</div><div class="callout-text">${due.map((d) => esc(d.title)).join(", ")}</div></div>
        <button class="${running ? "" : "primary"}" data-act="start" data-id="${due[0].id}">Review ${esc(due[0].title)}</button></section>` : ""}
      <section class="lessons">
        ${lessons.map((l) => `
          <article class="lesson">
            <header><h2>${esc(l.title)}</h2><span class="meta tabular">${l.drills.filter((d) => done.has(d.id)).length}/${l.drills.length}</span></header>
            <p class="blurb">${esc(l.blurb)}</p>
            <ul>${l.drills.map((d) => this.drillRow(d)).join("")}</ul>
          </article>`).join("")}
      </section>`;
  }

  private drillRow(d: Drill) {
    const r = this.lastResult(d.id);
    const status = !r ? "" : r.pass ? `<span class="status pass"><span class="dot"></span>passed in ${clock(r.seconds * 1000)}</span>` : `<span class="status miss"><span class="dot"></span>not yet</span>`;
    return `<li class="drill-row">
      <div>
        <div class="drill-title">${esc(d.title)}</div>
        <div class="meta">${tags(d)}<span>${levelLabel[d.level]}</span>${status}</div>
      </div>
      <button class="small" data-act="start" data-id="${d.id}">${r ? "Again" : "Start"}</button>
    </li>`;
  }

  private drillView() {
    const p = this.p;
    const d = this.engine.drill(p.drillId);
    if (!d) return `<p>Pick a drill.</p><button data-act="home">Back to drills</button>`;
    const head = `
      <div class="drill-head">
        <button class="link" data-act="home">${icon("arrowLeft")}All drills</button>
        <div class="meta">${tags(d)}<span>${levelLabel[d.level]}</span><span aria-hidden="true">·</span><span>${clock(d.targetSeconds * 1000)} target</span></div>
        <h1>${esc(d.title)}</h1>
      </div>`;
    if (p.phase === "setting-up") return `${head}<p class="busy">Setting up the machine…</p>`;
    if (p.phase === "done") return head + this.doneView(d);
    if (p.phase !== "running") return `${head}<button class="primary" data-act="start" data-id="${d.id}">Start</button>`;

    const cur = firstOpen(p.passed);
    const steps = d.steps
      .map((s, i) => {
        const state = p.passed[i] ? "passed" : i === cur ? "current" : "todo";
        const mark = state === "passed" ? icon("check") : "";
        const label = state === "passed" ? "Done" : state === "current" ? "Current step" : "Not started";
        const hints = p.hints.filter((h) => h.step === i).sort((a, b) => a.level - b.level);
        const failed = p.lastCheck?.results[i];
        const showFail = state === "current" && failed && !failed.pass && failed.output;
        return `<li class="step ${state}">
          <span class="state" role="img" aria-label="${label}">${mark}</span>
          <div>
            <div class="step-text">${inline(s.text)}</div>
            ${hints.map((h) => `<div class="hint ${h.level === 4 ? "answer" : ""}"><span class="hint-level">${h.level === 4 ? "Answer" : `Hint ${h.level}`}</span>${h.level >= 3 ? `<pre class="code">${esc(h.text)}</pre>` : inline(h.text)}</div>`).join("")}
            ${showFail ? `<details class="output"><summary>Check output</summary><pre>${esc(failed.output)}</pre></details>` : ""}
          </div>
        </li>`;
      })
      .join("");
    const shown = new Set(p.hints.filter((h) => h.step === cur).map((h) => h.level));
    const step = d.steps[cur];
    const hintBtn = (lvl: number, label: string) =>
      step && (lvl === 4 || step.hints[lvl - 1]) ? `<button class="small" data-act="hint" data-level="${lvl}" ${shown.has(lvl) || (lvl > 1 && lvl < 4 && !shown.has(lvl - 1)) ? "disabled" : ""}>${label}</button>` : "";
    const warnings = (p.lastCheck?.warnings ?? []).map((w) => `<div class="warning">${icon("alert")}<div>${inline(w)}</div></div>`).join("");
    const checked = p.lastCheck ? `<span class="checked">${p.passed.filter(Boolean).length}/${d.steps.length} steps · checked ${new Date(p.lastCheck.at).toLocaleTimeString()}</span>` : "";

    if (d.type === "recall") {
      return `${head}<div class="task">${md(d.task)}</div>
        ${p.answerShown ? `<div class="task answer">${md(d.answer)}</div>
          <div class="actions"><button class="primary" data-act="grade" data-got="1">I knew it</button><button data-act="grade" data-got="0">I missed it</button></div>`
        : `<div class="actions"><button class="primary" data-act="reveal">Show the answer</button></div>`}`;
    }
    return `${head}
      <div class="timer"><span class="figure"><span id="clock">${clock(elapsedMs(p))}</span> / ${clock(d.targetSeconds * 1000)}</span>
        <button class="link" data-act="pause">${p.pausedAt ? `${icon("play")}Resume clock` : `${icon("pause")}Pause clock`}</button></div>
      ${p.error ? `<div class="warning">${icon("alert")}<div>${esc(p.error)}</div></div>` : ""}
      <div class="task">${md(d.task)}</div>
      <ol class="steps">${steps}</ol>
      ${warnings}
      <div class="actions">
        <button class="primary" data-act="check" ${p.checking ? "disabled" : ""}>${p.checking ? "Checking…" : "Check"}</button>
        ${checked}
      </div>
      <div class="actions hints">
        <span>Stuck?</span>${hintBtn(1, "Hint 1: the idea")}${hintBtn(2, "Hint 2: where to look")}${hintBtn(3, "Hint 3: the pattern")}${hintBtn(4, "Show the answer")}
      </div>
      <div class="actions minor"><button class="link" data-act="focus-term">${icon("terminal")}Go to terminal</button><button class="link" data-act="giveup">Give up</button></div>`;
  }

  private doneView(d: Drill) {
    const r = this.lastResult(d.id);
    if (!r) return "";
    const why = r.pass
      ? `All ${r.steps} steps passed in ${clock(r.seconds * 1000)}${r.maxHint ? ` with hints up to level ${r.maxHint}` : " with no hints"}.`
      : r.answerShown
        ? "You looked at the answer, so this one counts as a miss. That is fine: it comes back tomorrow."
        : r.stepsPassed === r.steps
          ? `All steps passed, but in ${clock(r.seconds * 1000)}, over the ${clock(d.targetSeconds * 1000)} target. It comes back tomorrow.`
          : `${r.stepsPassed} of ${r.steps} steps passed. It comes back tomorrow.`;
    const review = this.p.reviews[d.id];
    const next = review ? ` Next review: ${new Date(review.dueAt).toLocaleDateString()}.` : "";
    const nextDrill = this.engine.drills[this.engine.drills.indexOf(d) + 1];
    return `<div class="result ${r.pass ? "pass" : "miss"}">
        <h2><span class="status ${r.pass ? "pass" : "miss"}"><span class="dot"></span></span>${r.pass ? "Passed" : "Not yet"}</h2>
        <p>${why}${next}</p>
      </div>
      <div class="task answer"><h3>One way to do it</h3>${md(d.answer)}</div>
      <div class="actions">
        ${nextDrill ? `<button class="primary" data-act="start" data-id="${nextDrill.id}">Next: ${esc(nextDrill.title)}</button>` : ""}
        <button data-act="start" data-id="${d.id}">Try again</button>
        <button data-act="home">All drills</button>
      </div>`;
  }
}
