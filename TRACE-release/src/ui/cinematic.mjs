import { storyNode, storySeen } from "../story.mjs";
import { closeControl, loadingRail } from "./components.mjs";
import { button, el } from "./dom.mjs";

const station = ["国际新闻观测站", "NEWS OBSERVATION STATION", "2026 · 迈阿密峰会前夕"];
const stationImage = "./assets/observation-station.png";
const monitorTransitions = new WeakMap();
const typingTimers = new WeakMap();
const reportScreens = new Set(["files", "case-overview", "case-revised", "archive-update", "next-file"]);

function stopTyping(screen) {
  clearTimeout(typingTimers.get(screen));
  typingTimers.delete(screen);
}

export function stopCinematic(screen) {
  stopTyping(screen);
  const monitor = screen.querySelector(".story-monitor");
  const animation = monitorTransitions.get(monitor)?.animation;
  if (animation) {
    const target = animation.effect.target;
    target.style.opacity = getComputedStyle(target).opacity;
    animation.cancel();
    monitorTransitions.delete(monitor);
  }
}

function reportPreview(report, progress) {
  const revisions = report.checks.filter(check => progress?.passed.some(result => result.id === check.id));
  const whole = revisions.find(check => check.replacementScope === "inference");
  const clauses = new Map(report.segments.map(segment =>
    [segment.id, revisions.find(check => check.segmentId === segment.id)?.replacementText ?? segment.text]));
  const inference = report.document?.inference;
  const text = whole?.replacementText ?? (inference ?
    inference.flow.map(part => typeof part === "string" ? part : clauses.get(part.segmentId)).join("") :
    [...clauses.values()].join(""));
  return el("article", { class: "monitor-report" },
    el("header", {}, el("span", {}, "机器报告"), el("span", {}, revisions.length ? "已修订" : "待核验")),
    el("h3", {}, report.title ?? "机器报告"),
    report.document?.body.map(paragraph => el("p", {}, paragraph)),
    el("section", { class: "monitor-inference" },
      el("h4", {}, revisions.length ? "修订报告" : inference?.label ?? "系统推断"),
      el("p", {}, text)));
}

function nextChapter(data, chapter) {
  return data.pack.chapters[data.pack.chapters.indexOf(chapter) + 1];
}

function monitorContent(data, chapter, screen, entry = false, progress) {
  let content;
  if (screen === "station") {
    content = el("div", { class: "station-sign", "data-entrance": entry },
      el("strong", {}, station[0]), el("small", {}, station[1]));
  } else if (screen === "trace") {
    content = el("img", { class: "monitor-trace", src: "./assets/trace-assistant-a.svg", alt: "TRACE" });
  } else if (screen === "files") {
    content = el("ul", { class: "monitor-files", "aria-label": "待复核机器报告" },
      data.pack.chapters.filter(item => item.kind === "case").map((item, index) => {
        const report = data.cases.get(item.caseId)?.report;
        return el("li", { class: "monitor-report-card" },
          el("small", {}, "机器报告"), el("strong", {}, report?.title ?? "待复核文件 " + String(index + 1).padStart(2, "0")),
          el("div", { class: "monitor-paper-lines", "aria-hidden": "true" }, el("i"), el("i"), el("i")),
          el("span", { class: "monitor-report-status" }, "待核验"));
      }));
  } else if (screen === "case-overview" || screen === "case-revised") {
    content = reportPreview(data.cases.get(chapter.caseId).report, screen === "case-revised" ? progress : null);
  } else if (screen === "archive-update") {
    const { title, text, metric } = chapter.cinematic.archiveUpdate;
    content = el("article", { class: "monitor-report monitor-archive" },
      el("header", {}, el("span", {}, "后续档案")),
      el("h3", {}, title),
      metric ? el("div", { class: "monitor-metric" }, el("span", {}, metric.label),
        el("strong", {}, metric.from, " → ", metric.to)) : null,
      el("p", {}, text));
  } else if (screen === "next-file") {
    const next = nextChapter(data, chapter);
    content = el("article", { class: "monitor-report monitor-archive" },
      el("header", {}, el("span", {}, "待核验档案")),
      el("h3", {}, next?.title ?? "下一案档案"),
      next?.status === "reserved" ? el("p", {}, "暂未开放") : null);
  }
  return el("div", { class: "monitor-content", "data-payload": screen }, content);
}

function backdrop(data, chapter, background, screen, entry, progress) {
  return el("div", { class: "cinematic-backdrop", "data-background": background },
    el("img", { class: "cinematic-background", src: stationImage, alt: "", draggable: "false" }),
    el("div", { class: "story-monitor", "data-screen": screen }, monitorContent(data, chapter, screen, entry, progress)));
}

