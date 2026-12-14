import { el } from "./dom.mjs";

function paper(type, label, stamp, ...contents) {
  return el("article", { class: `after-paper after-${type}` },
    el("header", { class: "after-header" }, el("span", {}, label),
      el("span", { class: "after-stamp" }, stamp)), contents);
}

function highlight(check) {
  const { replacementText: text, replacementHighlight: phrase } = check;
  if (!phrase) return text;
  const start = text.indexOf(phrase);
  return [text.slice(0, start), el("mark", {}, phrase), text.slice(start + phrase.length)];
}

export function revisedMonitorReport(report, progress) {
  const revisions = new Map(report.checks.filter(check => progress?.passed.some(result => result.id === check.id))
    .map(check => [check.segmentId, check]));
  const whole = [...revisions.values()].find(check => check.replacementScope === "inference");
  const segments = new Map(report.segments.map(segment => [segment.id, segment.text]));
  const flow = report.document?.inference?.flow ?? report.segments.map(({ id }) => ({ segmentId: id }));
  const original = flow.map(part => {
    if (typeof part === "string") return part;
    const text = segments.get(part.segmentId);
    return revisions.has(part.segmentId) ? el("del", {}, text) : text;
  });
  const updated = whole ? highlight(whole) : flow.map(part => {
    if (typeof part === "string") return part;
    const check = revisions.get(part.segmentId);
    return check ? highlight(check) : segments.get(part.segmentId);
  });
  return paper("revision", "修订报告", "已修订", el("h3", { class: "after-title" }, report.title ?? "机器报告"),
    el("div", { class: "after-revision-pair" },
      el("section", { class: "after-correct" }, el("h4", {}, "修订后"), el("p", {}, updated)),
      el("section", { class: "after-original", hidden: true, "aria-hidden": "true" },
        el("h4", {}, "原表述"), el("p", {}, original))));
}

export function tariffMonitorChart({ chart, metric }) {
  const { beforeDate, effectiveDate, scope, note, source } = chart;
  const { label, from, to } = metric;
  const bar = (value, caption, changed) => {
    const width = Number.parseFloat(value) / Number.parseFloat(to) * 100;
    return el("div", { class: changed ? "after-rate after-rate-changed" : "after-rate" },
      el("span", { class: "after-rate-caption" }, caption), el("strong", { class: "after-rate-value" }, value),
      el("div", { class: "after-rate-track", "aria-hidden": "true" },
        el("span", { class: "after-rate-fill", style: `width:${width}%` })));
  };
  return paper("tariff", "历史事件推进", "相关清单",
    el("div", { class: "after-dates" }, el("span", { class: "after-before-date" }, beforeDate),
      el("span", { "aria-hidden": "true" }, "→"), el("time", { class: "after-effective-date" }, effectiveDate)),
    el("h3", { class: "after-tariff-title" }, label), el("p", { class: "after-tariff-scope" }, scope),
    el("div", { class: "after-bars" }, bar(from, "原税率", false), bar(to, "调整后", true)),
    note ? el("p", { class: "after-tariff-note" }, note) : null,
    el("p", { class: "after-tariff-source" }, "来源 · ", source));
}

export function mechanismMonitorArchive(summary, photo, mission) {
  const figure = photo ? el("figure", { class: "after-photo" },
    el("img", { src: photo.src, alt: photo.alt ?? "", width: photo.width, height: photo.height }),
    el("figcaption", {}, photo.caption ? el("span", {}, photo.caption) : null,
      photo.credit ? el("span", {}, photo.credit.text) : null)) : null;
  return paper("mechanism", "机制档案", `MISSION ${mission}`,
    el("div", { class: "after-mechanism-body", "data-photo": Boolean(photo) }, figure,
      el("ol", { class: "after-keywords", "aria-label": "机制关键词" },
        summary?.keywords.map(keyword => el("li", {}, keyword.label)))));
}

const lift = [{ opacity: 0, translate: "0 4px" }, { opacity: 1, translate: "0 0" }];

export function playAfterMonitor(view, animate) {
  const root = view.querySelector(".after-paper");
  const reveal = (node, delay, duration) => animate(node, lift, duration, delay);
  if (root.matches(".after-revision")) {
    const old = root.querySelector(".after-original");
    old.hidden = false;
    animate(old, [{ opacity: 1 }, { opacity: 0, translate: "0 -4px" }], 250, 260);
    reveal(root.querySelector(".after-correct"), 345, 360);
    reveal(root.querySelector(".after-stamp"), 470, 250);
    return () => { old.hidden = true; };
  }
  if (root.matches(".after-tariff")) {
    animate(root.querySelector(".after-before-date"), [{ opacity: 1 }, { opacity: .68 }], 340, 190);
    reveal(root.querySelector(".after-effective-date"), 160, 310);
    reveal(root.querySelector(".after-rate-changed .after-rate-value"), 320, 350);
    const fromWidth = Number.parseFloat(root.querySelector(".after-rate-fill").style.width) / 100;
    animate(root.querySelector(".after-rate-changed .after-rate-fill"),
      [{ transform: `scaleX(${fromWidth})` }, { transform: "scaleX(1)" }], 280, 490);
    return;
  }
  const photo = root.querySelector(".after-photo");
  if (photo) reveal(photo, 20, 430);
  root.querySelectorAll(".after-keywords li").forEach((tag, index) => reveal(tag, 210 + index * 130, 270));
}
