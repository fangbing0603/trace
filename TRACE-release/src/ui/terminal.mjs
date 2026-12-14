import { availableEvidence, canSubmitVerification, currentCase, evidenceList } from "../game.mjs";
import { boardPanel } from "./board.mjs";
import { loadingRail, sourceCredit, statusMark } from "./components.mjs";
import { button, el, number } from "./dom.mjs";
import { attachLibrary, libraryEntry, stopLibrary, updateLibrary } from "./library-panel.mjs";
import { evidenceDocument, machineDocument } from "./report-documents.mjs";

const evidenceMime = "application/x-trace-evidence";
const databaseKeys = new WeakMap();
const modeTransitions = new WeakMap();

export function stopTerminalMotion(screen) {
  modeTransitions.get(screen?.querySelector(".case-side"))?.();
  stopLibrary(screen?.querySelector(".library-database"));
}

export function mark(size = 36) {
  return el("img", { src: "./assets/trace-assistant-a.svg", alt: "", width: size, height: size });
}

function header(data, state, ui) {
  const p = state.progress;
  const verifying = p.mode === "verification";
  const closed = state.phase === "case-closure";
  const finished = state.phase === "check-passed" || ui.verifying;
  const checks = p.hint ?? (ui.failedResult ? null : p.feedback?.message) ?? p.traceQueue[0];
  const archived = data.library?.archives.some(item => item.chapterId === state.chapterId &&
    state.library.archivesUnlocked.includes(item.id));
  const closedMessage = "本案核验完成，报告已修订。" + (archived ? "机制档案已收录，点击「TRACE 案件总结」查阅。" : "");
  const message = ui.verifying ? "正在核验证物…" : closed ? closedMessage : checks ??
    (verifying ? "选中表述，再将证物拖入槽位。" : currentCase(data, state).briefing);
  const tabs = [["调查", "search", !verifying], ["核验", "verification", verifying]];
  return el("header", { class: "trace-header" },
    el("div", { class: "trace-anchor" },
      button(mark(), ui.toggleMenu, {
        class: "trace-toggle", disabled: finished, "aria-label": "TRACE",
        "aria-expanded": String(ui.menuOpen), "aria-controls": ui.menuOpen ? "trace-menu" : null, "data-focus": "trace",
      }),
      ui.menuOpen ? el("nav", { class: "trace-menu", id: "trace-menu", "aria-label": "TRACE 快捷菜单" },
        button("提示", () => ui.act({ type: "hint" }), { "data-focus": "trace-hint", disabled: closed }),
        ...[["设置", "settings"], ["存档", "save"], ["读档", "load"]].map(([name, view]) =>
          button(name, () => ui.openPanel(view)))) : null),
    el("p", { class: "trace-message", role: "status", "aria-atomic": "true" }, message),
    el("nav", { class: "trace-tabs", "aria-label": "终端模式" },
      ...tabs.map(([label, mode, active]) => button(label, () => ui.act({ type: "mode", mode }), {
        class: "trace-tab", "aria-pressed": String(active), disabled: finished || closed, "data-focus": mode,
      }))));
}

