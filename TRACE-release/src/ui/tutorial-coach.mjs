import { button, el } from "./dom.mjs";

const tab = mode => `.trace-tab[data-focus='${mode}']`;
const search = ".search-trigger";
const trace = ".trace-toggle";
const terms = ".reading .phrase";
const openLibrary = "[data-focus='library-open']";
const closeLibrary = "[data-focus='library-close']";
const evidence = id => `[data-evidence-id="${CSS.escape(id)}"]`;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const overlap = (x, y, w, h, rect) => Math.max(0, Math.min(x + w, rect.right) - Math.max(x, rect.left)) *
  Math.max(0, Math.min(y + h, rect.bottom) - Math.max(y, rect.top));

function targets(screen, { index, initial, newEvidence, phraseSelected, mode, searching }) {
  switch (index) {
    case 0: return { selectors: [evidence(initial)], side: "bottom" };
    case 1: return { selectors: searching || phraseSelected ? [search] : [terms], side: "bottom" };
    case 2: return { selectors: newEvidence.flatMap(id => [`[data-focus="result-${CSS.escape(id)}"]`, evidence(id)]), side: "bottom" };
    case 3: return {
      selectors: [screen.querySelector('[data-library="open"]') ? closeLibrary : openLibrary], side: "bottom",
    };
    case 4: return { selectors: [tab("verification")], side: "bottom" };
    case 5: return { selectors: [mode === "verification" ? ".report .inference" : tab("verification")], side: "right" };
    case 6: return mode === "verification" ?
      { selectors: [".slots"], secondary: ".database-files", side: "top" } :
      { selectors: [tab("verification")], side: "bottom" };
    case 7: return { selectors: [".submit"], avoid: ".slots", alwaysHighlight: true, side: "right" };
    case 8: return { selectors: [trace], secondary: ".trace-menu", below: ".trace-header" };
    default: return { selectors: [trace], side: "right" };
  }
}

