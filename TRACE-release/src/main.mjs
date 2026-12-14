import { loadPack } from "./config.mjs";
import { boardState, canSubmitVerification, caseVerified, createGame, currentCase, currentChapter, storyLines } from "./game.mjs";
import { createSaves, manualSlots } from "./saves.mjs";
import { observeBoard } from "./ui/board.mjs";
import { caseComplete, cinematicScene, stopCinematic, storyRecord, titleScene } from "./ui/cinematic.mjs";
import { noticeWindow, statusMark } from "./ui/components.mjs";
import { button, el } from "./ui/dom.mjs";
import { homeMenu } from "./ui/home.mjs";
import { libraryNavigation, restoreLibraryNavigation } from "./ui/library-panel.mjs";
import { stopMissionComplete } from "./ui/mission-complete.mjs";
import { ending, loadingScreen, restartDialog, settingsAtHome, story, terminalPanel } from "./ui/screens.mjs";
import { stopTerminalMotion, terminal } from "./ui/terminal.mjs";
import { autoTutorialUnit, lastTutorialUnit, moveTutorial, observeTutorial, recordTutorialScene,
  restoreTutorial, submissionTutorialUnit, tutorialActive, tutorialReady, tutorialReviewScene, tutorialUnits } from "./tutorial.mjs";
import { tutorialCoach } from "./ui/tutorial-coach.mjs";