function evidencePanel(data, state, ui) {
  const p = state.progress;
  const offered = availableEvidence(data, state);
  const groups = new Map();
  for (const item of evidenceList(data, state)) {
    if (!groups.has(item.caseId)) groups.set(item.caseId, []);
    groups.get(item.caseId).push(item);
  }
  return el("aside", { class: "database-files", "aria-label": "证物栏", "data-scroll": "files" },
    ...[...groups].map(([caseId, items]) => el("section", { class: "evidence-group" },
      groups.size > 1 ? el("h2", {}, data.cases.get(caseId).title) : null,
      ...items.map(item => {
        const canPresent = p.mode === "verification" && offered.has(item.id);
        const selected = p.selectedEvidenceId === item.id && p.readerView === "detail";
        const label = p.read.includes(item.id) ? "已读" : "未读";
        const row = button([
          el("span", { class: "file-number" }, number(item)),
          el("span", { class: "file-copy" }, item.title, el("small", {}, "已收录 · ", label)),
        ], () => ui.act({ type: "open", id: item.id }), {
          class: "file", draggable: canPresent ? "true" : "false", "data-evidence-id": item.id,
          "aria-current": selected ? "true" : null, "data-focus": "file-" + item.id,
          "data-arrival": ui.newEvidence.has(item.id) ? "evidence" : null,
          "aria-describedby": canPresent ? "keyboard-evidence" : null,
          "aria-keyshortcuts": canPresent ? "1 2 3" : null,
          ondragstart: event => {
            if (!event.currentTarget.draggable) return;
            event.dataTransfer.setData(evidenceMime, item.id);
            event.dataTransfer.effectAllowed = "copy";
          },
          onkeydown: event => {
            if (!event.currentTarget.draggable || !/^[123]$/.test(event.key) || event.ctrlKey || event.altKey || event.metaKey) return;
            event.preventDefault();
            ui.act({ type: "put", id: item.id, slot: Number(event.key) - 1 });
          },
        });
        return row;
      }))));
}

function database(data, state, ui, previous) {
  const p = state.progress;
  // Mode and report changes do not invalidate the reader or its scroll containers.
  const key = JSON.stringify([state.chapterId, state.owned, p.read, p.selectedEvidenceId, p.phraseId,
    p.readerView, p.results, ui.loading, ui.toast]);
  if (previous && databaseKeys.get(previous) === key) {
    updateLibrary(previous, state);
    const offered = p.mode === "verification" ? availableEvidence(data, state) : new Set();
    for (const row of previous.querySelectorAll(".file")) {
      const canPresent = offered.has(row.dataset.evidenceId);
      if (canPresent === row.draggable) continue;
      row.draggable = canPresent;
      if (canPresent) {
        row.setAttribute("aria-describedby", "keyboard-evidence");
        row.setAttribute("aria-keyshortcuts", "1 2 3");
      } else {
        row.removeAttribute("aria-describedby");
        row.removeAttribute("aria-keyshortcuts");
      }
    }
    return previous;
  }
  const selected = data.evidence.get(p.selectedEvidenceId);
  const phrase = selected?.phrases.find(item => item.id === p.phraseId);
  const results = p.readerView === "results" ? p.results : null;
  const content = results ? el("div", { class: "results" },
    ...results.ids.map(id => {
      const item = data.evidence.get(id);
      return button([el("span", { class: "file-number" }, number(item)), el("span", {}, item.title),
        el("span", { class: "result-open" }, "点击查看")], () => ui.act({ type: "open", id }), {
        class: "result-row", "data-focus": "result-" + id,
      });
    }),
    !results.ids.length || results.message === "这些资料已收录。" ?
      el("p", { class: "search-note", role: "status" }, results.message) : null)
    : selected ? evidenceDocument(selected, selected.sourceIds.map(id => data.sources.get(id)), {
      phraseId: p.phraseId, enabled: availableEvidence(data, state).has(selected.id), act: ui.act,
    }) : null;
  const panel = el("section", { class: "database", "aria-label": "数据库", "aria-busy": String(ui.loading) },
    loadingRail(ui.loading),
    el("div", { class: "database-tools" },
      data.library ? libraryEntry("数据库", {
        class: "database-name library-database-entry", disabled: ui.loading, "aria-label": "数据库，打开辅助资料库",
      }) : el("span", { class: "database-name" }, "数据库"),
      el("div", { class: "query-text", "aria-label": "选中的检索短语" }, phrase?.text),
      button(["检索", el("span", { class: "magnifier", "aria-hidden": "true" })],
        () => ui.act({ type: "search" }), { class: "search-trigger", disabled: !phrase || ui.loading, "data-focus": "search" })),
    evidencePanel(data, state, ui),
    el("div", { class: "database-page" },
      el("div", { class: selected && !results ? "reading report-reader" : "reading",
        "data-arrival": ui.readerChanged ? "reader" : null,
        "data-scroll": results ? "results" : selected?.id ?? "initial",
        tabindex: selected || results ? "0" : null, "aria-label": "资料阅读区" }, content),
      ui.toast ? el("p", { class: "acquired-note feedback-line feedback-inline", role: "status",
        "data-arrival": ui.newEvidence.size ? "toast" : null }, ui.toast) : null));
  if (data.library) {
    stopLibrary(previous);
    attachLibrary(panel, data, state, ui, previous);
  }
  databaseKeys.set(panel, key);
  return panel;
}

