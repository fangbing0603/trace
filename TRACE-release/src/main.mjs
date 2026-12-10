import { loadPack } from "./config.mjs";
import { boardState, canSubmitVerification, caseVerified, createGame, currentChapter, storyLines } from "./game.mjs";
import { createSaves, manualSlots } from "./saves.mjs";
import { observeBoard } from "./ui/board.mjs";
import { caseComplete, cinematicScene, stopCinematic, storyRecord, titleScene } from "./ui/cinematic.mjs";
import { noticeWindow, statusMark } from "./ui/components.mjs";
import { button, el } from "./ui/dom.mjs";
import { homeMenu } from "./ui/home.mjs";
import { ending, loadingScreen, restartDialog, settingsAtHome, story, terminalPanel } from "./ui/screens.mjs";
import { terminal } from "./ui/terminal.mjs";

const root = document.getElementById("app");
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const preferencesKey = "trace:preferences";
const settingDefaults = { bgm: 45, sfx: 35, language: "简体中文", size: "中" };
const safeStorage = {
  get(key) {
    try { return localStorage.getItem(key); } catch { return null; }
  },
  set(key, value) {
    try { localStorage.setItem(key, value); } catch { /* Preferences are optional when storage is blocked. */ }
  },
};

function readPreferences() {
  let stored;
  try { stored = JSON.parse(safeStorage.get(preferencesKey)); } catch { stored = null; }
  const values = { ...settingDefaults };
  for (const key of ["bgm", "sfx"]) {
    if (Number.isFinite(stored?.[key])) values[key] = Math.min(100, Math.max(0, stored[key]));
  }
  if (["简体中文", "繁體中文", "English"].includes(stored?.language)) values.language = stored.language;
  if (["小", "中", "大"].includes(stored?.size)) values.size = stored.size;
  return values;
}