const root = document.getElementById("app");
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const movingLibrary = '[data-library="opening"], [data-library="closing"]';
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
  let closingLayer = false;
  let toast;
  let toastTimer;
  let warning = "";
  let tutorial;
  let reviewGame, parkedScene, sceneToRestore, tutorialFrame;
  let tutorialReturning = false;
  let tutorialDone = safeStorage.get(tutorialKey) === "done";
  const coach = tutorialCoach(direction => actions.navigateTutorial(direction));
  let newEdges = new Set();
  let newNodes = new Set();
  let newEvidence = new Set();
  let readerChanged = false;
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
    return saves.write(id, game.state, playtime(), reviewGame ? { ...tutorial, unit: tutorial.furthest } : tutorial);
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
    cancelAnimationFrame(tutorialFrame);
    reviewGame = parkedScene = sceneToRestore = null;
    tutorialReturning = false;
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
    if (tutorialDone && record?.tutorial?.done === false && record.tutorial.draft &&
      game.state.phase === "investigation" && game.state.progress.mode === "verification") {
      // A save made during practice can be opened after the tutorial has been completed.
      game.dispatch({ type: "mode", mode: game.state.progress.workspace, tutorialDraft: record.tutorial.draft });
      game.dispatch({ type: "mode", mode: "verification" });
    }
    tutorial = restoreTutorial(data, game.state, record?.tutorial, tutorialDone);
    tutorial.unit = tutorial.furthest;
    if (tutorial.unit === submissionTutorialUnit && tutorialActive(data, game.state, tutorial) &&
      game.state.progress.mode !== "verification") {
      game.dispatch({ type: "mode", mode: "verification" });
    }
    if (!tutorial.done && tutorial.unit === 3 && tutorial.observed.libraryOpen && !tutorial.observed.libraryClosed) {
      const scene = tutorial.scenes[3];
      sceneToRestore = { library: { ...scene?.library, expanded: true }, scroll: scene?.scroll ?? [] };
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

  function closeWithMotion(layer, done) {
    if (closingLayer) return;
    if (!layer || reduced.matches || !layer.animate) {
      done();
      return;
    }
    closingLayer = true;
    for (const child of layer.children) child.inert = true;
    const opacity = getComputedStyle(layer).opacity;
    layer.dataset.motionOut = "";
    const fade = layer.animate({ opacity: [opacity, 0] }, { duration: 100, easing: "ease-out", fill: "forwards" });
    const onMotion = event => { if (event.matches) fade.finish(); };
    const finish = () => {
      reduced.removeEventListener("change", onMotion);
      closingLayer = false;
      done();
    };
    reduced.addEventListener("change", onMotion);
    void fade.finished.then(finish, finish);
  }

  function captureScene() {
    return { menu: menuOpen, library: libraryNavigation(root.querySelector(".library-database")),
      scroll: [...root.querySelectorAll("[data-scroll]")].map(node => [node.dataset.scroll, node.scrollTop]) };
  }

  function advanceAfterRender(screen) {
    cancelAnimationFrame(tutorialFrame);
    if (!screen || panel || busy || reviewGame || !tutorialActive(data, game?.state, tutorial) ||
      (!tutorialReturning && !autoTutorialUnit(tutorial)) || !tutorialReady(tutorial)) return;
    const unit = tutorial.unit;
    const check = () => {
      if (panel || busy || reviewGame || tutorial.unit !== unit || !screen.isConnected) return;
      const moving = screen.querySelector(`.mode-transition, ${movingLibrary}`);
      const settling = [...screen.querySelectorAll('[data-arrival="reader"] > *, [data-arrival="evidence"], .just-pinned')]
        .some(node => node.getAnimations?.().some(animation => animation.playState === "running"));
      if (moving || settling) tutorialFrame = requestAnimationFrame(check);
      else if (moveTutorial(tutorial, 1)) {
        tutorialReturning = false;
        autosave();
        paintCoach();
      }
    };
    tutorialFrame = requestAnimationFrame(check);
  }

  function paintCoach() {
    const state = (reviewGame ?? game)?.state;
    const screen = root.firstElementChild;
    if (panel || (busy && busy !== "database") || !tutorialActive(data, state, tutorial)) {
      cancelAnimationFrame(tutorialFrame);
      coach.update(screen, null);
      return;
    }
    if (!reviewGame && !busy && recordTutorialScene(tutorial, state.progress, captureScene())) autosave();
    coach.update(screen, {
      copy: tutorialUnits[tutorial.unit].copy, index: tutorial.unit, total: tutorialUnits.length,
      ready: tutorialReady(tutorial), review: Boolean(reviewGame), automatic: autoTutorialUnit(tutorial),
      explanation: tutorial.unit === submissionTutorialUnit,
      mode: state.progress.mode, phraseSelected: Boolean(state.progress.phraseId),
      initial: currentCase(data, state).initialEvidenceIds[0], newEvidence: tutorial.newEvidence,
      searching: busy === "database",
      locked: Boolean(busy || tutorialReturning || screen.querySelector(movingLibrary)),
    });
    advanceAfterRender(screen);
  }

  function tutorialEvent(type) {
    if (sceneToRestore || !tutorialActive(data, game?.state, tutorial)) return;
    if (!reviewGame) {
      const before = JSON.stringify(tutorial.observed);
      observeTutorial(data, tutorial, game.state, game.state, { type });
      const opened = (type === "library-open" && tutorial.unit === 3) ||
        (type === "trace-open" && tutorial.unit === 8);
      const captured = opened && recordTutorialScene(tutorial, game.state.progress, captureScene(), true);
      if (captured || before !== JSON.stringify(tutorial.observed)) autosave();
    }
    paintCoach();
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
    if (reviewGame) {
      if (reviewGame.dispatch(action)) {
        menuOpen = false;
        readerChanged = action.type === "open" || action.type === "search";
      }
      render(focus);
      return;
    }
    const before = game.state;
    if (action.type === "mode" && action.mode === "search" &&
      tutorialActive(data, before, tutorial) && tutorial.draft) {
      action = { ...action, tutorialDraft: tutorial.draft };
    }
    if (!game.dispatch(action)) {
      render(focus);
      return;
    }
    const after = game.state;
    menuOpen = false;
    observeTutorial(data, tutorial, before, after, action);
    findBoardChanges(before, after);
    readerChanged = action.type === "search" || (action.type === "open" &&
      (before.progress.readerView !== after.progress.readerView ||
        before.progress.selectedEvidenceId !== after.progress.selectedEvidenceId));
    if (action.type === "search") {
      clearToast();
      newEvidence = new Set(after.owned.filter(id => !before.owned.includes(id)));
      const coachedResults = tutorialActive(data, after, tutorial) &&
        tutorial.newEvidence.some(id => newEvidence.has(id));
      if (newEvidence.size && !coachedResults) {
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
    closeWithMotion(root.querySelector(".system-notice-compact[open]"), () => {
      if (game.state.phase === "check-passed") {
        const dismiss = () => dispatch({ type: "dismiss-check-result" });
        if (caseVerified(data, game.state)) dismiss();
        else wait("screen", dismiss);
      } else {
        failedResult = false;
        render("verify");
      }
    });
  }

  function startRound() {
    panel = null;
    wait("screen", () => { activate(); autosave(); render(); });
  }

  function cancelRestart() {
    closeWithMotion(root.querySelector(".system-notice-modal[open]"), () => {
      panel = null;
      render("start");
    });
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
      if (!game || busy || closingLayer || tutorialReturning) return;
      if (action.type === "verify" && tutorialActive(data, game.state, tutorial)) return;
      if (action.type === "verify" && !canSubmitVerification(game.state)) return;
      const focus = action.type === "hint" ? "trace" : undefined;
      if (action.type === "story-next" || action.type === "story-choice") {
        dispatch(action, "story-next");
      } else if (action.type === "search") {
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
      cancelAnimationFrame(tutorialFrame);
      reviewGame = parkedScene = sceneToRestore = null;
      tutorialReturning = false;
      game = null;
      panel = null;
      clearToast();
      warning = "";
      render("start");
    },
    toggleMenu() {
      if (busy) return;
      menuOpen = !menuOpen;
      if (menuOpen) tutorialEvent("trace-open");
      render(menuOpen ? "trace-hint" : "trace");
    },
    navigateTutorial(direction) {
      if (panel || busy || tutorialReturning || root.querySelector(movingLibrary) ||
        !tutorialActive(data, game?.state, tutorial)) return;
      if (direction === -1 || tutorial.unit !== lastTutorialUnit) {
        if (direction === 1 && autoTutorialUnit(tutorial)) return;
        if (direction === 1 && !reviewGame && tutorial.unit === submissionTutorialUnit) {
          tutorialReturning = true;
          if (game.state.progress.mode === "verification") dispatch({ type: "mode", mode: "search" }, "search");
          else paintCoach();
          return;
        }
        if (!moveTutorial(tutorial, direction)) return;
        if (tutorial.unit < tutorial.furthest) {
          if (!reviewGame) parkedScene = captureScene();
          sceneToRestore = tutorialReviewScene(data, game.state, tutorial);
          menuOpen = sceneToRestore.menu;
          reviewGame = createGame(data, sceneToRestore.state, { review: true });
          render();
        } else if (reviewGame) {
          sceneToRestore = parkedScene;
          menuOpen = parkedScene.menu;
          reviewGame = parkedScene = null;
          render();
        } else {
          menuOpen = false;
          autosave();
          render();
        }
        return;
      }
      if (!tutorialReady(tutorial)) return;
      if (game.state.progress.mode === "verification") {
        game.dispatch({ type: "mode", mode: "search", tutorialDraft: tutorial.draft });
        tutorial.draft = null;
      }
      menuOpen = false;
      tutorial.done = true;
      tutorialDone = true;
      safeStorage.set(tutorialKey, "done");
      autosave();
      render("search");
    },
    tutorialEvent,
    readLibrary(kind, id) {
      if (!game || busy || panel || closingLayer) return null;
      if (reviewGame) return reviewGame.state.library;
      if (game.dispatch({ type: "library-read", kind, id })) autosave();
      return game.state.library;
    },
    openPanel(kind) {
      if (busy) return;
      panel = { kind, tab: "sound", notice: null, noticeFocus: null };
      menuOpen = false;
      render(kind === "settings" ? "setting-sound" : kind === "save" ? "save-1" : null);
    },
    closePanel() {
      closeWithMotion(root.querySelector("dialog[open]"), () => {
        const from = panel?.kind;
        panel = null;
        const phase = game?.state.phase;
        render(phase === "case-story" ? "story-" + from : phase === "case-complete" ? "mission-settings" : game ? "trace" : "settings");
      });
    },
    skipStory() {
      if (busy || panel?.kind !== "skip") return;
      closeWithMotion(root.querySelector(".system-notice-modal[open]"), () => {
        panel = null;
        dispatch({ type: "story-skip" }, "story-next");
      });
    },
    settingsTab(tab) {
      panel.tab = tab;
      render("setting-" + tab);
    },
    confirmExit() {
      if (busy || closingLayer || !game || panel?.kind !== "settings" || panel.tab !== "exit") return;
      if (!saveProgress("auto")) {
        panel.exitError = true;
        render("exit-confirm");
        return;
      }
      closeWithMotion(root.querySelector(".system-dialog[open]"), () => {
        busy = "exit";
        panel = null;
        menuOpen = false;
        clearToast();
        bgm?.pause();
        const screen = root.firstElementChild;
        screen.inert = true;
        root.querySelector(".system-dialog[open]")?.remove();
        stopCinematic(screen);
        stopTerminalMotion(screen);
        stopMissionComplete(screen);
        screen.getAnimations?.({ subtree: true }).forEach(animation => animation.pause());
        const returnHome = () => {
          busy = null;
          actions.home();
        };
        if (reduced.matches || !screen.animate) returnHome();
        else void screen.animate({ opacity: [1, 0] }, { duration: 260, easing: "ease-out", fill: "forwards" })
          .finished.then(returnHome, returnHome);
      });
    },
    preference(key, value, refresh = false) {
      preferences[key] = value;
      if (key === "bgm" && bgm) bgm.volume = value / 100;
      safeStorage.set(preferencesKey, JSON.stringify(preferences));
      if (refresh) render("size-" + value);
    },
    dismissNotice() {
      closeWithMotion(root.querySelector(".message-shade"), () => {
        const focus = panel.noticeFocus;
        panel.notice = null;
        render(focus);
      });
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
    const state = (reviewGame ?? game)?.state;
    const phase = state?.phase ?? "menu";
    const focusKey = focusOverride ?? document.activeElement?.dataset.focus;
    const previousDialog = root.querySelector("dialog[open]")?.dataset.dialogKind;
    const loader = root.querySelector(".loading-global:not([data-motion-out])");
    const mountDialog = (dialog, kind) => {
      dialog.dataset.dialogKind = kind;
      if (previousDialog !== kind) dialog.dataset.motionIn = "";
      root.append(dialog);
      dialog.showModal();
    };
    const previousBoard = root.querySelector(".board-scroll");
    if (previousBoard && game === lastGame) boardScroll = [previousBoard.scrollLeft, previousBoard.scrollTop];
    const scrollOffsets = sceneToRestore ? new Map(sceneToRestore.scroll) :
      verificationScroll ?? new Map([...root.querySelectorAll("[data-scroll]")]
      .map(node => [node.dataset.scroll, node.scrollTop]));
    verificationScroll = busy === "result" ? scrollOffsets : null;
    unobserve();

    const shell = !state && panel?.kind === "settings";
    let screen;
    if (!state) {
      home ??= homeMenu(actions, reduced);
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
        caseComplete(data, currentChapter(data, state), state, actions,
          sameGame && lastPhase === "case-story" ? root.firstElementChild : null, reduced);
    }
    else if (["investigation", "check-passed", "case-closure"].includes(phase)) screen = terminal(data, state, {
      ...actions, menuOpen, loading: busy === "database", verifying: busy === "result", failedResult, toast,
      tutorialActive: tutorialActive(data, state, tutorial),
      newNodes, newEdges, newEvidence, readerChanged, motion: reduced,
      readingSize: preferences.size,
    }, ["investigation", "case-closure"].includes(phase) && lastPhase === phase && game === lastGame &&
      root.firstElementChild?.dataset.view !== "passed" ? root.firstElementChild : null);
    else if (["stage-end", "complete"].includes(phase)) screen = ending(data, state, actions.home);
    else screen = story(data, state, actions.act);
    if (screen === root.firstElementChild) {
      while (screen.nextElementSibling) screen.nextElementSibling.remove();
    } else {
      if (state) home?.finishBoot();
      const outgoing = root.firstElementChild;
      stopCinematic(outgoing);
      stopTerminalMotion(outgoing);
      stopMissionComplete(outgoing);
      root.replaceChildren(screen);
    }
    screen.inert = busy === "screen" || busy === "result" || busy === "closure" || busy === "exit";
    if (sceneToRestore) {
      restoreLibraryNavigation(screen.querySelector(".library-database"), sceneToRestore.library);
      sceneToRestore = null;
    }

    let scope = root;
    if (!busy && (failedResult || phase === "check-passed")) {
      const passed = phase === "check-passed";
      scope = noticeWindow({
        title: "核验结果", text: passed ? "核验通过！" : "核验未通过",
        tone: passed ? "success" : "error", close: dismissVerificationResult, modal: true, compact: true,
      });
      mountDialog(scope, "verification-result");
      scope.querySelector("[data-focus='notice-action']").focus();
    } else if (phase === "case-story" && ["record", "skip"].includes(panel?.kind)) {
      scope = panel.kind === "record" ? storyRecord(data, state, actions.closePanel) : noticeWindow({
        title: "跳过剧情", text: "确定跳过当前剧情段吗？", tone: "confirm", confirm: actions.skipStory,
        close: actions.closePanel, modal: true,
      });
      mountDialog(scope, panel.kind);
      scope.querySelector("[data-focus='story-record-content'], [data-focus='notice-action']")?.focus();
    } else if (panel?.kind === "restart" || shell || (state && panel)) {
      scope = panel.kind === "restart" ? restartDialog(startRound, cancelRestart) :
        shell ? settingsAtHome(data, saves, panel, preferences, actions) :
        terminalPanel(data, saves, panel, preferences, actions);
      mountDialog(scope, panel.kind);
    }
    if (busy === "screen") {
      root.append(loader ?? loadingScreen());
    } else if (busy === "result") {
      root.append(el("p", { class: "visually-hidden verification-status", role: "status" }, "核验中"));
    } else if (loader && !reduced.matches && loader.animate) {
      loader.dataset.motionOut = "";
      loader.setAttribute("aria-hidden", "true");
      loader.removeAttribute("role");
      root.append(loader);
      const fade = loader.animate({ opacity: [1, 0] }, { duration: 140, easing: "ease-out", fill: "both" });
      const onMotion = event => { if (event.matches) fade.finish(); };
      const remove = () => {
        reduced.removeEventListener("change", onMotion);
        loader.remove();
      };
      reduced.addEventListener("change", onMotion);
      void fade.finished.then(remove, remove);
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
    home?.setVisible(!state && !panel && !busy);
    unobserve = observeBoard(root);
    paintCoach();
    newEdges = new Set();
    newNodes = new Set();
    newEvidence = new Set();
    readerChanged = false;
  }

  document.addEventListener("click", event => {
    if (menuOpen && !event.target.closest(".trace-anchor, .tutorial-nav")) {
      menuOpen = false;
      root.querySelector(".trace-menu")?.remove();
      const toggle = root.querySelector(".trace-toggle");
      toggle?.setAttribute("aria-expanded", "false");
      toggle?.removeAttribute("aria-controls");
      paintCoach();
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