function slots(data, state, ui) {
  const p = state.progress;
  const selected = p.readerView === "detail" && p.selectedEvidenceId;
  const canTapPlace = selected && availableEvidence(data, state).has(selected) && !p.slots.includes(selected);
  return el("div", { class: "proof" },
    el("div", { class: "proof-heading" },
      el("h3", {}, "出示证物"),
      el("div", { class: "proof-guide", id: "verification-guide" },
        el("p", {}, "选择待核验报告中存在问题的表述。"),
        el("p", { class: "drag-proof-guide" }, "将相关证物拖入下方槽位，确认后提交核验。"),
        el("p", { class: "touch-proof-guide" }, "先点证物，再点空槽放入。"))),
    el("p", { class: "visually-hidden", id: "keyboard-evidence" },
      "聚焦证物列表中的一项，按 1、2 或 3 放入相应的空槽。"),
    el("ol", { class: "slots", "aria-label": "证物槽", "aria-describedby": "verification-guide" },
      ...p.slots.map((id, index) => {
        const item = data.evidence.get(id);
        const slotNumber = index + 1;
        return el("li", { class: "slot", "data-slot": slotNumber, "data-filled": String(Boolean(item)),
          "aria-label": item ? "槽位 " + slotNumber + "，证物 " + number(item) + " " + item.title : "槽位 " + slotNumber + "，空",
          ondragover: event => {
            if (id || !event.dataTransfer.types.includes(evidenceMime)) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = "copy";
            event.currentTarget.classList.add("over");
          },
          ondragleave: event => event.currentTarget.classList.remove("over"),
          ondrop: event => {
            if (!event.dataTransfer.types.includes(evidenceMime)) return;
            event.preventDefault();
            event.currentTarget.classList.remove("over");
            ui.act({ type: "put", id: event.dataTransfer.getData(evidenceMime), slot: index });
          },
        },
        el("span", { class: "slot-number", "aria-hidden": "true" }, item ? number(item) : String(slotNumber)),
        item ? button(statusMark("error"), () => ui.act({ type: "remove", slot: index }), {
          class: "remove", "aria-label": "移出槽位 " + slotNumber, "data-focus": "remove-" + index,
        }) : canTapPlace ? button("放入", () => ui.act({ type: "put", id: selected, slot: index }), {
          class: "touch-place", "aria-label": "将选中证物放入槽位 " + slotNumber,
        }) : null);
      })),
    !ui.failedResult && p.feedback && p.feedback.code !== "passed" ?
      el("p", { class: "fail-label", role: "status" }, statusMark("error"), "核验未通过") : null,
    button("核验证据并修订报告", () => ui.act({ type: "verify" }), {
      class: "submit", "data-focus": "verify",
      disabled: !canSubmitVerification(state) || ui.tutorialActive,
    }));
}

function legacyReportBody(report, progress, ui) {
  const checks = new Map(report.checks.map(check => [check.segmentId, check]));
  const passed = new Set(progress.passed.map(item => item.id));
  return el("div", { class: "statements" }, report.segments.map(segment => {
    const check = checks.get(segment.id);
    if (passed.has(check?.id)) return el("p", { class: "statement revised" }, check.replacementText);
    if (progress.mode !== "verification" || !segment.selectable) return el("p", { class: "statement" }, segment.text);
    return button(segment.text, () => ui.act({ type: "segment", id: segment.id }), {
      class: "statement", "aria-pressed": String(progress.selectedSegmentId === segment.id),
      "data-focus": "segment-" + segment.id,
    });
  }));
}

