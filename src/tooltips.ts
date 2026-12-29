import { codeTerms, proseTerms } from "./glossary.ts";

type Tip = { term: HTMLElement; box: HTMLElement };

// Keep the definition in the instructions pane, even for wrapped terms near an
// edge. A fixed box doesn't push the instructions around or resize the terminal.
function place(panel: HTMLElement, { term, box }: Tip) {
  const pane = panel.getBoundingClientRect();
  const anchor = term.getBoundingClientRect();
  const viewport = window.visualViewport;
  const left = Math.max(pane.left, viewport?.offsetLeft ?? 0) + 10;
  const right = Math.min(pane.right, viewport ? viewport.offsetLeft + viewport.width : innerWidth) - 10;
  const top = Math.max(pane.top, viewport?.offsetTop ?? 0) + 6;
  const bottom = Math.min(pane.bottom, viewport ? viewport.offsetTop + viewport.height : innerHeight) - 6;
  if (anchor.bottom < top || anchor.top > bottom || right <= left || bottom <= top) return false;
  const above = anchor.top - top - 7;
  const below = bottom - anchor.bottom - 7;
  box.style.maxWidth = `${right - left}px`;
  box.style.maxHeight = `${Math.max(above, below)}px`;
  const x = anchor.left + (anchor.width - box.offsetWidth) / 2;
  const y = below >= box.offsetHeight ? anchor.bottom + 7 : anchor.top - box.offsetHeight - 7;
  box.style.left = `${Math.max(left, Math.min(x, right - box.offsetWidth))}px`;
  box.style.top = `${Math.max(top, y)}px`;
  return true;
}

export function drillTooltips(panel: HTMLElement) {
  let active: Tip | undefined;
  let pinned = false;
  let timer: number | undefined;

  function close() {
    window.clearTimeout(timer);
    if (!active) return;
    active.box.hidden = true;
    active.term.classList.remove("explaining");
    active = undefined;
    pinned = false;
  }

  function reposition() {
    if (active && !place(panel, active)) close();
  }

  function show(tip: Tip) {
    window.clearTimeout(timer);
    if (active === tip) return;
    close();
    active = tip;
    tip.term.classList.add("explaining");
    tip.box.hidden = false;
    // Let keyboard focus scroll a previously off-screen term into view first.
    requestAnimationFrame(reposition);
  }

  function leave() {
    // Allow the pointer to cross the gap between the word and its definition.
    if (!pinned && active?.term !== document.activeElement) timer = window.setTimeout(close, 180);
  }

  // Pressing a definition can blur its term without focusing anything else.
  // Dismiss when the pointer or focus actually moves outside the pair.
  function dismissOutside({ target }: Event) {
    if (active && target instanceof Node && !active.term.contains(target) && !active.box.contains(target)) close();
  }

  panel.addEventListener("scroll", reposition);
  window.addEventListener("resize", reposition);
  window.addEventListener("blur", close);
  window.visualViewport?.addEventListener("resize", reposition);
  window.visualViewport?.addEventListener("scroll", reposition);
  // xterm consumes keystrokes while the shell has focus. Observe Escape on
  // the way in so it can also dismiss a hovered definition.
  document.addEventListener("keydown", e => { if (e.key === "Escape") close(); }, true);
  document.addEventListener("pointerdown", dismissOutside);
  document.addEventListener("focusin", dismissOutside);

  function trigger(name: string, meaning: string, index: number) {
    // A real inline span can wrap and be selected as part of a shell command.
    // Put the description outside the command so copying never includes it.
    const term = document.createElement("span");
    const box = document.createElement("span");
    const tip = { term, box };
    box.id = `definition-${index}`;
    box.className = "definition";
    box.setAttribute("role", "tooltip");
    box.textContent = meaning;
    box.hidden = true;
    panel.append(box);
    term.className = "glossary-term";
    term.tabIndex = 0;
    term.setAttribute("role", "button");
    term.setAttribute("aria-describedby", box.id);
    term.textContent = name;

    term.addEventListener("pointerenter", e => {
      // Tabbing scrolls other words under a stationary mouse pointer.
      if (e.pointerType === "mouse" && !e.buttons && !pinned && active?.term !== document.activeElement) show(tip);
    });
    term.addEventListener("pointerleave", leave);
    box.addEventListener("pointerenter", () => window.clearTimeout(timer));
    box.addEventListener("pointerdown", () => {
      // Keep native text selection and touch scrolling working across pointerleave.
      window.clearTimeout(timer);
      pinned = true;
    });
    box.addEventListener("pointerleave", leave);
    term.addEventListener("focus", () => show(tip));
    term.addEventListener("click", () => {
      if (active === tip && pinned) return close();
      show(tip);
      pinned = true;
    });
    term.addEventListener("keydown", e => {
      if (e.key !== "Enter" && e.key !== " ") return;
      e.preventDefault();
      if (!e.repeat) term.click();
    });
    return term;
  }

  // Run once on freshly rendered lesson text, in reading order. Never scan
  // the terminal, check output, hidden answers or arbitrary HTML.
  function annotate() {
    const seen = new Set<string>();
    for (const section of panel.querySelectorAll(".task, .step-text, .hint, .walkthrough, .agent-verify")) {
      const walker = document.createTreeWalker(section, NodeFilter.SHOW_TEXT);
      const nodes: Text[] = [];
      while (walker.nextNode()) nodes.push(walker.currentNode as Text);
      for (const node of nodes) {
        const find = node.parentElement!.closest("code, pre") ? codeTerms : proseTerms;
        const parts = [];
        let start = 0;
        for (const { at, name, meaning } of find(node.data)) {
          if (seen.has(meaning)) continue;
          seen.add(meaning);
          parts.push(node.data.slice(start, at), trigger(name, meaning, seen.size));
          start = at + name.length;
        }
        if (start) node.replaceWith(...parts, node.data.slice(start));
      }
    }
  }

  return { close, annotate };
}
