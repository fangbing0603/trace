import { moveStory, startStory } from "./story.mjs";
import { markLibraryRead, syncLibrary } from "./library-state.mjs";

export function allows(condition = {}, found) {
  return (condition.allOf ?? []).every(id => found.has(id)) &&
    (!condition.anyOf || condition.anyOf.some(id => found.has(id)));
}

export const currentChapter = (data, state) => data.chapters.get(state.chapterId);
export const currentCase = (data, state) => data.cases.get(currentChapter(data, state)?.caseId);
const requiredDone = (chapterCase, progress) =>
  chapterCase.report.requiredCheckIds.every(id => progress.passed.some(result => result.id === id));

export const caseVerified = (data, state) => requiredDone(currentCase(data, state), state.progress);
export const canSubmitVerification = state => state.phase === "investigation" &&
  state.progress.mode === "verification" && Boolean(state.progress.selectedSegmentId) &&
  state.progress.slots.some(Boolean);

export function availableEvidence(data, state) {
  const chapterCase = currentCase(data, state);
  return new Set(state.owned.filter(id => {
    const item = data.evidence.get(id);
    return item?.caseId === chapterCase.id || chapterCase.importedEvidenceIds?.includes(id);
  }));
}

export function evidenceList(data, state) {
  const chapterCase = currentCase(data, state);
  return state.owned.map(id => data.evidence.get(id)).filter(item =>
    item.caseId === chapterCase.id || (item.carryForward &&
      data.caseOrder.get(item.caseId) < data.caseOrder.get(chapterCase.id)))
    .sort((a, b) => {
      if (a.caseId === b.caseId) return a.displayNumber - b.displayNumber;
      if (a.caseId === chapterCase.id) return -1;
      if (b.caseId === chapterCase.id) return 1;
      return data.caseOrder.get(a.caseId) - data.caseOrder.get(b.caseId);
    });
}

export function boardState(data, state) {
  const graph = currentCase(data, state).graph;
  const available = availableEvidence(data, state);
  const read = new Set(state.progress.read.filter(id => available.has(id)));
  const confirmed = new Set(graph.nodes.filter(node =>
    allows(node.revealWhen, available) && allows(node.readWhen, read)).map(node => node.id));
  return {
    layout: graph.layout,
    nodes: graph.nodes.map(node => {
      if (!confirmed.has(node.id)) return { id: node.id, position: node.position, confirmed: false };
      const variant = node.variants?.find(item => allows(item.readWhen, read));
      return { ...node, description: variant?.description ?? node.description,
        summary: variant?.summary ?? node.summary, confirmed: true };
    }),
    edges: graph.edges.filter(edge => confirmed.has(edge.from) && confirmed.has(edge.to) &&
      allows(edge.revealWhen, available)),
    complete: Boolean(graph.completionHintNodeIds?.every(id => confirmed.has(id))),
  };
}

function queueTrace(data, state, events) {
  const progress = state.progress;
  const available = availableEvidence(data, state);
  let latest;
  for (const script of currentCase(data, state).trace.dialogues) {
    if (progress.fired.includes(script.id) || !allows(script.when, available) ||
      !events.some(({ event, evidenceId, checkId }) => event === script.event &&
        (!script.evidenceId || script.evidenceId === evidenceId) &&
        (!script.checkId || script.checkId === checkId))) continue;
    progress.fired.push(script.id);
    latest = script.lines.at(-1).text;
  }
  if (latest) {
    progress.hint = latest;
    progress.traceQueue = [latest];
  }
}

function collect(state, ids) {
  const added = ids.filter(id => !state.owned.includes(id));
  state.owned.push(...added);
  return added;
}

function showBoardCompletion(data, state) {
  const p = state.progress;
  if (!p.completionHintShown && boardState(data, state).complete) {
    p.completionHintShown = true;
    p.hint = "证物已搜集完毕，可进行核验。";
    p.traceQueue = [p.hint];
  }
}