function reportPanel(data, state, ui) {
  const p = state.phase === "check-passed" ? { ...state.progress,
    passed: state.progress.passed.filter(result => result.id !== state.pendingCheckId),
  } : state.progress;
  const report = currentCase(data, state).report;
  const closed = state.phase === "case-closure";
  const documentLayout = closed || Boolean(report.document);
  const title = closed ? "报告已修订" : "待核验";
  return el("section", { class: "report", "aria-label": title },
    el("h2", { class: "panel-title" }, title),
    el("div", { class: documentLayout ? "statement-scroll report-reader" : "statement-scroll", "data-scroll": "report",
      tabindex: closed ? 0 : null, "aria-label": closed ? "修订报告正文" : null },
      documentLayout ? machineDocument(report, p, ui, closed) : legacyReportBody(report, p, ui),
      !ui.failedResult && p.feedback && p.feedback.code !== "passed" ?
        el("p", { class: "report-hint" }, p.feedback.message) : null),
    !closed && p.mode === "verification" ? slots(data, state, ui) : null);
}

function verificationLoading() {
  return [
    el("section", { class: "report verification-loading-report" }, loadingRail(true)),
    el("section", { class: "database verification-loading-database" }, loadingRail(true)),
  ];
}

function summaryContents(data, trace) {
  const summary = trace.closureSummary;
  const section = (title, content) => el("section", { class: "case-summary-section" }, el("h4", {}, title), content);
  if (summary) {
    const paragraphs = value => value.map(text => el("p", {}, text));
    return [
      section("本案发现", paragraphs(summary.findings)),
      section("机制观察", paragraphs(summary.mechanism)),
      section("机制关键词", el("ul", { class: "mechanism-keywords", role: "list" },
        summary.keywords.map(({ label }) => el("li", {}, label)))),
    ];
  }
  return trace.summary.map(line => {
    const credits = line.citeInStory ? [...new Set((line.sourceIds ?? [])
      .map(id => sourceCredit(data.sources.get(id))).filter(Boolean))] : [];
    return el("div", { class: "case-summary-section" }, el("p", {}, line.text),
      credits.length ? el("small", { class: "story-source" }, "来源：", credits.join("／")) : null);
  });
}

function caseSummary(data, state, ui) {
  const chapterCase = currentCase(data, state);
  const panel = el("section", { class: "database case-summary", "aria-labelledby": "case-summary-title" },
    el("header", { class: "titlebar ui-window-head" },
      el("span", { class: "window-mark", "aria-hidden": "true" }),
      el("h2", { id: "case-summary-title" }, data.library ? libraryEntry("TRACE 案件总结", {
        class: "summary-library-entry", "aria-label": "TRACE 案件总结，打开辅助资料库",
      }) : "TRACE 案件总结")),
    el("div", { class: "case-summary-reader report-reader", "data-scroll": "case-summary", tabindex: 0,
      "aria-label": "案件总结正文" },
      el("article", { class: "reading-paper" },
        el("header", { class: "paper-header" }, el("h3", { class: "paper-title" }, chapterCase.title),
          chapterCase.trace.closureSummary?.draft ?
            el("p", { class: "case-summary-draft" }, "开发示例 · 总结文案待定") : null),
        el("div", { class: "case-summary-copy" }, summaryContents(data, chapterCase.trace)))),
    el("footer", { class: "case-summary-actions" },
      button("继续剧情", () => ui.act({ type: "advance" }),
        { class: "small-button ui-button", "data-focus": "continue-story" })));
  if (data.library) attachLibrary(panel, data, state, ui);
  return panel;
}

function modeMetrics(side) {
  const report = side.querySelector(".report");
  const board = side.querySelector(".board");
  const proof = report.querySelector(".proof");
  const reportBox = report.getBoundingClientRect();
  const boardBox = board?.getBoundingClientRect();
  const height = reportBox.height;
  return { height, board, boardHeight: boardBox?.height ?? 0, proofHeight: proof?.getBoundingClientRect().height ?? 0,
    gap: boardBox ? Math.max(0, boardBox.top - reportBox.bottom) : 0,
    proof, proofTop: proof ? proof.getBoundingClientRect().top - reportBox.top : 0 };
}

