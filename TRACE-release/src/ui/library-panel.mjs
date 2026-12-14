import { archiveSummary } from "../library-state.mjs";
import { loadingRail } from "./components.mjs";
import { button, el } from "./dom.mjs";
import { documentMedia, publicLink } from "./report-documents.mjs";

const panels = new WeakMap();
const svgNS = "http://www.w3.org/2000/svg";
const duration = 390;
const pad = number => String(number).padStart(2, "0");

export function libraryEntry(label, attributes) {
  return button(label, event => panels.get(event.currentTarget.closest(".library-database"))?.open(), {
    ...attributes, "data-focus": "library-open", "aria-controls": "library-layer", "aria-expanded": "false",
  });
}

function imagePlaceholder(locked) {
  const svg = document.createElementNS(svgNS, "svg");
  svg.setAttribute("viewBox", locked ? "0 0 40 38" : "0 0 40 34");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.8");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(svgNS, "path");
  path.setAttribute("d", locked
    ? "M12 17V11a8 8 0 0116 0v6M8 17h24v17H8zM20 24v5"
    : "M4 4h32v26H4zM4 24l10-9 6 5 6-6 10 10");
  const dot = document.createElementNS(svgNS, "circle");
  dot.setAttribute("cx", locked ? "20" : "28");
  dot.setAttribute("cy", locked ? "23" : "11");
  dot.setAttribute("r", locked ? "1.6" : "2");
  svg.append(path, dot);
  return el("div", { class: "image-placeholder" }, svg, locked ? null : "新闻影像待补");
}

function figure(media, locked = false) {
  return el("figure", { class: "library-figure", "data-locked": locked ? "" : null },
    !locked && media ? el("img", { src: media.src, alt: media.alt, width: media.width, height: media.height }) : imagePlaceholder(locked),
    el("figcaption", { "aria-hidden": locked ? "true" : null }, locked ? [] : [
      media ? el("span", {}, media.caption) : null,
      media ? el("span", {}, "来源 · ", publicLink(media.sourceUrl, media.source) ?? media.source) : el("span", {}, "配图及来源待交付"),
    ]));
}

function termPaper(term) {
  return el("article", { class: "reading-paper knowledge-paper" },
    el("header", { class: "paper-header" }, el("h3", { class: "paper-title" }, term.title)),
    documentMedia("knowledge-layout", el("div", { class: "knowledge-copy" },
      term.lead ? el("p", { class: "knowledge-lead" }, term.lead) : null,
      term.paragraphs.length ? el("div", { class: "knowledge-explanation" }, term.paragraphs.map(text => el("p", {}, text))) : null,
      el("p", { class: "term-type" }, "TYPE: " + term.kind)),
    term.media && term.mediaLayout !== "text-only" ? figure(term.media) : null, term.mediaLayout, term.media),
    el("footer", { class: "sources knowledge-sources" }, el("h4", {}, "参考来源"),
      el("ul", {}, term.sources.map(source => el("li", {}, source)))));
}