function enterChapter(data, state, chapter) {
  state.story = null;
  if (chapter?.replacedBy) chapter = data.chapters.get(chapter.replacedBy);
  if (!chapter || chapter.status === "reserved") {
    state.phase = chapter ? "stage-end" : "complete";
    state.pendingChapterId = chapter?.id ?? null;
    return;
  }
  state.chapterId = chapter.id;
  state.phase = chapter.kind === "case" ? "investigation" : chapter.kind;
  state.lineIndex = 0;
  state.pendingCheckId = null;
  if (chapter.kind !== "case") {
    state.progress = null;
    return;
  }
  if (chapter.cinematic?.before) {
    state.phase = "case-title";
    state.progress = null;
    return;
  }
  enterInvestigation(data, state);
}

function enterInvestigation(data, state) {
  state.phase = "investigation";
  state.story = null;
  const chapterCase = currentCase(data, state);
  collect(state, chapterCase.initialEvidenceIds);
  state.progress = {
    mode: "investigation", workspace: "search", read: [], selectedEvidenceId: null,
    phraseId: null, results: null, readerView: "detail",
    selectedSegmentId: null, slots: [null, null, null], passed: [],
    feedback: null, fired: [], traceQueue: [], hintUses: [], hint: null,
    completionHintShown: false,
  };
  queueTrace(data, state, [{ event: "case_entered" }]);
  showBoardCompletion(data, state);
}

export function newGame(data) {
  const state = {
    chapterId: null, phase: "prologue", lineIndex: 0, pendingCheckId: null,
    pendingChapterId: null, owned: [], completed: [], progress: null,
  };
  enterChapter(data, state, data.pack.chapters[0]);
  syncLibrary(data, state);
  return state;
}

function finishChapter(data, state) {
  state.completed.push({ chapterId: state.chapterId, passed: state.progress?.passed ?? [],
    read: state.progress?.read ?? [] });
  const index = data.pack.chapters.findIndex(chapter => chapter.id === state.chapterId);
  enterChapter(data, state, data.pack.chapters[index + 1]);
}

export function storyLines(data, state) {
  if (state.phase === "summary") return currentCase(data, state).trace.summary;
  if (state.phase === "check-story") return currentCase(data, state).report.checks
    .find(check => check.id === state.pendingCheckId).successStory;
  return currentChapter(data, state)?.lines ?? [];
}

function enterClosure(state) {
  state.phase = "case-closure";
  state.pendingCheckId = null;
  state.progress.feedback = null;
  state.lineIndex = 0;
}

function dismissCheckResult(data, state) {
  if (state.phase !== "check-passed") return false;
  if (caseVerified(data, state)) enterClosure(state);
  else {
    state.phase = "check-story";
    state.lineIndex = 0;
  }
  return true;
}

function advanceStory(data, state) {
  if (state.phase === "case-closure") {
    const chapter = currentChapter(data, state);
    if (chapter.cinematic?.after) startStory(state, chapter, "after");
    else finishChapter(data, state);
    return true;
  }
  if (state.phase === "case-title") {
    startStory(state, currentChapter(data, state), "before");
    return true;
  }
  if (state.phase === "case-complete") {
    finishChapter(data, state);
    return true;
  }
  if (!["prologue", "epilogue", "check-story", "summary"].includes(state.phase)) return false;
  if (state.lineIndex + 1 < storyLines(data, state).length) {
    state.lineIndex++;
    return true;
  }
  if (state.phase === "check-story") {
    if (caseVerified(data, state)) enterClosure(state);
    else {
      state.phase = "investigation";
      state.progress.feedback = null;
      state.pendingCheckId = null;
      state.lineIndex = 0;
    }
    return true;
  }
  finishChapter(data, state);
  return true;
}

function search(data, state, review) {
  const p = state.progress;
  const available = availableEvidence(data, state);
  if (!p.phraseId || !available.has(p.selectedEvidenceId)) return false;
  const rules = currentCase(data, state).searchRules.filter(rule =>
    rule.sourceEvidenceId === p.selectedEvidenceId && rule.phraseIds.includes(p.phraseId) &&
    allows(rule.when, available));
  const ids = [...new Set(rules.flatMap(rule => rule.resultEvidenceIds))].filter(id => !review || available.has(id));
  const added = review ? [] : collect(state, ids);
  p.results = {
    ids,
    message: !ids.length ? "暂未找到可用资料。可选择其他短语，或取得新线索后再试。"
      : added.length ? (rules.find(rule => rule.feedback)?.feedback ?? "证物已更新。")
      : "这些资料已收录。",
  };
  p.readerView = "results";
  if (!review) {
    queueTrace(data, state, added.map(evidenceId => ({ event: "evidence_acquired", evidenceId })));
    showBoardCompletion(data, state);
  }
  return true;
}