function animateMode(left, before, after, toVerification, motion) {
  const duration = 400;
  const timing = { duration, easing: "ease-in-out", fill: "both" };
  const track = ({ height, boardHeight }) => `${height}px ${boardHeight}px`;
  const temporary = toVerification ? before.board : before.proof;
  if (temporary) {
    temporary.inert = true;
    temporary.setAttribute("aria-hidden", "true");
    left.append(temporary);
    if (!toVerification) {
      temporary.classList.add("mode-outgoing-proof");
      temporary.style.top = `${before.proofTop}px`;
    }
  }
  left.classList.add("mode-transition");
  const layout = left.animate({ gridTemplateRows: [track(before), track(after)],
    rowGap: [`${before.gap}px`, `${after.gap}px`] }, timing);
  const board = toVerification ? before.board : after.board;
  const fadeBoard = board?.animate(toVerification ? { opacity: [1, 0], translate: ["0 0", "0 9px"] } :
    { opacity: [0, 1], translate: ["0 9px", "0 0"] }, timing);
  const fadeProof = toVerification
    ? after.proof?.animate({ opacity: [0, 0, 1],
      maxHeight: ["0px", "0px", `${after.proofHeight}px`], offset: [0, .35, 1] }, timing)
    : temporary?.animate({ opacity: [1, 0] }, { ...timing, duration: 155 });
  const finish = () => {
    motion.removeEventListener("change", onMotionPreference);
    modeTransitions.delete(left);
    layout.onfinish = layout.oncancel = null;
    [layout, fadeBoard, fadeProof].forEach(animation => animation?.cancel());
    temporary?.remove();
    left.classList.remove("mode-transition");
  };
  const onMotionPreference = event => { if (event.matches) finish(); };
  motion.addEventListener("change", onMotionPreference);
  modeTransitions.set(left, finish);
  layout.onfinish = finish;
  layout.oncancel = finish;
}

export function terminal(data, state, ui, previous) {
  const closed = state.phase === "case-closure";
  const investigating = state.progress.mode === "investigation";
  const view = ui.verifying ? "passed" : closed ? "case-closure" : investigating ? "investigation" : "verification";
  const toolbar = header(data, state, ui);
  const left = ui.verifying ? null : el("div", { class: "case-side" },
    reportPanel(data, state, ui), !closed && investigating ? boardPanel(data, state, ui) : null);
  if (!ui.verifying && previous) {
    const [oldToolbar, workspace] = previous.children;
    const beforeView = previous.dataset.view;
    const switching = ["investigation", "verification"].includes(beforeView) && beforeView !== view &&
      !closed && !ui.motion.matches && typeof left.animate === "function";
    const oldLeft = workspace.firstElementChild;
    const before = switching ? modeMetrics(oldLeft) : null;
    modeTransitions.get(oldLeft)?.();
    previous.dataset.view = view;
    if (closed) previous.dataset.readingSize = ui.readingSize;
    oldToolbar.replaceWith(toolbar);
    oldLeft.replaceWith(left);
    if (switching) animateMode(left, before, modeMetrics(left), !investigating, ui.motion);
    const current = workspace.lastElementChild;
    if (closed) updateLibrary(current, state);
    else {
      const next = database(data, state, ui, current);
      if (next !== current) current.replaceWith(next);
    }
    return previous;
  }
  const right = ui.verifying ? null : closed ? caseSummary(data, state, ui) : database(data, state, ui);
  return el("section", { class: "terminal", "aria-label": "调查终端", "data-view": view,
    "data-reading-size": closed ? ui.readingSize : null },
    toolbar, el("div", { class: "workspace" }, ui.verifying ? verificationLoading() : [left, right]));
}
