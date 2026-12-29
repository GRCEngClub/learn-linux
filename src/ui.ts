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
import { drillTooltips } from "./tooltips.ts";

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
const gradedUnit = (d: Drill) => d.steps.some(s => s.walkthrough) ? "checkpoint" : "step";

// Lucide line icons (lucide.dev, ISC), inlined so the page makes no CDN requests.
const ICONS = {
  arrowLeft: '<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>',
  arrowRight: '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  terminal: '<path d="M12 19h8"/><path d="m4 17 6-6-6-6"/>',
  pause: '<rect x="14" y="3" width="5" height="18" rx="1"/><rect x="5" y="3" width="5" height="18" rx="1"/>',
  play: '<path d="M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z"/>',
  copy: '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
} as const;
const icon = (name: keyof typeof ICONS) => `<svg class="icon-svg" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;
const tags = (d: Drill) => d.controls.map((c) => `<span class="tag">${esc(c)}</span>`).join("");
const terminalKeys: Record<string, string> = { escape: "\x1b", tab: "\t", interrupt: "\x03", enter: "\r", pipe: "|", redirect: ">", tilde: "~" };

export class UI {
  private engine: Engine;
  private vm: KernelHandle;
  private p!: Progress;
  private view: "home" | "drill" = "home";
  private catalogScrollTop = 0;
  private startingDrill = false;
  private catalogQuery = "";
  private catalogLevel = "";
  private main = document.getElementById("main")!;
  private tooltips = drillTooltips(this.main);
  private termHost = document.getElementById("terminal")!;
  private terminalSize = document.querySelector<HTMLSelectElement>("#terminal-text-size")!;
  private instructionsButton = document.getElementById("show-instructions")!;
  private terminalButton = document.getElementById("show-terminal")!;
  private toast = document.getElementById("toast")!;
  private term?: Terminal;
  private fit?: FitAddon;
  private terminalReady?: Promise<void>;

  constructor(engine: Engine, vm: KernelHandle) {
    this.engine = engine;
    this.vm = vm;
    const sizeKey = "learn-linux.terminal-font-size";
    const saved = localStorage.getItem(sizeKey);
    if (saved && Array.from(this.terminalSize.options).some(option => option.value === saved)) {
      this.terminalSize.value = saved;
    }
    this.terminalSize.addEventListener("change", () => {
      localStorage.setItem(sizeKey, this.terminalSize.value);
      if (this.term) {
        this.term.options.fontSize = Number(this.terminalSize.value);
        if (this.termHost.offsetParent) this.fit?.fit();
      }
    });
    const settings = document.querySelector<HTMLDetailsElement>(".menu")!;
    document.addEventListener("pointerdown", (event) => {
      if (settings.open && event.target instanceof Node && !settings.contains(event.target)) settings.open = false;
    });
    settings.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && settings.open) {
        settings.open = false;
        settings.querySelector("summary")?.focus();
      }
    });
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
    this.main.addEventListener("input", (e) => {
      if (!(e.target instanceof HTMLInputElement) || e.target.id !== "catalog-query") return;
      this.catalogQuery = e.target.value;
      this.drawCatalogResults();
    });
    this.main.addEventListener("change", (e) => {
      if (!(e.target instanceof HTMLSelectElement) || e.target.id !== "catalog-level") return;
      this.catalogLevel = e.target.value;
      this.drawCatalogResults();
    });
    const brand = document.querySelector<HTMLAnchorElement>(".brand")!;
    brand.href = location.href;
    brand.addEventListener("click", (event) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      this.showView("home");
    });
    this.instructionsButton.addEventListener("click", () => {
      this.term?.blur();
      this.setPanel("instructions");
    });
    this.terminalButton.addEventListener("click", () => this.focusTerminal());
    const viewport = window.visualViewport;
    // iOS can show the keyboard without changing layout-height media queries.
    const resize = () => {
      if (viewport && viewport.scale !== 1) return;
      const height = viewport?.height ?? window.innerHeight;
      document.body.style.setProperty("--visible-height", `${height}px`);
      document.body.classList.toggle("short-viewport", height <= 440);
    };
    (viewport ?? window).addEventListener("resize", resize);
    resize();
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

  async saveForSwitch(): Promise<boolean> {
    if (this.p.phase === "setting-up" || this.p.checking) {
      this.say("Switch distributions once the drill has finished setting up or checking.");
      return false;
    }
    if (!await this.flushDisk()) return false;
    await this.engine.suspend();
    return true;
  }

  private async flushDisk(): Promise<boolean> {
    // A committed progress document can survive reload before Linux has written its dirty pages.
    if (!await this.vm.sync().catch(() => false)) {
      this.say("Disk save is still unconfirmed. Keep this tab open and check again before reloading.");
      return false;
    }
    return true;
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
      fontSize: Number(this.terminalSize.value),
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
    this.tooltips.close();
    document.body.dataset.panel = panel;
    this.instructionsButton.setAttribute("aria-pressed", String(panel === "instructions"));
    this.terminalButton.setAttribute("aria-pressed", String(panel === "terminal"));
  }

  private focusTerminal() {
    this.setPanel("terminal");
    this.fit?.fit();
    this.term?.focus();
  }

  private showView(view: "home" | "drill") {
    const wasHome = this.view === "home";
    if (wasHome) this.catalogScrollTop = view === "home" ? 0 : this.main.scrollTop;
    this.view = view;
    this.setPanel("instructions");
    this.draw();
    this.main.scrollTop = view === "home" ? this.catalogScrollTop : 0;
    if (view === "home" && !wasHome && this.p.drillId) {
      const row = this.main.querySelector<HTMLButtonElement>(`.drill-row [data-id="${CSS.escape(this.p.drillId)}"]`);
      if (row) {
        row.focus({ preventScroll: true });
        return;
      }
    }
    const heading = this.main.querySelector("h1");
    if (heading) {
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
    }
  }

  private async startDrill(drill: Drill, restart: boolean) {
    if (this.startingDrill) return;
    const active = this.p.phase === "running" || this.p.phase === "setting-up";
    if (active && drill.id === this.p.drillId && !restart) {
      this.showView("drill");
      return;
    }
    if (this.p.phase === "setting-up" || this.p.checking) {
      this.say("Wait for the current drill to finish setting up or checking.");
      return;
    }
    if (active) {
      const current = this.engine.drill(this.p.drillId);
      const question = restart ? `Restart “${drill.title}”?` : `Leave “${current?.title}” and start “${drill.title}”?`;
      if (!window.confirm(`${question} The current attempt will be discarded.`)) return;
    }
    this.startingDrill = true;
    try {
      await this.ensureTerminal();
      if (this.view === "home") this.catalogScrollTop = this.main.scrollTop;
      this.view = "drill";
      this.setPanel("instructions");
      await this.engine.start(drill);
      this.main.scrollTop = 0;
      if (!this.terminalButton.offsetParent) this.term?.focus();
    } catch (error) {
      this.say(`Could not start the drill. ${error instanceof Error ? error.message : error}`);
    } finally {
      this.startingDrill = false;
    }
  }

  private async onClick(e: Event) {
    const el = (e.target as HTMLElement).closest<HTMLElement>("[data-act]");
    if (!el || el.hasAttribute("disabled")) return;
    const { act, id, level } = el.dataset;
    const drill = id ? this.engine.drill(id) : undefined;
    switch (act) {
      case "start":
      case "restart":
        if (drill) await this.startDrill(drill, act === "restart");
        break;
      case "home":
      case "continue":
        this.showView(act === "home" ? "home" : "drill");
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
        if (window.confirm("End this attempt and record it as a missed drill?")) await this.engine.giveUp();
        break;
      case "reveal":
        await this.engine.reveal();
        break;
      case "grade":
        await this.engine.grade(el.dataset.got === "1");
        break;
      case "clear-filters": {
        this.catalogQuery = "";
        this.catalogLevel = "";
        const query = this.main.querySelector<HTMLInputElement>("#catalog-query")!;
        query.value = "";
        this.main.querySelector<HTMLSelectElement>("#catalog-level")!.value = "";
        query.focus();
        this.drawCatalogResults();
        break;
      }
      case "focus-term":
        this.focusTerminal();
        break;
      case "copy-agent-prompt": {
        const prompt = drill?.agent?.prompt;
        if (!prompt) break;
        try {
          await navigator.clipboard.writeText(prompt);
          this.say("Copied agent prompt to clipboard.");
        } catch {
          this.say("Could not access clipboard. Select and copy the prompt directly.");
        }
        break;
      }
    }
  }

  private tick() {
    const t = document.getElementById("clock");
    if (t && this.p.phase === "running") t.textContent = clock(elapsedMs(this.p));
  }

  // ─── views ─────────────────────────────────────────────────────────────

  private draw() {
    this.tooltips.close();
    document.body.dataset.view = this.view;
    if (this.view === "home") this.drawCatalog();
    else this.drawDrill();
    if (this.termHost.offsetParent) this.fit?.fit();
  }

  private drawDrill() {
    const previous = this.main.querySelector<HTMLElement>(".walkthrough")?.dataset.step;
    const active = document.activeElement;
    const button = active instanceof HTMLButtonElement && this.main.contains(active) ? active : null;
    const priorAction = button?.dataset.act ??
      (active instanceof HTMLElement && this.main.contains(active) ? active.dataset.drillFocus : undefined);
    this.main.innerHTML = this.drillView();
    this.tooltips.annotate();
    // Check is below the instructions. Start the new walkthrough at its heading.
    const guide = this.main.querySelector<HTMLElement>(".walkthrough");
    if (guide && previous !== undefined && guide.dataset.step !== previous) {
      const heading = this.main.querySelector<HTMLElement>(".step-position")!;
      heading.focus({ preventScroll: true });
      heading.scrollIntoView({ block: "start" });
      return;
    }
    if (!priorAction) return;

    // Progress commits replace the panel. Keep the keyboard at the action the learner just used.
    const action = CSS.escape(priorAction);
    const next = this.main.querySelector<HTMLButtonElement>(`button[data-act="${action}"]:not(:disabled)`);
    if (next && !next.closest("details:not([open])")) {
      next.focus({ preventScroll: true });
    } else {
      const target = this.main.querySelector<HTMLElement>(".result h2, .step.current") ?? this.main.querySelector("h1");
      if (target) {
        target.tabIndex = -1;
        target.dataset.drillFocus = priorAction;
        target.focus({ preventScroll: true });
      }
    }
  }

  private lastResult(id: string) {
    const rs = this.p.results.filter((r) => r.drillId === id);
    return rs.length ? rs[rs.length - 1] : undefined;
  }

  private drawCatalog() {
    // Keep native controls mounted while progress updates, including while typing on mobile.
    if (!this.main.querySelector("#catalog-query")) {
      this.main.innerHTML = `
        <div id="catalog-summary"></div>
        <div class="catalog-filters" role="search" aria-label="Drill catalog">
          <label>Search drills<input type="search" id="catalog-query" placeholder="Title, lesson or control ID"
            autocomplete="off" aria-controls="catalog-results"></label>
          <label>Difficulty<select id="catalog-level" aria-controls="catalog-results">
            <option value="">All levels</option>
            <option value="beginner">Beginner</option>
            <option value="practitioner">Practitioner</option>
          </select></label>
        </div>
        <div class="catalog-feedback"><span id="catalog-count" role="status"></span>
          <button class="link" data-act="clear-filters" hidden>Clear filters</button></div>
        <section class="lessons" id="catalog-results" aria-label="Lessons"></section>`;
      this.main.querySelector<HTMLInputElement>("#catalog-query")!.value = this.catalogQuery;
      this.main.querySelector<HTMLSelectElement>("#catalog-level")!.value = this.catalogLevel;
    }
    this.main.querySelector("#catalog-summary")!.innerHTML = this.catalogSummary();
    this.drawCatalogResults();
  }

  private catalogSummary() {
    const due = this.engine.dueReviews(this.p);
    const running = this.p.phase === "running" ? this.engine.drill(this.p.drillId) : undefined;
    const done = new Set(this.p.results.filter((r) => r.pass).map((r) => r.drillId));
    const total = this.engine.drills.length;
    return `
      <section class="intro">
        <div>
          <h1>Linux practice drills</h1>
          <p>Collect audit evidence in a Linux terminal. Choose a drill, work through its steps, then select <strong>Check</strong> to test your work.</p>
        </div>
        <div class="progress">
          <div class="progress-figure"><b>${done.size}</b><span>of ${total} drills passed</span></div>
          <div class="bar" role="progressbar" aria-label="Drills passed" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${done.size}"><i style="width:${total ? (done.size / total) * 100 : 0}%"></i></div>
        </div>
      </section>
      ${running ? `<section class="callout"><div><div class="meta">In progress</div><div class="callout-text">${esc(running.title)}</div></div>
        <button class="primary" data-act="continue">Continue ${icon("arrowRight")}</button></section>` : ""}
      ${due.length ? `<section class="callout due"><div><div class="meta">Due for review</div><div class="callout-text">${due.map((d) => esc(d.title)).join(", ")}</div></div>
        <button class="${running ? "" : "primary"}" data-act="start" data-id="${due[0].id}">Review ${esc(due[0].title)}</button></section>` : ""}`;
  }

  private drawCatalogResults() {
    const terms = this.catalogQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const drills = this.engine.drills.filter((drill) => {
      const lesson = LESSONS[drill.lesson];
      const text = [drill.title, lesson.title, lesson.blurb, ...drill.controls].join(" ").toLowerCase();
      return (!this.catalogLevel || this.catalogLevel === drill.level) && terms.every(term => text.includes(term));
    });
    const count = this.main.querySelector("#catalog-count")!;
    const filtered = !!(terms.length || this.catalogLevel);
    const total = this.engine.drills.length;
    const matches = filtered ? `${drills.length} of ${total}` : String(total);
    count.textContent = drills.length ? `${matches} ${total === 1 ? "drill" : "drills"}` : "No matching drills";
    this.main.querySelector<HTMLButtonElement>('[data-act="clear-filters"]')!.hidden = !this.catalogQuery && !this.catalogLevel;

    const done = new Set(this.p.results.filter(r => r.pass).map(r => r.drillId));
    const lessons = (Object.keys(LESSONS) as (keyof typeof LESSONS)[]).map(key => {
      const matching = drills.filter(d => d.lesson === key);
      if (!matching.length) return "";
      const lesson = LESSONS[key];
      const all = this.engine.drills.filter(d => d.lesson === key);
      const passed = all.filter(d => done.has(d.id)).length;
      return `
        <article class="lesson">
          <header><h2>${esc(lesson.title)}</h2><span class="meta tabular" aria-label="${passed} of ${all.length} drills passed">${passed}/${all.length}</span></header>
          <p class="blurb">${esc(lesson.blurb)}</p>
          <ul>${matching.map(d => this.drillRow(d)).join("")}</ul>
        </article>`;
    });
    this.main.querySelector("#catalog-results")!.innerHTML = lessons.join("");
  }

  private drillRow(d: Drill) {
    const active = this.p.drillId === d.id && (this.p.phase === "running" || this.p.phase === "setting-up");
    const r = this.lastResult(d.id);
    const action = active ? "Continue" : r ? "Again" : "Start";
    const status = !r ? "" : r.pass ? `<span class="status pass"><span class="dot"></span>passed in ${clock(r.seconds * 1000)}</span>` : `<span class="status miss"><span class="dot"></span>not yet</span>`;
    return `<li class="drill-row">
      <div>
        <div class="drill-title">${esc(d.title)}</div>
        <div class="meta">${tags(d)}<span>${levelLabel[d.level]}</span>${status}</div>
      </div>
      <button class="small" data-act="start" data-id="${d.id}" aria-label="${action} ${esc(d.title)}">${action}</button>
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

    if (d.type === "recall") {
      return `${head}<div class="task">${md(d.task)}</div>
        ${p.answerShown ? `<div class="task answer">${md(d.answer)}</div>
          <div class="actions"><button class="primary" data-act="grade" data-got="1">I knew it</button><button data-act="grade" data-got="0">I missed it</button></div>`
        : `<div class="actions"><button class="primary" data-act="reveal">Show the answer</button></div>`}`;
    }
    const cur = firstOpen(p.passed);
    const unit = gradedUnit(d);
    const complete = cur === d.steps.length;
    const steps = d.steps.map((s, i) => {
      const state = p.passed[i] ? "passed" : i === cur ? "current" : "todo";
      const current = state === "current";
      const label = state === "passed" ? "Done" : current ? `Current ${unit}` : `Upcoming ${unit}`;
      const hints = p.hints.filter((h) => h.step === i).sort((a, b) => a.level - b.level);
      const shown = new Set(hints.map((h) => h.level));
      const nextHint = [1, 2, 3].find(level => s.hints[level - 1] && !shown.has(level));
      const canShowAnswer = !shown.has(4) && Boolean(s.answer || d.answer);
      const check = p.lastCheck?.results[i];
      const needsWork = current && check && !check.pass;
      return `<li class="step ${state}" ${current ? 'aria-current="step"' : ""}>
        <span class="state" role="img" aria-label="${label}">${state === "passed" ? icon("check") : ""}</span>
        <div>
          ${current ? `<h2 class="step-position" tabindex="-1">${unit === "checkpoint" ? "Checkpoint" : "Step"} ${i + 1} of ${d.steps.length}</h2>` : ""}
          <div class="step-text">${inline(s.text)}</div>
          ${current && s.walkthrough ? `<ol class="walkthrough" data-step="${i}" aria-label="Verification steps">
            ${s.walkthrough.map(part => `<li>${md(part)}</li>`).join("")}
          </ol>` : ""}
          ${needsWork ? `<div class="step-feedback">${check.output
            ? `<details class="output"><summary>Check failed · View output</summary><pre>${esc(check.output)}</pre></details>`
            : "Check failed. Review the requirements, update your work in the terminal, and check again."}</div>` : ""}
          ${hints.map((h) => `<div class="hint ${h.level === 4 ? "answer" : ""}"><span class="hint-level">${h.level === 4 ? "Answer" : `Hint ${h.level}`}</span>${h.level >= 3 ? `<pre class="code">${esc(h.text)}</pre>` : inline(h.text)}</div>`).join("")}
          ${current && (nextHint || canShowAnswer) ? `<div class="step-help">
            ${nextHint ? `<button class="small" data-act="hint" data-level="${nextHint}">Show hint ${nextHint}</button>` : ""}
            ${canShowAnswer ? `<details class="step-solution"><summary>Answer</summary>
              <p>Revealing an answer counts this attempt as a miss.</p>
              <button class="small" data-act="hint" data-level="4">Show answer</button></details>` : ""}
          </div>` : ""}
        </div>
      </li>`;
    }).join("");
    const warnings = (p.lastCheck?.warnings ?? []).map((w) => `<div class="warning">${icon("alert")}<div>${inline(w)}</div></div>`).join("");
    const checked = p.lastCheck ? `<span class="checked" role="status">${p.passed.filter(Boolean).length}/${d.steps.length} ${unit}s passed · checked ${new Date(p.lastCheck.at).toLocaleTimeString()}</span>` : "";

    return `${head}
      <div class="timer"><span class="figure"><span id="clock">${clock(elapsedMs(p))}</span> / ${clock(d.targetSeconds * 1000)}</span>
        <button class="link" data-act="pause">${p.pausedAt ? `${icon("play")}Resume clock` : `${icon("pause")}Pause clock`}</button></div>
      ${p.error ? `<div class="warning">${icon("alert")}<div>${esc(p.error)}</div></div>` : ""}
      <div class="task">${md(d.task)}</div>
      <ol class="steps" aria-label="Drill ${unit}s">${steps}</ol>
      ${warnings}
      <div class="actions">
        <button class="primary" data-act="check" ${p.checking || complete ? "disabled" : ""}>${complete ? "Finishing…" : p.checking ? "Checking…" : "Check"}</button>
        ${checked}
      </div>
      ${this.agentGuideView(d, false)}
      <div class="actions minor"><button class="link" data-act="focus-term">${icon("terminal")}Go to terminal</button><button class="link" data-act="restart" data-id="${esc(d.id)}">Restart drill</button><button class="link" data-act="giveup">Give up</button></div>`;
  }

  private agentGuideView(d: Drill, expanded: boolean) {
    if (!d.agent) return "";
    const body = `
      <div class="agent-guide-head">
        <p class="agent-guide-sub">${expanded
          ? "Adapt this prompt for your own hosts, then check the agent’s receipts yourself."
          : "Work through the drill by hand first. At work, give an AI agent scoped constraints like these and verify its raw output."}</p>
        <button class="small" type="button" data-act="copy-agent-prompt" data-id="${esc(d.id)}">${icon("copy")}Copy prompt</button>
      </div>
      <pre class="agent-prompt">${esc(d.agent.prompt)}</pre>
      <h4>Verify the agent’s receipts</h4>
      <ul class="agent-verify">${d.agent.verify.map((item) => `<li>${inline(item)}</li>`).join("")}</ul>`;
    if (expanded) {
      return `<section class="agent-guide agent-guide-card" aria-label="Working with an AI agent">
        <h3>On the job: prompting &amp; verifying an AI agent</h3>${body}
      </section>`;
    }
    return `<details class="agent-guide">
      <summary>On the job: how to prompt &amp; verify an AI agent</summary>
      <div class="agent-guide-body">${body}</div>
    </details>`;
  }

  private doneView(d: Drill) {
    const r = this.lastResult(d.id);
    if (!r) return "";
    const units = gradedUnit(d) + "s";
    const why = r.pass
      ? `All ${r.steps} ${units} passed in ${clock(r.seconds * 1000)}${r.maxHint ? ` with hints up to level ${r.maxHint}` : " with no hints"}.`
      : r.answerShown
        ? "You looked at the answer, so this one counts as a miss. That is fine: it comes back tomorrow."
        : r.stepsPassed === r.steps
          ? `All ${units} passed, but in ${clock(r.seconds * 1000)}, over the ${clock(d.targetSeconds * 1000)} target. It comes back tomorrow.`
          : `${r.stepsPassed} of ${r.steps} ${units} passed. It comes back tomorrow.`;
    const review = this.p.reviews[d.id];
    const next = review ? ` Next review: ${new Date(review.dueAt).toLocaleDateString()}.` : "";
    const nextDrill = this.engine.drills[this.engine.drills.indexOf(d) + 1];
    return `<div class="result ${r.pass ? "pass" : "miss"}">
        <h2><span class="status ${r.pass ? "pass" : "miss"}"><span class="dot"></span></span>${r.pass ? "Passed" : "Not yet"}</h2>
        <p>${why}${next}</p>
      </div>
      <div class="task answer"><h3>One way to do it</h3>${md(d.answer)}</div>
      ${this.agentGuideView(d, true)}
      <div class="actions">
        ${nextDrill ? `<button class="primary" data-act="start" data-id="${nextDrill.id}">Next: ${esc(nextDrill.title)}</button>` : ""}
        <button data-act="start" data-id="${d.id}">Try again</button>
        <button data-act="home">All drills</button>
      </div>`;
  }
}