const verdictMessages = {
  wrong_statement: "该表述无需修改。请重新核实需要修订的内容。",
  locked: "当前核验项的条件还未满足，请继续调查。",
  insufficient: "证物不足，请补齐能支持该项修订的材料。",
  mismatch: "提交的证物组合不匹配，请移出或更换证物。",
  invalid_evidence: "包含无法用于当前核验的证物。",
  passed: "本项核验通过，报告已更新。",
};

function verify(data, state) {
  if (!canSubmitVerification(state)) return false;
  const chapterCase = currentCase(data, state);
  const p = state.progress;
  const submitted = p.slots.filter(Boolean);
  const check = chapterCase.report.checks.find(item => item.segmentId === p.selectedSegmentId);
  const available = availableEvidence(data, state);
  if (p.passed.some(item => item.id === check?.id)) return false;
  const match = check?.acceptedSets.find(group =>
    group.length === submitted.length && group.every(id => submitted.includes(id)));
  let code = "passed";
  if (!check) code = "wrong_statement";
  else if (!allows(check.availableWhen, available)) code = "locked";
  else if (!submitted.every(id => available.has(id))) code = "invalid_evidence";
  else if (!match) code = check.acceptedSets.some(group => submitted.every(id => group.includes(id)))
    ? "insufficient" : "mismatch";
  p.hint = null;
  const missing = code === "insufficient" ? check.insufficientWhenMissing?.find(rule =>
    rule.evidenceIds.some(id => !submitted.includes(id))) : undefined;
  p.feedback = { code, message: missing?.message ?? check?.feedback?.[code] ??
    chapterCase.report.feedback?.[code] ?? verdictMessages[code] };
  if (code !== "passed") return true;

  p.passed.push({ id: check.id, submitted, matched: [...match] });
  state.phase = "check-passed";
  state.pendingCheckId = check.id;
  p.selectedSegmentId = null;
  p.slots = [null, null, null];
  const events = [{ event: "check_passed", checkId: check.id }];
  if (caseVerified(data, state)) events.push({ event: "case_verified" });
  queueTrace(data, state, events);
  return true;
}

function setSlot(data, state, { id, slot }) {
  const p = state.progress;
  if (p.mode !== "verification" || !availableEvidence(data, state).has(id) ||
    p.slots.includes(id)) return false;
  const index = slot ?? p.slots.indexOf(null);
  if (!Number.isInteger(index) || index < 0 || index >= p.slots.length || p.slots[index]) return false;
  p.slots[index] = id;
  p.feedback = null;
  return true;
}

function requestHint(data, state) {
  const available = availableEvidence(data, state);
  const track = currentCase(data, state).trace.hintTracks.find(item =>
    allows(item.when, available) && !(item.until && allows(item.until, available)));
  const p = state.progress;
  if (!track) {
    p.hint = "可回看已收录资料，或进入核验检查当前表述。";
    return true;
  }
  let use = p.hintUses.find(item => item.id === track.id);
  if (!use) {
    use = { id: track.id, count: 0 };
    p.hintUses.push(use);
  }
  p.hint = track.lines[Math.min(use.count, track.lines.length - 1)].text;
  use.count = Math.min(use.count + 1, track.lines.length);
  return true;
}

