import { currentChapter, storyLines } from "../game.mjs";
import { closeControl, loadingRail, noticeWindow, sourceCredit } from "./components.mjs";
import { button, el } from "./dom.mjs";

export function story(data, state, act) {
  const lines = storyLines(data, state);
  const line = lines[state.lineIndex];
  const next = state.lineIndex + 1 < lines.length ? "下一句" :
    ({ prologue: "进入调查", epilogue: "结束", "check-story": "继续剧情", summary: "完成总结" })[state.phase];
  const summary = state.phase === "summary";
  const title = summary ? "本案总结 · " + line.speaker : line.speaker;
  const credits = line.citeInStory ? [...new Set((line.sourceIds ?? [])
    .map(id => sourceCredit(data.sources.get(id))).filter(Boolean))] : [];
  return el("section", { class: "story", "aria-label": summary ? "本案总结" : "剧情" },
    button(el("span", { class: "window narrative-window" },
      el("span", { class: "titlebar ui-window-head" },
        el("span", { class: "window-mark", "aria-hidden": "true" }),
        el("span", { class: "story-voice" }, title)),
      el("span", { class: "narrative-frame" + (summary ? " summary-frame" : "") },
        el("span", { class: "story-line narrative-text" }, line.text),
        credits.length ? el("small", { class: "story-source" }, "来源：", credits.join("／")) : null,
        el("span", { class: "story-next narrative-next ui-button" }, next, " ▸"))),
    () => act({ type: "advance" }), { class: "story-advance", "data-focus": "story-next" }));
}

export function ending(data, state, home) {
  const chapter = data.chapters.get(state.pendingChapterId);
  return el("section", { class: "story ending" },
    el("div", { class: "window narrative-window" },
      el("header", { class: "titlebar ui-window-head" },
        el("span", { class: "window-mark", "aria-hidden": "true" }), el("h2", {}, "阶段展示")),
      el("div", { class: "narrative-frame summary-frame" },
        el("p", { class: "narrative-text" }, chapter ? chapter.title + "暂未开放。" : "调查已完成。"),
        button("返回主菜单", home, { class: "small-button ui-button", "data-focus": "ending" }))));
}

export function loadingScreen() {
  return el("div", { class: "loading-screen loading-global", role: "status" },
    el("span", {}, "载入中"), loadingRail(true, true));
}

export function restartDialog(confirm, close) {
  return noticeWindow({
    title: "重新开始", text: "开始新一轮会更新自动档。是否继续？", tone: "confirm", confirm, close, modal: true,
  });
}

const saveDateFormat = new Intl.DateTimeFormat("zh-CN", {
  year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
});

function formatDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return "未记录";
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, Math.floor(seconds) % 60]
    .map(value => String(value).padStart(2, "0")).join(":");
}

function slotGrid(data, saves, mode, actions) {
  const manage = mode === "manage";
  return el("ol", { class: "save-grid public-paper", "data-manage": manage, "aria-label": "存档槽位" }, ...saves.listSlots().map(({ id, kind, record }) => {
    const title = kind === "auto" ? "自动存档" : "手动存档 " + id;
    const date = record ? new Date(record.savedAt) : null;
    const time = date && Number.isFinite(date.getTime())
      ? el("time", { datetime: date.toISOString() }, saveDateFormat.format(date)) : "未记录";
    const save = mode !== "load" && kind === "manual" ? (record ? "覆盖" : "保存") : null;
    const load = mode !== "save" && record ? "读取" : null;
    const saveAction = save ? button(save, () => actions.saveSlot(id),
      { class: "slot-action ui-button", "aria-label": save + title, "data-focus": "save-" + id }) : null;
    const loadAction = load ? button(load, () => actions.loadSlot(id),
      { class: "slot-action ui-button", "aria-label": load + title, "data-focus": (manage ? "load-" : "save-") + id }) : null;
    return el("li", { class: "save-cell", "data-slot": id, "data-empty": String(!record) },
      el("div", { class: "save-meta save-record" },
        el("h3", { class: "save-slot-title" }, title),
        record ? [
          el("strong", { class: "save-chapter" }, currentChapter(data, record.state).title),
          el("p", { class: "save-timestamp" }, "保存时间 ", time),
          el("p", { class: "save-duration" }, "累计时长 ", formatDuration(record.playtimeSeconds)),
        ] : el("p", { class: "save-empty" }, "空白")),
      manage ? el("div", { class: "slot-actions" }, saveAction, loadAction) : saveAction ?? loadAction);
  }));
}

