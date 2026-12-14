import { button, el } from "./dom.mjs";
import { createCelebration } from "./mission-confetti.mjs";

const duration = 2500;
const timing = { veil: 300, number: 300, title: 600, burst: 900, fade: 1730, button: 2200, end: duration };
const ramp = (time, start, span) => Math.min(1, Math.max(0, (time - start) / span));
const easeOut = value => 1 - (1 - value) ** 3;
const active = new WeakMap();

export function missionComplete(number, nextLabel, actions) {
  const heading = el("h1", { class: "mission-word" }, "COMPLETE");
  const next = button(nextLabel, () => {
    if (next.disabled) return;
    next.disabled = true;
    actions.act({ type: "advance" });
  }, { class: "ui-button mission-next", "data-focus": "case-complete", disabled: true });
  const settings = button("设置", () => actions.openPanel("settings"),
    { class: "ui-button mission-settings", "data-focus": "mission-settings", hidden: true });
  const stack = el("div", { class: "mission-stack" },
    el("p", { class: "mission-number" }, "MISSION " + String(number).padStart(2, "0")), heading, next);
  const view = el("div", { class: "mission-overlay", "data-state": "waiting" },
    el("div", { class: "mission-veil", "aria-hidden": "true" }), stack, settings);

  function staticFrame(focus) {
    view.removeAttribute("style");
    view.dataset.state = "ready";
    next.disabled = false;
    settings.hidden = false;
    if (focus && view.isConnected && !view.closest("[inert]") && !document.querySelector("dialog[open]")) {
      next.focus({ preventScroll: true });
    }
  }

  function show(screen, motion, animate) {
    if (!animate || motion.matches) {
      staticFrame(animate);
      return;
    }
    const celebration = createCelebration(view, stack, heading, timing);
    view.dataset.state = "playing";
    const started = performance.now();
    let frame;

    function dispose() {
      cancelAnimationFrame(frame);
      motion.removeEventListener("change", onMotion);
      window.removeEventListener("pagehide", onPageHide);
      celebration.dispose();
      active.delete(screen);
    }
    function finish(focus = false) {
      dispose();
      staticFrame(focus);
    }
    function onMotion() { if (motion.matches) finish(true); }
    function onPageHide() { finish(); }
    function step(now) {
      if (!screen.isConnected) {
        dispose();
        return;
      }
      const elapsed = now - started;
      if (elapsed >= duration) {
        finish(true);
        return;
      }
      const arrival = elapsed - timing.title;
      const scale = arrival < 145 ? .94 + .095 * easeOut(ramp(arrival, 0, 145)) :
        1.035 - .035 * easeOut(ramp(arrival, 145, 210));
      view.style.setProperty("--mission-opacity", easeOut(ramp(elapsed, 0, timing.veil)));
      view.style.setProperty("--mission-label", ramp(elapsed, timing.number, 170));
      view.style.setProperty("--mission-title", ramp(elapsed, timing.title, 132));
      view.style.setProperty("--mission-scale", scale);
      view.style.setProperty("--mission-link", ramp(elapsed, timing.button, duration - timing.button));
      celebration.draw(elapsed);
      frame = requestAnimationFrame(step);
    }

    active.set(screen, dispose);
    motion.addEventListener("change", onMotion);
    window.addEventListener("pagehide", onPageHide);
    frame = requestAnimationFrame(step);
  }

  return { view, show };
}

export function stopMissionComplete(screen) {
  active.get(screen)?.();
}