function applyAction(data, state, action, review) {
  if (action.type === "library-read") return markLibraryRead(state, action);
  if (action.type === "advance") return advanceStory(data, state);
  if (action.type?.startsWith("story-")) {
    const outcome = moveStory(data, state, action);
    if (outcome === "investigation") enterInvestigation(data, state);
    else if (outcome === "case-complete") {
      state.phase = outcome;
      state.story = null;
    }
    return Boolean(outcome);
  }
  if (action.type === "dismiss-check-result") return dismissCheckResult(data, state);
  if (state.phase !== "investigation") return false;
  const p = state.progress;
  const chapterCase = currentCase(data, state);
  switch (action.type) {
    case "mode":
      if (!["search", "board", "verification"].includes(action.mode)) return false;
      if (action.mode === "verification" && p.mode !== "verification") {
        p.hint = "选中表述，再将证物拖入槽位。";
      } else if (action.mode !== "verification" && p.mode === "verification") {
        p.hint = chapterCase.briefing;
        const draft = action.tutorialDraft;
        if (Array.isArray(draft?.slots) && draft.slots.length === p.slots.length) {
          const allowed = availableEvidence(data, state);
          const seen = new Set();
          p.slots = draft.slots.map(id => {
            if (!allowed.has(id) || seen.has(id)) return null;
            seen.add(id);
            return id;
          });
          p.selectedSegmentId = chapterCase.report.segments.some(segment => segment.selectable &&
            segment.id === draft.selectedSegmentId) ? draft.selectedSegmentId : null;
          p.feedback = draft.feedback ?? null;
        }
      }
      p.mode = action.mode === "verification" ? "verification" : "investigation";
      if (p.mode === "investigation") p.workspace = action.mode;
      return true;
    case "open": {
      if (!evidenceList(data, state).some(item => item.id === action.id)) return false;
      if (p.selectedEvidenceId !== action.id) p.phraseId = null;
      p.selectedEvidenceId = action.id;
      p.readerView = "detail";
      if (!review) {
        if (!p.read.includes(action.id)) p.read.push(action.id);
        showBoardCompletion(data, state);
      }
      return true;
    }
    case "phrase":
      if (!availableEvidence(data, state).has(p.selectedEvidenceId) ||
        !data.evidence.get(p.selectedEvidenceId).phrases.some(item => item.id === action.id)) return false;
      p.phraseId = action.id;
      return true;
    case "search": return search(data, state, review);
    case "show-results":
      if (!p.results) return false;
      p.readerView = "results";
      return true;
    case "segment": {
      const segment = chapterCase.report.segments.find(item => item.id === action.id);
      const check = chapterCase.report.checks.find(item => item.segmentId === action.id);
      if (p.mode !== "verification" || !segment?.selectable ||
        p.passed.some(item => item.id === check?.id)) return false;
      p.selectedSegmentId = action.id;
      p.feedback = null;
      return true;
    }
    case "put": return setSlot(data, state, action);
    case "remove":
      if (p.mode !== "verification" || !Number.isInteger(action.slot) || !p.slots[action.slot]) return false;
      p.slots[action.slot] = null;
      p.feedback = null;
      return true;
    case "verify": return verify(data, state);
    case "hint": return requestHint(data, state);
    case "trace-next":
      if (!p.hint && !p.traceQueue.length) return false;
      if (p.hint) p.hint = null;
      else p.traceQueue.shift();
      return true;
    default: return false;
  }
}

// Freeze the rendered snapshot so callers cannot change state outside dispatch.
function freeze(value) {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const item of Object.values(value)) freeze(item);
    Object.freeze(value);
  }
  return value;
}

const reviewActions = new Set(["mode", "open", "phrase", "search", "show-results", "segment", "put", "remove", "hint", "trace-next"]);

export function createGame(data, restored = newGame(data), { review = false } = {}) {
  const initial = structuredClone(restored);
  const chapter = currentChapter(data, initial);
  if (initial.phase === "prologue" && chapter?.replacedBy) {
    enterChapter(data, initial, chapter);
    startStory(initial, currentChapter(data, initial), "before");
  }
  // Older saves reached a separate summary scene after the last check's story.
  if (initial.phase === "summary") enterClosure(initial);
  if (!review) syncLibrary(data, initial);
  let state = freeze(initial);
  return {
    get state() { return state; },
    dispatch(action) {
      if (review && !reviewActions.has(action.type)) return false;
      const draft = structuredClone(state);
      if (!applyAction(data, draft, action, review)) return false;
      if (!review) syncLibrary(data, draft);
      state = freeze(draft);
      return true;
    },
  };
}
