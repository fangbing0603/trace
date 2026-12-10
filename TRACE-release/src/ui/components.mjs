import { button, el } from "./dom.mjs";

export function sourceCredit({ publisher, publishedOn, title }, { includeTitle = false } = {}) {
  return [publisher, publishedOn, includeTitle ? title : null].filter(Boolean).join(" · ");
}

export function statusMark(tone) {
  const namespace = "http://www.w3.org/2000/svg";
  const icon = document.createElementNS(namespace, "svg");
  icon.setAttribute("class", "mark-icon mark-" + tone);
  icon.setAttribute("aria-hidden", "true");
  icon.setAttribute("focusable", "false");
  const shape = document.createElementNS(namespace, "use");
  shape.setAttribute("href", tone === "success" ? "#trace-mark-check" : "#trace-mark-cross");
  icon.append(shape);
  return icon;
}

export function closeControl(close, label = "关闭") {
  return button(statusMark("neutral"), close, {
    class: "ui-button window-close dialog-corner-close", "aria-label": label,
  });
}

export function noticeWindow({ title, text, tone, close, confirm, modal = false, compact = false }) {
  const bodyId = "system-notice-message";
  const titleId = "system-notice-title";
  const reply = button(confirm ? "否" : "关闭", close, { class: "ui-button", "data-focus": "notice-action" });
  return el(modal ? "dialog" : "section", {
    class: "window system-notice " + (modal ? "system-notice-modal" : "system-message") +
      (compact ? " system-notice-compact" : ""),
    role: confirm ? "alertdialog" : "dialog", "aria-labelledby": titleId, "aria-describedby": bodyId,
    "data-tone": tone,
    oncancel: modal ? event => { event.preventDefault(); close(); } : null,
  },
  el("header", { class: "titlebar" },
    el("span", { class: "window-mark", "aria-hidden": "true" }),
    el("h2", { id: titleId }, title),
    closeControl(close, "关闭提示")),
  el("div", { class: "public-paper dialog-body" },
    el("p", { class: "dialog-message", id: bodyId },
      tone === "success" || tone === "error" ? statusMark(tone) : null, text),
    el("div", { class: "dialog-actions" }, confirm ? button("是", confirm, { class: "ui-button" }) : null, reply)));
}

export function loadingRail(active, global = false) {
  return el("div", {
    class: global ? "load-rail loading-track" : "load-rail",
    "data-active": String(active),
    "aria-hidden": "true",
  });
}