export function tutorialCoach(navigate) {
  let screen, guide, status, previousButton, nextButton, marked, secondary, options, frame, position, fading;
  let revealPhrase = false, copyToFocus;
  function removeMarks() {
    marked?.removeAttribute("data-coach-anchor");
    secondary?.removeAttribute("data-coach-anchor");
    marked = secondary = null;
  }
  function schedule() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(place);
  }
  function locate(selector) {
    const target = selector && screen.querySelector(selector);
    if (!target || target.closest("[hidden], [inert]")) return null;
    const scroll = target.closest(".reading, .database-files, .statement-scroll");
    let rect = target.getBoundingClientRect();
    if (scroll) {
      const view = scroll.getBoundingClientRect();
      if (revealPhrase && selector === terms) {
        if (rect.bottom > view.bottom - 5) scroll.scrollTop += rect.bottom - view.bottom + 10;
        if (rect.top < view.top) scroll.scrollTop -= view.top - rect.top + 5;
        rect = target.getBoundingClientRect();
        revealPhrase = false;
      }
      rect = new DOMRect(Math.max(rect.left, view.left), Math.max(rect.top, view.top),
        Math.max(0, Math.min(rect.right, view.right) - Math.max(rect.left, view.left)),
        Math.max(0, Math.min(rect.bottom, view.bottom) - Math.max(rect.top, view.top)));
    }
    return rect.width > 1 && rect.height > 1 ? { target, rect } : null;
  }
  function place() {
    if (!options || !guide?.isConnected) return;
    if (screen.querySelector(".mode-transition")) { schedule(); return; }
    const hint = targets(screen, options);
    const anchor = hint.selectors.map(locate).find(Boolean);
    const other = locate(hint.secondary);
    const avoid = locate(hint.avoid);
    const below = locate(hint.below);
    removeMarks();
    if (anchor && (hint.alwaysHighlight || options.review || !options.ready) && !options.searching) {
      marked = anchor.target;
      marked.setAttribute("data-coach-anchor", "");
    }
    if (other && (options.review || options.index === 8 || !options.ready)) {
      secondary = other.target;
      secondary.setAttribute("data-coach-anchor", "");
    }

    const body = screen.getBoundingClientRect();
    const width = guide.offsetWidth;
    const height = guide.offsetHeight;
    const margin = 7;
    const left = Math.max(0, body.left) + margin;
    const right = Math.min(innerWidth, body.right) - width - margin;
    const top = Math.max(0, body.top) + margin;
    const bottom = Math.min(innerHeight, body.bottom) - height - margin;
    const zone = anchor?.rect;
    let side, x, y;
    if (!zone) {
      x = clamp(position?.x ?? body.left + 16, left, right);
      y = clamp(position?.y ?? body.top + 53, top, bottom);
    } else if (below) {
      x = clamp(other ? other.rect.right + 9 : zone.left, left, right);
      y = clamp(below.rect.bottom + 9, top, bottom);
      if (!other) {
        side = "bottom";
        guide.style.setProperty("--coach-arrow", `${clamp((zone.left + zone.right) / 2 - x, 11, width - 11)}px`);
      }
    } else {
      const cx = (zone.left + zone.right) / 2;
      const cy = (zone.top + zone.bottom) / 2;
      const gap = 9;
      const outer = avoid?.rect ?? zone;
      const sideY = avoid ? clamp(cy - height / 2, top, bottom) : cy - height / 2;
      const sides = {
        bottom: [cx - width / 2, Math.max(zone.bottom, outer.bottom) + gap],
        top: [cx - width / 2, Math.min(zone.top, outer.top) - height - gap],
        right: [Math.max(zone.right, outer.right) + gap, sideY],
        left: [Math.min(zone.left, outer.left) - width - gap, sideY],
      };
      const candidates = [hint.side, ...Object.keys(sides).filter(value => value !== hint.side)]
        .map(value => sides[value]);
      if (position) candidates.unshift([position.x, position.y]);
      const picks = candidates.map(([rawX, rawY], order) => {
        const x = clamp(rawX, left, right);
        const y = clamp(rawY, top, bottom);
        const collision = overlap(x, y, width, height, zone) * 50 +
          (other ? overlap(x, y, width, height, other.rect) * 8 : 0) +
          (avoid ? overlap(x, y, width, height, avoid.rect) * 50 : 0);
        return { x, y, score: collision + Math.abs(x - rawX) + Math.abs(y - rawY) + order * 22 };
      }).sort((a, b) => a.score - b.score);
      ({ x, y } = picks[0]);
      const arrowFitsX = cx >= x + 10 && cx <= x + width - 10;
      const arrowFitsY = cy >= y + 10 && cy <= y + height - 10;
      if (arrowFitsX && y >= zone.bottom && y - zone.bottom < 45) side = "bottom";
      if (arrowFitsX && y + height <= zone.top && zone.top - y - height < 45) side = "top";
      const reach = avoid ? 72 : 45;
      if (arrowFitsY && x >= zone.right && x - zone.right < reach) side = "right";
      if (arrowFitsY && x + width <= zone.left && zone.left - x - width < reach) side = "left";
      if (!side && hint.alwaysHighlight) {
        if (x >= zone.right) side = "right";
        else if (x + width <= zone.left) side = "left";
        else if (y + height <= zone.top) side = "top";
        else if (y >= zone.bottom) side = "bottom";
      }
      if (side) {
        const horizontal = side === "bottom" || side === "top";
        const arrow = horizontal ? clamp(cx - x, 11, width - 11) : clamp(cy - y, 11, height - 11);
        guide.style.setProperty("--coach-arrow", `${arrow}px`);
      }
    }
    position = { x, y };
    guide.style.left = `${x - body.left}px`;
    guide.style.top = `${y - body.top}px`;
    if (side) guide.dataset.side = side;
    else guide.removeAttribute("data-side");
    guide.removeAttribute("data-positioning");
    copyToFocus?.focus({ preventScroll: true });
    copyToFocus = null;
  }
  const resize = new ResizeObserver(schedule);
  addEventListener("resize", schedule);
  document.addEventListener("scroll", schedule, true);
  return {
    update(nextScreen, next) {
      if (!next) {
        hide(nextScreen === screen);
        return;
      }
      fading?.remove();
      const newGuide = nextScreen !== screen || next.index !== options?.index || !guide;
      const focusCopy = guide?.contains(document.activeElement);
      if (nextScreen !== screen) {
        hide();
        screen = nextScreen;
        resize.observe(screen);
      }
      options = next;
      if (newGuide) {
        guide?.remove();
        position = null;
        revealPhrase = next.index === 1 && !next.phraseSelected;
        const display = number => String(number).padStart(2, "0");
        const copy = el("p", { tabindex: "-1", class: "tutorial-copy" }, next.copy);
        status = el("span", { class: "tutorial-status", role: "status" });
        previousButton = button("上一条", () => navigate(-1), {
          class: "small-button ui-button", "data-focus": "tutorial-previous",
        });
        const last = next.index + 1 === next.total;
        nextButton = button(last ? "开始调查" : "下一条", () => navigate(1), {
          class: "small-button ui-button", "data-focus": last ? "tutorial-confirm" : "tutorial-next",
        });
        guide = el("aside", { class: "tutorial-guide coach-tip", "aria-label": "新手教学",
          "data-unit": next.index + 1, "data-positioning": "" },
        el("div", { class: "tutorial-meta" },
          el("span", { class: "tutorial-count" }, `${display(next.index + 1)} / ${display(next.total)}`), status),
        copy, el("div", { class: "tutorial-nav" }, previousButton, nextButton));
        screen.append(guide);
        copyToFocus = focusCopy ? copy : null;
      }
      previousButton.disabled = next.index === 0 || next.locked;
      nextButton.hidden = next.automatic;
      nextButton.disabled = !next.ready || next.locked;
      const text = next.review ? "回顾" :
        next.ready && !next.explanation && next.index + 1 < next.total ? "操作已完成" : "";
      if (status.textContent !== text) status.textContent = text;
      schedule();
    },
  };
  function hide(fade = false) {
    cancelAnimationFrame(frame);
    copyToFocus = null;
    resize.disconnect();
    removeMarks();
    if (fade && guide?.isConnected && !guide.hasAttribute("data-positioning") &&
      !matchMedia("(prefers-reduced-motion: reduce)").matches && guide.animate) {
      const outgoing = guide;
      fading = outgoing;
      outgoing.inert = true;
      const motion = outgoing.animate({ opacity: [getComputedStyle(outgoing).opacity, 0] },
        { duration: 95, easing: "ease-out", fill: "forwards" });
      const remove = () => {
        outgoing.remove();
        if (fading === outgoing) fading = null;
      };
      void motion.finished.then(remove, remove);
    } else {
      guide?.remove();
    }
    screen = guide = options = position = null;
  }
}
