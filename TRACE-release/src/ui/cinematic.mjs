import { storyNode, storySeen } from "../story.mjs";
import { closeControl } from "./components.mjs";
import { button, el } from "./dom.mjs";
import { missionComplete } from "./mission-complete.mjs";
import { createStoryMonitor, nextChapter, setTraceSpeaking, settleStoryMonitor, showStoryMonitor, stationLabel } from "./story-monitor.mjs";

const station = [...stationLabel, "2026 · 迈阿密峰会前夕"];
const stationImage = "./assets/observation-station.png";
const typingTimers = new WeakMap();

function stopTyping(screen) {
  clearTimeout(typingTimers.get(screen));
  typingTimers.delete(screen);
}

export function stopCinematic(screen) {
  if (!screen) return;
  stopTyping(screen);
  const monitor = screen.querySelector(".story-monitor");
  if (monitor) {
    setTraceSpeaking(monitor, false);
    settleStoryMonitor(monitor);
  }
}

function backdrop(data, chapter, background, screen, progress, monitorOptions) {
  return el("div", { class: "cinematic-backdrop", "data-background": background },
    el("img", { class: "cinematic-background", src: stationImage, alt: "", draggable: "false" }),
    createStoryMonitor(data, chapter, screen, progress, monitorOptions));
}

function animationMilliseconds(element, property) {
  return Number.parseFloat(getComputedStyle(element).getPropertyValue(property));
}

export function titleScene(chapter, actions, reduced) {
  const { label, name, context } = chapter.cinematic.title;
  const duration = 3660;
  const screen = el("section", { class: "case-title-scene", "aria-label": "案件标题",
    style: `--case-title-duration: ${duration}ms` },
    button([el("span", { class: "case-title-number" }, label),
      el("span", { class: "case-name", role: "heading", "aria-level": 1 }, name), el("small", {}, context)],
      () => actions.act({ type: "advance" }), { class: "case-title-card", "data-focus": "case-title", "aria-label": label + " " + name + "，继续" }));
  window.setTimeout(() => {
    if (screen.isConnected) actions.act({ type: "advance" });
  }, reduced ? 1000 : duration);
  return screen;
}

export function caseComplete(data, chapter, state, actions, previous, motion) {
  const existingBackdrop = previous?.querySelector(".cinematic-backdrop");
  if (previous) stopTyping(previous);
  const target = chapter.cinematic.completion?.screen;
  const after = chapter.cinematic.after;
  const lastSeen = state.storyHistory?.findLast(entry => entry.chapterId === chapter.id && entry.part === "after");
  const lastNode = after?.nodes.find(node => node.id === (lastSeen?.nodeId ?? after.entry));
  const scene = existingBackdrop ?? backdrop(data, chapter, lastNode?.background ?? "observation-station",
    target ?? lastNode?.screen ?? "station", state.progress);
  const number = data.pack.chapters.filter(entry => entry.kind === "case").indexOf(chapter) + 1;
  const label = nextChapter(data, chapter)?.kind === "case" ? "进入下一案" : "继续剧情";
  const mission = missionComplete(number, label, actions);
  const screen = el("section", { class: "cinematic case-complete-scene", "aria-label": "案件完成" }, scene, mission.view);
  if (!existingBackdrop) mission.show(screen, motion, false);
  else queueMicrotask(async () => {
    if (!screen.isConnected) return;
    const monitorReady = target
      ? showStoryMonitor(scene.querySelector(".story-monitor"), data, chapter, target, state.progress)
      : Promise.resolve();
    const fontReady = document.fonts?.load('700 100px "Chakra Petch"', "COMPLETE").catch(() => {});
    await Promise.all([monitorReady, fontReady]);
    if (screen.isConnected) mission.show(screen, motion, true);
  });
  return screen;
}