function volume(label, key, value, change) {
  return el("label", { class: "setting-row" },
    el("span", {}, label),
    el("input", { type: "range", min: 0, max: 100, value, "data-focus": key,
      oninput: event => change(key, Number(event.target.value)) }),
    el("span", { class: "speaker-icon", "aria-hidden": "true" }, "◀"));
}

function settingsView(data, saves, model, values, actions, inGame) {
  const tabs = [["音效", "sound"], ["字体", "font"], ["存档", "saves"]];
  if (inGame) tabs.push(["退出游戏", "exit"]);
  const controls = model.tab === "sound" ? el("div", { class: "setting-fields" },
    volume("背景音乐", "bgm", values.bgm, actions.preference),
    volume("效果音", "sfx", values.sfx, actions.preference))
    : model.tab === "font" ? el("div", { class: "setting-fields" },
      el("label", { class: "setting-row" }, el("span", {}, "语言选择"),
        el("select", { onchange: event => actions.preference("language", event.target.value), "data-focus": "language" },
          ...["简体中文", "繁體中文", "English"].map(option =>
            el("option", { value: option, selected: option === values.language }, option)))),
      el("div", { class: "setting-row" }, el("span", {}, "字号大小"),
        el("div", { class: "size-options", "aria-label": "字号大小" },
          ...["小", "中", "大"].map(size => button(size, () => actions.preference("size", size, true), {
            "aria-pressed": String(size === values.size), "data-focus": "size-" + size,
          })))))
      : model.tab === "exit" ? el("section", { class: "settings-exit", "aria-labelledby": "settings-exit-title" },
        el("h3", { id: "settings-exit-title" }, "确认退出游戏？"),
        el("p", {}, "当前游戏进度将自动保存。你可以在主界面选择「继续游戏」，返回当前进度。"),
        model.exitError ? el("p", { class: "feedback-line feedback-negative", role: "alert" },
          "保存失败。当前进度仍在，请重试或取消退出。") : null,
        el("div", { class: "settings-exit-actions" },
          button("确认退出", actions.confirmExit, { class: "ui-button", "data-focus": "exit-confirm" }),
          button("取消", actions.closePanel, { class: "ui-button", "data-focus": "exit-cancel" })))
        : slotGrid(data, saves, inGame ? "manage" : "load", actions);
  return el("div", { class: "settings-layout public-paper" },
    el("nav", { class: "settings-tabs", "aria-label": "设置分类" },
      ...tabs.map(([label, tab]) => button(label, () => actions.settingsTab(tab), {
        "aria-pressed": String(model.tab === tab), "data-focus": "setting-" + tab,
      }))),
    el("div", { class: "setting-content" }, controls));
}

function notification(model, actions) {
  if (!model.notice) return null;
  const { kind, slot } = model.notice;
  const [title, text, tone] = {
    confirm: ["覆盖存档", "确定要覆盖吗？", "confirm"],
    updated: ["存档提示", "已更新存档", "success"],
    unreadable: ["读档提示", "无法读取存档。", "error"],
    storage: ["存档提示", "无法写入存档。", "error"],
  }[kind];
  return el("div", { class: "message-shade" },
    noticeWindow({
      title, text, tone, close: actions.dismissNotice,
      confirm: kind === "confirm" ? () => actions.saveSlot(slot, true) : null,
    }));
}

function panelContent(data, saves, model, values, actions, inGame = false) {
  const settings = model.kind === "settings";
  const title = settings ? "设置" : model.kind === "save" ? "存档" : "读档";
  return el("div", { class: "system-panel", "data-panel": model.kind },
    el("div", { class: "panel-base window", inert: Boolean(model.notice) },
      el("header", { class: "titlebar ui-window-head" },
        el("span", { class: "window-mark", "aria-hidden": "true" }),
        el("h2", { id: "panel-title" }, title),
        closeControl(actions.closePanel)),
      settings ? settingsView(data, saves, model, values, actions, inGame)
        : slotGrid(data, saves, model.kind, actions)),
    notification(model, actions));
}

export function settingsAtHome(data, saves, model, values, actions) {
  return terminalPanel(data, saves, model, values, actions, false);
}

export function terminalPanel(data, saves, model, values, actions, inGame = true) {
  return el("dialog", { class: "system-dialog", "aria-labelledby": "panel-title", oncancel: event => {
    event.preventDefault();
    if (model.notice) actions.dismissNotice();
    else actions.closePanel();
  } }, panelContent(data, saves, model, values, actions, inGame));
}
