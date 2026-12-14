import { el } from "./dom.mjs";
import { mechanismMonitorArchive, playAfterMonitor, revisedMonitorReport, tariffMonitorChart } from "./story-after-monitor.mjs";

const motion = matchMedia("(prefers-reduced-motion: reduce)");
const transitions = new WeakMap();
const namespace = "http://www.w3.org/2000/svg";
const logo = "./assets/trace-assistant-a.svg";
export const stationLabel = ["国际新闻观测站", "NEWS OBSERVATION STATION"];
const easeOut = "cubic-bezier(.18,.73,.26,1)";

function svg(tag, attributes, ...children) {
  const node = document.createElementNS(namespace, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  node.append(...children);
  return node;
}

function traceMark() {
  const beam = svg("linearGradient", { id: "story-trace-beam" },
    svg("stop", { offset: 0, "stop-color": "white", "stop-opacity": 0 }),
    svg("stop", { offset: .48, "stop-color": "white" }),
    svg("stop", { offset: .55, "stop-color": "white" }),
    svg("stop", { offset: 1, "stop-color": "white", "stop-opacity": 0 }));
  const mask = svg("mask", { id: "story-trace-sweep", maskUnits: "userSpaceOnUse", x: 0, y: 0, width: 64, height: 64 },
    svg("rect", { class: "monitor-trace-band", width: 22, height: 64, fill: "url(#story-trace-beam)" }));
  const use = (part, attrs) => svg("use", { href: logo + "#" + part, ...attrs });
  return svg("svg", { class: "monitor-trace", viewBox: "0 0 64 64", role: "img", "aria-label": "TRACE" },
    svg("defs", {}, beam, mask), use("ring", { class: "monitor-ring-aura" }), use("signal", { class: "monitor-wave-aura" }),
    use("ring"), use("signal"), use("signal", { class: "monitor-wave-sweep", mask: "url(#story-trace-sweep)" }));
}

function caseChapters(data) {
  return data.pack.chapters.filter(chapter => chapter.kind === "case");
}

export function nextChapter(data, chapter) {
  const chapters = data.pack.chapters;
  return chapters[chapters.indexOf(chapter) + 1];
}

function fileNumber(index) {
  return String(index + 1).padStart(2, "0");
}

function reportStack(data, chapter) {
  const entries = caseChapters(data).map((item, index) => ({ item, index }));
  const leadIndex = entries.findIndex(({ item }) => item.id === chapter.id);
  if (leadIndex > 0) entries.unshift(...entries.splice(leadIndex, 1));
  return el("ol", { class: "monitor-stack", "aria-label": "待复核机器报告" },
    entries.map(({ item, index }) => {
      const report = data.cases.get(item.caseId)?.report;
      const title = report?.title ?? "待复核文件 " + fileNumber(index);
      const excerpt = report?.document?.body?.[0];
      const lead = item.id === chapter.id;
      const strong = el("strong", { class: "monitor-sheet-title" }, title);
      return el("li", { class: "monitor-sheet", "data-lead": lead },
        el("div", { class: "monitor-file-meta" },
          el("span", { class: "monitor-file-number" }, fileNumber(index)), !lead ? strong : null,
          el("span", { class: "monitor-report-status" }, "待核验")),
        lead ? [strong, excerpt ? el("p", { class: "monitor-sheet-excerpt" }, excerpt) : null] : null);
    }));
}

function reportPreview(report, number) {
  const clauses = new Map(report.segments.map(segment => [segment.id, segment.text]));
  const inference = report.document?.inference;
  const text = inference ?
    inference.flow.map(part => typeof part === "string" ? part : clauses.get(part.segmentId)).join("") :
    [...clauses.values()].join("");
  return el("article", { class: "monitor-report monitor-overview" },
    el("header", {}, el("span", {}, "档案 " + number), el("span", {}, "待核验")),
    el("h3", {}, report.title ?? "机器报告"),
    report.document?.body.map(paragraph => el("p", {}, paragraph)) ?? [],
    el("section", { class: "monitor-inference" },
      el("h4", {}, inference?.label ?? "系统推断"),
      el("p", {}, text)));
}

function monitorContent(data, chapter, screen, progress) {
  let content;
  if (screen === "station") {
    content = el("div", { class: "station-sign" },
      el("strong", {}, stationLabel[0]), el("small", {}, stationLabel[1]));
  } else if (screen === "trace") {
    content = traceMark();
  } else if (screen === "files") {
    content = reportStack(data, chapter);
  } else if (screen === "case-overview") {
    const report = data.cases.get(chapter.caseId).report;
    content = reportPreview(report, fileNumber(caseChapters(data).indexOf(chapter)));
  } else if (screen === "case-revised") {
    content = revisedMonitorReport(data.cases.get(chapter.caseId).report, progress);
  } else if (screen === "case-mechanism") {
    const summary = data.cases.get(chapter.caseId).trace.closureSummary;
    content = mechanismMonitorArchive(summary, chapter.cinematic.mechanismPhoto, fileNumber(caseChapters(data).indexOf(chapter)));
  } else if (screen === "archive-update") {
    const archive = chapter.cinematic.archiveUpdate;
    const { title, text, metric } = archive;
    content = archive.chart ? tariffMonitorChart(archive) : el("article", { class: "monitor-report monitor-archive" },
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
  const after = content?.classList.contains("after-paper");
  return el("div", { class: "monitor-content", "data-payload": screen, "data-after": after }, content);
}

function perform(monitor, setup) {
  const running = [];
  const animate = (node, frames, duration, delay = 0, easing = easeOut) =>
    running.push(node.animate(frames, { duration, delay, easing, fill: "both" }));
  const cleanup = setup(animate);
  function finish() {
    if (!transitions.delete(monitor)) return;
    motion.removeEventListener("change", preferenceChanged);
    cleanup?.();
    running.forEach(animation => animation.cancel());
  }
  function preferenceChanged(event) { if (event.matches) finish(); }
  motion.addEventListener("change", preferenceChanged);
  const transition = { finish, done: Promise.allSettled(running.map(animation => animation.finished)).then(() => {
    if (transitions.get(monitor) === transition) finish();
  }) };
  transitions.set(monitor, transition);
  return transition.done;
}

function playPower(monitor, view) {
  return perform(monitor, animate => {
    const veil = el("div", { class: "monitor-power-veil", "aria-hidden": "true" });
    const band = el("div", { class: "monitor-scan-band", "aria-hidden": "true" });
    view.append(veil, band);
    animate(veil, [{ opacity: 1 }, { opacity: .84, offset: .25 }, { opacity: 0 }], 490);
    animate(band, [{ transform: "translateY(-120%)", opacity: 0 }, { opacity: .86, offset: .22 },
      { opacity: .7, offset: .7 }, { transform: "translateY(430%)", opacity: 0 }], 630, 35, "linear");
    animate(view.firstElementChild, [{ opacity: 0 }, { opacity: 1 }], 425, 135);
    return () => { veil.remove(); band.remove(); };
  });
}

function playFocus(monitor, from, to) {
  return perform(monitor, animate => {
    const file = from.querySelector("[data-lead]");
    const paper = to.querySelector(".monitor-overview");
    const flight = el("div", { class: "monitor-focus-plane", "aria-hidden": "true" });
    const bounds = monitor.getBoundingClientRect();
    const geometry = node => {
      const box = node.getBoundingClientRect();
      return { left: box.left - bounds.left + "px", top: box.top - bounds.top + "px",
        width: box.width + "px", height: box.height + "px" };
    };
    const first = geometry(file);
    from.setAttribute("aria-hidden", "true");
    from.classList.add("monitor-retiring");
    to.classList.add("monitor-focus-incoming");
    monitor.append(to, flight);
    const last = geometry(paper);
    animate(file, [{ opacity: 1 }, { opacity: 0 }], 145);
    [...from.querySelectorAll(".monitor-sheet:not([data-lead])")].forEach((rest, index) => {
      animate(rest, [{ opacity: 1, translate: "0 0" }, { opacity: 0, translate: "13px -5px" }], 250, index * 40);
    });
    animate(flight, [{ ...first, opacity: 1 }, { ...last, opacity: 1, offset: .82 }, { ...last, opacity: 0 }], 520);
    animate(paper, [{ opacity: 0 }, { opacity: 1 }], 175, 345);
    return () => {
      from.remove();
      flight.remove();
      to.classList.remove("monitor-focus-incoming");
    };
  });
}

export function settleStoryMonitor(monitor) {
  transitions.get(monitor)?.finish();
}

export function setTraceSpeaking(monitor, speaking) {
  monitor.toggleAttribute("data-trace-speaking", monitor.dataset.screen === "trace" && speaking);
}

export function createStoryMonitor(data, chapter, screen, progress, { powerOn = false, playAfter = false } = {}) {
  const view = monitorContent(data, chapter, screen, progress);
  const monitor = el("div", { class: "story-monitor", "data-screen": screen }, view);
  if (!motion.matches && monitor.animate) {
    if (powerOn && ["station", "trace"].includes(screen)) playPower(monitor, view);
    else if (playAfter && view.hasAttribute("data-after")) perform(monitor, animate => playAfterMonitor(view, animate));
  }
  return monitor;
}

export function showStoryMonitor(monitor, data, chapter, screen, progress) {
  if (monitor.dataset.screen === screen) return transitions.get(monitor)?.done;
  settleStoryMonitor(monitor);
  const previous = monitor.firstElementChild;
  monitor.dataset.screen = screen;
  setTraceSpeaking(monitor, false);
  const next = monitorContent(data, chapter, screen, progress);
  if (motion.matches || !monitor.animate) {
    monitor.replaceChildren(next);
    return;
  }
  if (screen === "case-overview" && previous.querySelector("[data-lead]") && monitor.clientWidth) {
    return playFocus(monitor, previous, next);
  }
  monitor.replaceChildren(next);
  if (previous.dataset.payload === "black" && ["station", "trace"].includes(screen)) return playPower(monitor, next);
  if (screen === "black") return;
  if (next.hasAttribute("data-after")) return perform(monitor, animate => playAfterMonitor(next, animate));
  return perform(monitor, animate => {
    if (screen === "files") {
      [...next.querySelectorAll(".monitor-sheet")].forEach((file, index) =>
        animate(file, [{ opacity: 0, translate: "0 12px" }, { opacity: 1, translate: "0 0" }], 270, index * 75));
    } else {
      animate(next.firstElementChild, [{ opacity: 0, translate: "0 6px" }, { opacity: 1, translate: "0 0" }], 290);
    }
  });
}