export function cinematicScene(data, state, actions, previous, entry, reduced, restored = false) {
  const node = storyNode(data, state);
  const key = [state.chapterId, state.story.part, node.id].join("/");
  if (previous?.dataset.storyNode === key) return previous;

  const chapter = data.chapters.get(state.chapterId);
  const reuseScene = previous?.classList.contains("cinematic") &&
    previous.querySelector(".cinematic-backdrop").dataset.background === node.background;
  if (restored) entry = false;
  const copy = el("p", { class: "cinematic-line", "aria-hidden": "true" });
  const controls = el("div", { class: "cinematic-controls" });
  let choosing = false;
  const choices = node.choices ? el("div", { class: "cinematic-choices", hidden: true, "data-restored": restored },
    node.choices.map(choice => button(choice.label, async event => {
      if (choosing || !actions.canAdvanceStory(event)) return;
      choosing = true;
      event.currentTarget.setAttribute("data-selected", "");
      choices.inert = true;
      if (!reduced && choices.animate) {
        await choices.animate({ opacity: [1, 0] },
          { duration: animationMilliseconds(choices, "--scene-choice-out"), fill: "both", easing: "ease-in" }).finished;
      }
      if (dialogue.isConnected) actions.act({ type: "story-choice", nodeId: node.id, id: choice.id });
    }, { class: "ui-button", "data-focus": "story-choice-" + choice.id }))) : null;
  let revealed = false;
  const next = button("继续剧情 ▸", forward, { class: "ui-button", "data-focus": "story-next",
    onkeydown: event => { if (event.repeat) event.preventDefault(); } });
  controls.append(next);
  if (choices) controls.append(choices);

  function reveal() {
    if (!dialogue.isConnected || revealed) return;
    revealed = true;
    stopTyping(screen);
    copy.textContent = node.text;
    setTraceSpeaking(monitor, false);
    actions.act({ type: "story-read", id: node.id });
    if (choices) {
      next.hidden = true;
      choices.hidden = false;
      if (document.activeElement === next || document.activeElement === document.body) choices.firstElementChild.focus();
    }
  }

  function forward(event) {
    if ((revealed && choices) || !actions.canAdvanceStory(event)) return;
    if (!revealed) reveal();
    else if (!choices) actions.act({ type: "story-next", nodeId: node.id });
  }

  const speakerName = node.speaker === "玩家" ? "我" : node.speaker;
  const dialogue = el("section", { class: "cinematic-dialogue", "data-entrance": entry, "aria-label": speakerName + "的台词" },
    el("h2", { class: "cinematic-speaker" }, speakerName),
    el("div", { class: "cinematic-copy" }, copy, el("p", { class: "visually-hidden" }, node.text)), controls);
  const screen = reuseScene ? previous : el("section", { class: "cinematic",
    "data-arrival": entry, "aria-label": "剧情" },
    backdrop(data, chapter, node.background, node.screen, state.progress, {
      powerOn: entry && state.story.part === "before",
      playAfter: entry && state.story.part === "after",
    }),
    el("header", { class: "cinematic-header" },
      el("div", { class: "cinematic-brand" },
        el("strong", {}, station[0]), el("span", {}, station[1]), el("small", {}, station[2])),
      el("nav", { "aria-label": "剧情功能" },
        ...[["设置", "settings"], ["记录", "record"], ["跳过", "skip"]].map(([label, kind]) =>
          button(label, () => {
            if (!screen.querySelector(".cinematic-choices[inert]")) actions.openPanel(kind);
          }, { class: "ui-button", "data-focus": "story-" + kind })))),
    dialogue);
  const monitor = screen.querySelector(".story-monitor");
  if (reuseScene) {
    screen.querySelector(".cinematic-dialogue").replaceWith(dialogue);
    void showStoryMonitor(monitor, data, chapter, node.screen, state.progress);
  }
  const immediate = reduced || restored || storySeen(state);
  setTraceSpeaking(monitor, node.speaker === "TRACE" && !immediate);
  screen.dataset.storyNode = key;
  screen.onclick = event => {
    if (!event.target.closest("button, a, input, select, textarea, [role='button'], [contenteditable]")) forward(event);
  };

  if (immediate) queueMicrotask(reveal);
  else {
    const glyphs = Array.from(node.text);
    const delay = entry ? 490 : 0;
    let shown = 0;
    const schedule = timeout => typingTimers.set(screen, window.setTimeout(type, timeout));
    function type() {
      if (!dialogue.isConnected || revealed) return;
      if (actions.storyPaused()) {
        schedule(32);
        return;
      }
      shown++;
      if (shown === glyphs.length) reveal();
      else {
        copy.textContent = glyphs.slice(0, shown).join("");
        schedule(32);
      }
    }
    schedule(delay);
  }
  return screen;
}

export function storyRecord(data, state, close) {
  const history = (state.storyHistory ?? []).map(entry =>
    storyNode(data, { chapterId: entry.chapterId, story: entry }));
  return el("dialog", { class: "story-record window", "aria-labelledby": "story-record-title",
    oncancel: event => { event.preventDefault(); close(); } },
  el("header", { class: "titlebar ui-window-head" },
    el("h2", { id: "story-record-title" }, "剧情记录"), closeControl(close)),
  el("div", { class: "story-record-scroll", tabindex: 0, "aria-label": "已播放的对话", "data-focus": "story-record-content" },
    history.length ? el("ol", {}, history.map(node => el("li", {},
      el("strong", {}, node.speaker), el("p", {}, node.text)))) : el("p", {}, "暂无已播放的对话。")));
}