function startApp(data) {
  const saves = createSaves(data, () => window.localStorage);
  const tutorialKey = data.pack.environment === "test" ? "trace:terminal-tutorial" :
    `trace:${data.pack.environment}:${data.pack.contentVersion}:terminal-tutorial`;
  const preferences = readPreferences();
  let game;
  let home;
  let panel;
  let menuOpen = false;
  let busy;
  let storyInputAfter = 0;
  let failedResult = false;
  let toast;
  let toastTimer;
  let warning = "";
  let tutorial = "open";
  let tutorialDone = safeStorage.get(tutorialKey) === "done";
  let newEdges = new Set();
  let newNodes = new Set();
  let unobserve = () => {};
  let lastPhase;
  let lastGame;
  let restoringStory = false;
  let boardScroll = [0, 0];
  let verificationScroll;
  let basePlaytime = 0;
  let startedAt = 0;
  let clickAudio;
  const bgm = data.pack.audio?.bgm ? new Audio(data.pack.audio.bgm) : null;
  if (bgm) {
    bgm.loop = true;
    bgm.volume = preferences.bgm / 100;
  }

  function playClick() {
    if (bgm?.paused) bgm.play().catch(() => {});
    if (!preferences.sfx || !window.AudioContext) return;
    try {
      clickAudio ??= new AudioContext();
      if (clickAudio.state === "suspended") clickAudio.resume().catch(() => {});
      const oscillator = clickAudio.createOscillator();
      const level = clickAudio.createGain();
      const start = clickAudio.currentTime;
      oscillator.type = "triangle";
      oscillator.frequency.setValueAtTime(330, start);
      level.gain.setValueAtTime(0.055 * preferences.sfx / 100, start);
      level.gain.exponentialRampToValueAtTime(0.0001, start + 0.038);
      oscillator.connect(level).connect(clickAudio.destination);
      oscillator.start(start);
      oscillator.stop(start + 0.042);
    } catch { /* The game can run without device audio. */ }
  }
  root.addEventListener("click", event => {
    if (event.target.closest("button:not(:disabled)")) playClick();
  }, true);

  function playtime() {
    return basePlaytime + Math.floor((performance.now() - startedAt) / 1000);
  }

  function saveProgress(id) {
    return saves.write(id, game.state, playtime(), { step: tutorial, done: tutorialDone });
  }

  function autosave() {
    warning = saveProgress("auto") ? "" : "当前浏览器无法写入自动档。";
  }

  function clearToast() {
    clearTimeout(toastTimer);
    toast = null;
    root.querySelector(".acquired-note")?.remove();
  }

  function activate(record) {
    game = record ? createGame(data, record.state) : createGame(data);
    restoringStory = Boolean(record && game.state.phase === "case-story");
    boardScroll = [0, 0];
    storyInputAfter = 0;
    verificationScroll = null;
    basePlaytime = Number.isFinite(record?.playtimeSeconds) ? Math.max(0, Math.floor(record.playtimeSeconds)) : 0;
    startedAt = performance.now();
    warning = "";
    panel = null;
    menuOpen = false;
    failedResult = false;
    clearToast();
    tutorialDone ||= record?.tutorial?.done === true;
    if (tutorialDone) safeStorage.set(tutorialKey, "done");
    tutorial = record?.tutorial?.step ?? "open";
    if (!record?.tutorial && game.state.progress && game.state.phase === "investigation") {
      const progress = game.state.progress;
      if (progress.results?.ids.length) tutorial = progress.mode === "verification" ? "verify" : "switch";
      else if (progress.read.length) tutorial = "phrase";
    }
  }

  function wait(kind, done, focus) {
    busy = kind;
    render(focus);
    const duration = reduced.matches ? 1 : kind === "screen" ? 410 : 335;
    window.setTimeout(() => {
      busy = null;
      done();
    }, duration);
  }

  function updateTutorial(action, before, after) {
    if (tutorialDone || after.phase !== "investigation") return;
    if (tutorial === "open" && action.type === "open") tutorial = "phrase";
    if (action.type === "search" && after.owned.length > before.owned.length &&
      ["open", "phrase"].includes(tutorial)) tutorial = after.progress.mode === "verification" ? "verify" : "switch";
    if (action.type === "mode" && tutorial === "switch" && after.progress.mode === "verification") tutorial = "verify";
  }

  function findBoardChanges(before, after) {
    newNodes = new Set();
    newEdges = new Set();
    if (before.phase !== "investigation" || after.phase !== "investigation" ||
      after.progress.mode !== "investigation") return;
    const oldBoard = boardState(data, before);
    const board = boardState(data, after);
    for (const node of board.nodes) {
      if (node.confirmed && !oldBoard.nodes.some(old => old.id === node.id && old.confirmed)) newNodes.add(node.id);
    }
    for (const edge of board.edges) {
      if (!oldBoard.edges.some(old => old.id === edge.id)) newEdges.add(edge.id);
    }
  }

  function dispatch(action, focus) {
    const before = game.state;
    if (!game.dispatch(action)) {
      render(focus);
      return;
    }
    const after = game.state;
    menuOpen = false;
    updateTutorial(action, before, after);
    findBoardChanges(before, after);
    if (action.type === "search") {
      clearToast();
      if (after.owned.length > before.owned.length) {
        toast = after.progress.results.message;
        toastTimer = window.setTimeout(clearToast, 2000);
      }
    }
    autosave();
    if (action.type === "story-read") return;
    if (action.type === "verify") {
      failedResult = after.phase !== "check-passed";
      wait("result", () => render("notice-action"));
    } else if (before.phase === "case-story" && after.phase === "investigation") {
      wait("screen", () => render());
    } else if (action.type === "dismiss-check-result" && after.phase === "case-closure" &&
      !reduced.matches && typeof Element.prototype.animate === "function") {
      void playCaseClosure();
    } else render(focus);
  }

  async function playCaseClosure() {
    const previous = root.firstElementChild;
    const animations = [];
    const play = (element, keyframes, timing) => {
      const animation = element.animate(keyframes, { ...timing, fill: "both" });
      animations.push(animation);
      return animation.finished;
    };
    const finishOnReducedMotion = event => {
      if (event.matches) animations.forEach(animation => animation.finish());
    };
    busy = "closure";
    previous.inert = true;
    root.querySelector(".system-notice-compact[open]")?.close();
    reduced.addEventListener("change", finishOnReducedMotion);

    let continuation;
    try {
      await play(previous.querySelector(".workspace"), { opacity: [1, 0] },
        { duration: 150, easing: "ease-out" });
      render();
      const screen = root.firstElementChild;
      continuation = screen.querySelector("[data-focus='continue-story']");
      if (reduced.matches) return;

      const duration = 820;
      const delay = 150;
      // Only the visible area changes. The panels and their scrollports stay at their final sizes.
      const reveal = { clipPath: ["inset(0 -10px 100% -10px)", "inset(0 -10px -10px -10px)"] };
      const easing = "cubic-bezier(.22, .61, .36, 1)";
      await Promise.all([
        play(screen.querySelector(".case-side .report"), reveal, { duration, easing }),
        play(screen.querySelector(".case-summary"), reveal, { duration, easing, delay }),
        play(continuation, { opacity: [0, 1] }, { duration: 200, easing: "ease-out", delay: duration + delay }),
      ]);
    } finally {
      reduced.removeEventListener("change", finishOnReducedMotion);
      animations.forEach(animation => animation.cancel());
      busy = null;
      if (continuation) {
        root.firstElementChild.inert = false;
        continuation.focus({ preventScroll: true });
      } else render("continue-story");
    }
  }

  function dismissVerificationResult() {
    if (busy) return;
    if (game.state.phase === "check-passed") {
      const dismiss = () => dispatch({ type: "dismiss-check-result" });
      if (caseVerified(data, game.state)) dismiss();
      else wait("screen", dismiss);
    } else {
      failedResult = false;
      render("verify");
    }
  }

  function startRound() {
    panel = null;
    wait("screen", () => { activate(); autosave(); render(); });
  }

  function cancelRestart() {
    panel = null;
    render("start");
  }

  const actions = {
    canAdvanceStory(event) {
      const now = performance.now();
      if (busy || panel || event.detail > 1 || now < storyInputAfter) return false;
      storyInputAfter = now + 220;
      return true;
    },
    storyPaused: () => Boolean(busy || panel),
    act(action) {
      if (!game || busy || (action.type === "verify" && !tutorialDone && tutorial === "verify")) return;
      if (action.type === "verify" && !canSubmitVerification(game.state)) return;
      const focus = action.type === "hint" ? "trace" : undefined;
      if (action.type === "story-next" || action.type === "story-choice") {
        dispatch(action, "story-next");
      } else if (action.type === "open" || action.type === "search") {
        const key = document.activeElement?.dataset.focus;
        wait("database", () => dispatch(action, key), key);
      } else if (action.type === "advance") {
        const state = game.state;
        const sceneEnd = state.phase !== "case-title" &&
          (state.phase === "case-closure" || state.lineIndex + 1 >= storyLines(data, state).length);
        if (sceneEnd) wait("screen", () => dispatch(action));
        else dispatch(action, focus);
      } else dispatch(action, focus);
    },
    start() {
      if (busy || panel?.kind === "restart") return;
      if (saves.read("auto")) {
        panel = { kind: "restart" };
        render("notice-action");
      } else startRound();
    },
    resume() {
      if (busy) return;
      const record = saves.read("auto");
      if (record) wait("screen", () => { activate(record); render(); });
      else render("start");
    },
    home() {
      game = null;
      panel = null;
      clearToast();
      warning = "";
      render("start");
    },
    toggleMenu() {
      if (busy) return;
      menuOpen = !menuOpen;
      render(menuOpen ? "trace-hint" : "trace");
    },
    finishTutorial() {
      if (busy) return;
      tutorialDone = true;
      safeStorage.set(tutorialKey, "done");
      autosave();
      render("verification");
    },
    openPanel(kind) {
      if (busy) return;
      panel = { kind, tab: "sound", notice: null, noticeFocus: null };
      menuOpen = false;
      render(kind === "settings" ? "setting-sound" : kind === "save" ? "save-1" : null);
    },
    closePanel() {
      const from = panel?.kind;
      panel = null;
      render(game?.state.phase === "case-story" ? "story-" + from : game ? "trace" : "settings");
    },
    skipStory() {
      if (busy || panel?.kind !== "skip") return;
      panel = null;
      dispatch({ type: "story-skip" }, "story-next");
    },
    settingsTab(tab) {
      panel.tab = tab;
      render("setting-" + tab);
    },
    confirmExit() {
      if (busy || !game || panel?.kind !== "settings" || panel.tab !== "exit") return;
      if (!saveProgress("auto")) {
        panel.exitError = true;
        render("exit-confirm");
        return;
      }
      busy = "exit";
      panel = null;
      menuOpen = false;
      clearToast();
      bgm?.pause();
      const screen = root.firstElementChild;
      screen.inert = true;
      root.querySelector(".system-dialog[open]")?.remove();
      stopCinematic(screen);
      screen.getAnimations?.({ subtree: true }).forEach(animation => animation.pause());
      const returnHome = () => {
        busy = null;
        actions.home();
      };
      if (reduced.matches || !screen.animate) returnHome();
      else void screen.animate({ opacity: [1, 0] }, { duration: 260, easing: "ease-out", fill: "forwards" })
        .finished.then(returnHome, returnHome);
    },
    preference(key, value, refresh = false) {
      preferences[key] = value;
      if (key === "bgm" && bgm) bgm.volume = value / 100;
      safeStorage.set(preferencesKey, JSON.stringify(preferences));
      if (refresh) render("size-" + value);
    },
    dismissNotice() {
      const focus = panel.noticeFocus;
      panel.notice = null;
      render(focus);
    },
    saveSlot(id, confirmed = false) {
      if (busy || !game || !(panel?.kind === "save" || (panel?.kind === "settings" && panel.tab === "saves")) ||
        !manualSlots.includes(id)) return;
      const exists = Boolean(saves.read(id));
      panel.noticeFocus = "save-" + id;
      if (exists && !confirmed) panel.notice = { kind: "confirm", slot: id };
      else {
        panel.notice = { kind: saveProgress(id) ? "updated" : "storage" };
      }
      render("notice-action");
    },
    loadSlot(id) {
      if (busy || !(panel?.kind === "load" || (panel?.kind === "settings" && panel.tab === "saves"))) return;
      const record = saves.read(id);
      if (!record) {
        panel.noticeFocus = (game && panel.kind === "settings" ? "load-" : "save-") + id;
        panel.notice = { kind: "unreadable" };
        render("notice-action");
        return;
      }
      panel = null;
      wait("screen", () => {
        activate(record);
        if (manualSlots.includes(id)) autosave();
        render();
      });
    },
  };

  function render(focusOverride) {
    const state = game?.state;
    const phase = state?.phase ?? "menu";
    const focusKey = focusOverride ?? document.activeElement?.dataset.focus;
    const previousBoard = root.querySelector(".board-scroll");
    if (previousBoard && game === lastGame) boardScroll = [previousBoard.scrollLeft, previousBoard.scrollTop];
    const scrollOffsets = verificationScroll ?? new Map([...root.querySelectorAll("[data-scroll]")]
      .map(node => [node.dataset.scroll, node.scrollTop]));
    verificationScroll = busy === "result" ? scrollOffsets : null;
    unobserve();

    const shell = !state && panel?.kind === "settings";
    let screen;
    if (!state) {
      home ??= homeMenu(actions, !reduced.matches);
      home.resume.disabled = !saves.read("auto");
      screen = home.view;
    }
    else if (phase === "case-title") screen = game === lastGame && phase === lastPhase ? root.firstElementChild :
      titleScene(currentChapter(data, state), actions, reduced.matches);
    else if (phase === "case-story") screen = cinematicScene(data, state, actions, game === lastGame ? root.firstElementChild : null,
      lastPhase !== phase || game !== lastGame, reduced.matches, restoringStory && game !== lastGame);
    else if (phase === "case-complete") {
      const sameGame = game === lastGame;
      screen = sameGame && lastPhase === phase ? root.firstElementChild :
        caseComplete(data, currentChapter(data, state), actions,
          sameGame && lastPhase === "case-story" ? root.firstElementChild : null, reduced.matches);
    }
    else if (["investigation", "check-passed", "case-closure"].includes(phase)) screen = terminal(data, state, {
      ...actions, menuOpen, loading: busy === "database", verifying: busy === "result", failedResult, toast,
      tutorial: tutorialDone ? null : tutorial, newNodes, newEdges, motion: reduced,
      readingSize: preferences.size,
    }, phase === "investigation" && lastPhase === phase && game === lastGame &&
      root.firstElementChild?.dataset.view !== "passed" ? root.firstElementChild : null);
    else if (["stage-end", "complete"].includes(phase)) screen = ending(data, state, actions.home);
    else screen = story(data, state, actions.act);
    if (screen === root.firstElementChild) {
      while (screen.nextElementSibling) screen.nextElementSibling.remove();
    } else {
      if (state) home?.finishBoot();
      root.replaceChildren(screen);
    }
    screen.inert = busy === "screen" || busy === "result" || busy === "closure" || busy === "exit";

    let scope = root;
    if (!busy && (failedResult || phase === "check-passed")) {
      const passed = phase === "check-passed";
      scope = noticeWindow({
        title: "核验结果", text: passed ? "核验通过！" : "核验未通过",
        tone: passed ? "success" : "error", close: dismissVerificationResult, modal: true, compact: true,
      });
      root.append(scope);
      scope.showModal();
      scope.querySelector("[data-focus='notice-action']").focus();
    } else if (phase === "case-story" && ["record", "skip"].includes(panel?.kind)) {
      scope = panel.kind === "record" ? storyRecord(data, state, actions.closePanel) : noticeWindow({
        title: "跳过剧情", text: "确定跳过当前剧情段吗？", tone: "confirm", confirm: actions.skipStory,
        close: actions.closePanel, modal: true,
      });
      root.append(scope);
      scope.showModal();
      scope.querySelector("[data-focus='story-record-content'], [data-focus='notice-action']")?.focus();
    } else if (panel?.kind === "restart" || shell || (state && panel)) {
      scope = panel.kind === "restart" ? restartDialog(startRound, cancelRestart) :
        shell ? settingsAtHome(data, saves, panel, preferences, actions) :
        terminalPanel(data, saves, panel, preferences, actions);
      root.append(scope);
      scope.showModal();
    }
    if (busy === "screen") {
      root.append(loadingScreen());
    } else if (busy === "result") {
      root.append(el("p", { class: "visually-hidden verification-status", role: "status" }, "核验中"));
    }
    if (warning) root.append(el("p", { class: "notice feedback-line feedback-negative", role: "status" },
      statusMark("error"), warning));
    for (const pane of root.querySelectorAll("[data-scroll]")) {
      if (pane.dataset.scroll === "board") pane.scrollTo(...boardScroll);
      else pane.scrollTop = scrollOffsets.get(pane.dataset.scroll) ?? 0;
    }
    if (!screen.inert) {
      const focus = [...scope.querySelectorAll("[data-focus]")]
        .find(node => node.dataset.focus === focusKey && !node.disabled && !node.closest("[inert]"));
      const entering = phase === lastPhase ? null : phase === "investigation"
        ? scope.querySelector("[data-focus='search']") ?? scope.querySelector("[data-focus='trace']")
        : scope.querySelector("[data-focus='story-next'], [data-focus='ending'], [data-focus='continue-story'], [data-focus='case-title'], [data-focus='case-complete']");
      (focus ?? entering ?? scope.querySelector(".system-panel .window-close"))?.focus({ preventScroll: true });
    }
    lastPhase = phase;
    lastGame = game;
    unobserve = observeBoard(root);
    newEdges = new Set();
    newNodes = new Set();
  }

  document.addEventListener("click", event => {
    if (menuOpen && !event.target.closest(".trace-anchor")) {
      menuOpen = false;
      root.querySelector(".trace-menu")?.remove();
      const toggle = root.querySelector(".trace-toggle");
      toggle?.setAttribute("aria-expanded", "false");
      toggle?.removeAttribute("aria-controls");
    }
  });
  document.addEventListener("keydown", event => {
    if (event.key !== "Escape" || busy) return;
    if (menuOpen) actions.toggleMenu();
  });
  render();
}

loadPack().then(startApp).catch(error => {
  console.error(error);
  root.replaceChildren(el("section", { class: "story ending" },
    el("p", { role: "alert" }, "案件资料暂时无法加载，请重新读取。"),
    button("重新读取", () => window.location.reload(), { class: "small-button" })));
});