function animationMilliseconds(element, property) {
  return Number.parseFloat(getComputedStyle(element).getPropertyValue(property));
}

async function swapMonitor(monitor, data, chapter, screen, reduced, progress) {
  if (monitor.dataset.screen === screen) return;
  monitor.dataset.screen = screen;
  const previous = monitor.querySelector(".monitor-content");
  const opacity = previous ? getComputedStyle(previous).opacity : 0;
  monitorTransitions.get(monitor)?.animation?.cancel();
  monitor.querySelector(".monitor-loading")?.remove();
  const next = monitorContent(data, chapter, screen, false, progress);
  if (reduced || !monitor.animate) {
    monitorTransitions.delete(monitor);
    monitor.replaceChildren(next);
    return;
  }

  const transition = {};
  monitorTransitions.set(monitor, transition);
  const play = async (element, keyframes, duration) => {
    transition.animation = element.animate(keyframes, { duration, fill: "both" });
    try {
      await transition.animation.finished;
      return monitor.isConnected && transition === monitorTransitions.get(monitor);
    } catch {
      return false;
    }
  };

  if (previous && !await play(previous, { opacity: [opacity, 0] },
    animationMilliseconds(monitor, "--monitor-fade-out"))) return;
  previous?.remove();
  if (reportScreens.has(screen)) {
    const rail = loadingRail(true);
    rail.classList.add("monitor-loading");
    monitor.append(rail);
    if (!await play(rail, { opacity: [1, 1] }, animationMilliseconds(monitor, "--monitor-load-time"))) return;
    rail.remove();
  }
  monitor.append(next);
  if (await play(next, { opacity: [0, 1] }, animationMilliseconds(monitor, "--monitor-fade-in"))) {
    transition.animation.cancel();
    monitorTransitions.delete(monitor);
  }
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

export function caseComplete(data, chapter, actions, previous, reduced) {
  const completion = chapter.cinematic.completion;
  const existingBackdrop = !reduced && completion ? previous?.querySelector(".cinematic-backdrop") : null;
  const target = completion?.screen ?? "station";
  const next = nextChapter(data, chapter);
  const advance = button(completion?.actionLabel ?? "开启下一关", () => actions.act({ type: "advance" }),
    { class: "ui-button", "data-focus": "case-complete" });
  const card = el("div", { class: "window case-complete-card", hidden: Boolean(existingBackdrop) },
      el("h1", {}, chapter.cinematic.title.name + " · 已完成"),
      completion && next?.status === "reserved" ? el("p", {}, next.title + "暂未开放。") : null,
      advance);
  const screen = el("section", { class: "case-title-scene case-complete-scene", "aria-label": "案件完成",
    "data-loading-file": Boolean(existingBackdrop), "data-animate-complete": Boolean(existingBackdrop) },
    existingBackdrop ?? backdrop(data, chapter, "observation-station", target), card);
  if (existingBackdrop) queueMicrotask(async () => {
    if (!screen.isConnected) return;
    await swapMonitor(existingBackdrop.querySelector(".story-monitor"), data, chapter, target, reduced);
    window.setTimeout(() => {
      if (!screen.isConnected) return;
      delete screen.dataset.loadingFile;
      card.hidden = false;
      advance.focus({ preventScroll: true });
    }, 240);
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
    backdrop(data, chapter, node.background, node.screen, entry, state.progress),
    el("header", { class: "cinematic-header" },
      el("div", { class: "cinematic-brand" },
        el("strong", {}, station[0]), el("span", {}, station[1]), el("small", {}, station[2])),
      el("nav", { "aria-label": "剧情功能" },
        ...[["设置", "settings"], ["记录", "record"], ["跳过", "skip"]].map(([label, kind]) =>
          button(label, () => {
            if (!screen.querySelector(".cinematic-choices[inert]")) actions.openPanel(kind);
          }, { class: "ui-button", "data-focus": "story-" + kind })))),
    dialogue);
  if (reuseScene) {
    screen.querySelector(".cinematic-dialogue").replaceWith(dialogue);
    void swapMonitor(screen.querySelector(".story-monitor"), data, chapter, node.screen, reduced, state.progress);
  }
  screen.dataset.storyNode = key;
  screen.onclick = event => {
    if (!event.target.closest("button, a, input, select, textarea, [role='button'], [contenteditable]")) forward(event);
  };

  if (reduced || restored || storySeen(state)) queueMicrotask(reveal);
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