export function attachLibrary(panel, data, snapshot, ui, previous) {
  const opener = panel.querySelector("[data-focus='library-open']");
  const nativePanes = [...panel.children].filter(node => !node.classList.contains("load-rail"));
  let rail = panel.querySelector(":scope > .load-rail");
  if (!rail) {
    rail = loadingRail(false);
    rail.classList.add("library-summary-rail");
    panel.prepend(rail);
  }
  panel.classList.add("library-database");
  const carried = panels.get(previous)?.navigation();
  let expanded = carried?.expanded ?? false;
  let category = carried?.category ?? "knowledge";
  let activeTerm = carried?.activeTerm ?? null;
  let displayedTerm = null;
  let page = carried?.page ?? 0;
  let libraryState = snapshot.library;
  let signature = JSON.stringify(libraryState);
  let finishMotion;

  const back = button([el("span", { "aria-hidden": "true" }, "‹"), " 收起"], () => toggle(false),
    { class: "library-back ui-button", "data-focus": "library-close" });
  const tab = (id, label) => button(label, () => chooseTab(id), {
    id: "library-tab-" + id, role: "tab", "aria-controls": "library-" + id,
  });
  const knowledgeTab = tab("knowledge", "基础知识");
  const archiveTab = tab("archives", "机制档案");
  const badge = el("small", { class: "term-new", hidden: true }, "! NEW");
  archiveTab.append(badge);
  const directory = el("nav", { class: "term-index", "aria-label": "词条目录" });
  const termReader = el("div", { class: "knowledge-reader report-reader", tabindex: "0", "aria-label": "词条正文" });
  const termCount = el("span");
  const knowledge = el("section", { id: "library-knowledge", class: "knowledge-view", role: "tabpanel",
    "aria-labelledby": knowledgeTab.id }, directory, termReader, el("footer", { class: "knowledge-footer" }, termCount));
  const archiveReader = el("div", { class: "archive-reader", tabindex: "0", "aria-label": "机制档案正文" });
  const previousPage = button("‹", () => turn(-1), { class: "archive-arrow ui-button", "aria-label": "上一张档案" });
  const nextPage = button("›", () => turn(1), { class: "archive-arrow ui-button", "aria-label": "下一张档案" });
  const collection = el("span");
  const pageLabel = el("span", { class: "library-page-number", "aria-live": "polite", "aria-label": "档案页码" });
  const archives = el("section", { id: "library-archives", class: "archive-view", role: "tabpanel",
    "aria-labelledby": archiveTab.id }, previousPage, archiveReader, nextPage,
  el("footer", { class: "archive-footer" }, collection, pageLabel));
  const tabs = el("div", { class: "folder-tabs", role: "tablist", "aria-label": "辅助资料库分类",
    onkeydown: event => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      const target = event.key === "Home" ? "knowledge" : event.key === "End" ? "archives" :
        category === "knowledge" ? "archives" : "knowledge";
      chooseTab(target);
      (target === "knowledge" ? knowledgeTab : archiveTab).focus();
    } }, knowledgeTab, archiveTab);
  const layer = el("section", { id: "library-layer", class: "library-layer", "aria-label": "辅助资料库" },
    el("header", { class: "library-heading" }, back, el("h2", {}, "辅助资料库")),
    el("div", { class: "library-inner" }, tabs, knowledge, archives));
  panel.append(layer);

  function refreshBadge() {
    const unread = libraryState.archivesUnlocked.filter(id => !libraryState.archivesRead.includes(id)).length;
    badge.hidden = !unread;
    archiveTab.setAttribute("aria-label", unread ? `机制档案，${unread} 张新收录` : "机制档案");
  }
  function read(kind, id) {
    libraryState = ui.readLibrary(kind, id) ?? libraryState;
    signature = JSON.stringify(libraryState);
    refreshBadge();
  }
  function renderKnowledge(refocus = false) {
    const byId = new Map(data.library.knowledge.map(item => [item.id, item]));
    const visible = libraryState.termsUnlocked.map(id => byId.get(id));
    const selected = visible.find(item => item.id === activeTerm) ?? visible[0];
    activeTerm = selected?.id;
    const scroll = directory.scrollTop;
    directory.replaceChildren(...visible.map(item => button([el("span", {}, item.title),
      item.unlock.event !== "case_entered" && !libraryState.termsRead.includes(item.id)
        ? el("small", { class: "term-new" }, "! NEW") : null], () => {
      activeTerm = item.id;
      read("term", item.id);
      renderKnowledge(true);
    }, { class: "term-button", "aria-current": item === selected ? "true" : null })));
    directory.scrollTop = scroll;
    if (displayedTerm !== activeTerm) {
      displayedTerm = activeTerm;
      termReader.replaceChildren(selected ? termPaper(selected) : el("p", { class: "library-empty" }, "暂无词条。"));
      termReader.scrollTop = 0;
    }
    termCount.textContent = `已收录 ${pad(visible.length)} 条`;
    if (refocus) directory.querySelector('[aria-current="true"]')?.focus({ preventScroll: true });
  }
  function renderArchive(direction = 0, opened = false) {
    const record = data.library.archives[page];
    if (!record) return;
    const archive = libraryState.archivesUnlocked.includes(record.id) ? archiveSummary(data, record) : null;
    if (archive && opened) read("archive", record.id);
    const sheet = el("article", { class: "archive-sheet", "data-turn": direction && !ui.motion.matches ? "" : null,
      style: direction ? `--turn-x:${direction * 6}px` : null },
    figure(record.media, !archive),
    el("header", { class: "archive-title" }, el("h3", {}, archive?.title ?? "待解锁"),
      el("span", { class: "mission-inline" }, "MISSION " + pad(record.mission)),
      archive ? el("p", {}, archive.caseTitle) : null),
    el("div", { class: "archive-copy" }, archive
      ? archive.summary.mechanism.map(text => el("p", {}, text)) : el("p", {}, "完成对应案件的调查后自动收录。")),
    archive ? el("ul", { class: "archive-keywords", "aria-label": "机制关键词" },
      archive.summary.keywords.map(({ label }) => el("li", {}, label))) : null);
    archiveReader.replaceChildren(sheet);
    archiveReader.scrollTop = 0;
    previousPage.disabled = page === 0;
    nextPage.disabled = page === data.library.archives.length - 1;
    collection.textContent = `已收录 ${libraryState.archivesUnlocked.length}/${data.library.archives.length}`;
    pageLabel.textContent = `${pad(page + 1)} / ${pad(data.library.archives.length)}`;
  }
  function turn(direction) {
    const next = page + direction;
    if (next < 0 || next >= data.library.archives.length) return;
    page = next;
    renderArchive(direction, true);
  }
  function chooseTab(id, opened = true) {
    category = id;
    for (const [key, tabNode, view] of [["knowledge", knowledgeTab, knowledge], ["archives", archiveTab, archives]]) {
      const selected = id === key;
      tabNode.setAttribute("aria-selected", String(selected));
      tabNode.tabIndex = selected ? 0 : -1;
      view.hidden = !selected;
    }
    if (id === "archives" && opened) renderArchive(0, true);
  }

  function settle() {
    panel.dataset.library = expanded ? "open" : "closed";
    opener.setAttribute("aria-expanded", String(expanded));
    layer.inert = !expanded;
    for (const pane of nativePanes) pane.inert = expanded;
  }
  function toggle(value) {
    if (expanded === value || finishMotion || !panel.isConnected) return;
    expanded = value;
    if (value) chooseTab("knowledge");
    if (ui.motion.matches) {
      settle();
      (value ? back : opener).focus({ preventScroll: true });
      ui.tutorialEvent?.(value ? "library-open" : "library-close");
      return;
    }
    layer.inert = true;
    for (const pane of nativePanes) pane.inert = true;
    panel.dataset.library = value ? "opening" : "closing";
    rail.dataset.active = "true";
    const onMotion = event => { if (event.matches) finishMotion?.(); };
    const timer = setTimeout(() => finishMotion?.(), duration);
    finishMotion = (focus = true) => {
      clearTimeout(timer);
      ui.motion.removeEventListener("change", onMotion);
      finishMotion = null;
      rail.dataset.active = "false";
      settle();
      if (focus && panel.isConnected && !document.querySelector("dialog[open]")) {
        (value ? back : opener).focus({ preventScroll: true });
      }
      if (panel.isConnected) ui.tutorialEvent?.(value ? "library-open" : "library-close");
    };
    ui.motion.addEventListener("change", onMotion);
    ui.tutorialEvent?.("library-motion");
  }

  renderKnowledge();
  renderArchive();
  refreshBadge();
  chooseTab(category, false);
  settle();
  panels.set(panel, {
    open: () => toggle(true),
    stop: () => finishMotion?.(false),
    navigation: () => ({ expanded, category, activeTerm, page }),
    restore(navigation) {
      finishMotion?.(false);
      expanded = Boolean(navigation?.expanded);
      activeTerm = navigation?.activeTerm ?? null;
      page = Number.isInteger(navigation?.page) && data.library.archives[navigation.page] ? navigation.page : 0;
      renderKnowledge();
      renderArchive();
      chooseTab(navigation?.category === "archives" ? "archives" : "knowledge", false);
      settle();
    },
    update(next) {
      const key = JSON.stringify(next.library);
      if (key === signature) return;
      const archivesChanged = JSON.stringify([libraryState.archivesUnlocked, libraryState.archivesRead]) !==
        JSON.stringify([next.library.archivesUnlocked, next.library.archivesRead]);
      libraryState = next.library;
      signature = key;
      renderKnowledge();
      if (archivesChanged) renderArchive();
      refreshBadge();
    },
  });
}

export function updateLibrary(panel, snapshot) { panels.get(panel)?.update(snapshot); }
export function stopLibrary(panel) { panels.get(panel)?.stop(); }
export function libraryNavigation(panel) { return panels.get(panel)?.navigation(); }
export function restoreLibraryNavigation(panel, navigation) { panels.get(panel)?.restore(navigation); }
