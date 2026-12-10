import { caseVerified, currentCase, currentChapter, evidenceList, storyLines } from "./game.mjs";
import { isCinematic, storyNode } from "./story.mjs";

export const manualSlots = ["1", "2", "3"];
const slotIds = ["auto", ...manualSlots];
const phases = ["investigation", "check-passed", "check-story", "summary", "case-closure",
  "prologue", "epilogue", "stage-end", "complete"];
const tutorialSteps = ["open", "phrase", "switch", "verify"];

function storedStoryNode(data, entry) {
  if (!["before", "after"].includes(entry?.part)) return null;
  return storyNode(data, { chapterId: entry.chapterId, story: entry });
}

function validSnapshot(data, state) {
  const list = (value, check = () => true) => Array.isArray(value) && value.every(check);
  const isText = value => typeof value === "string";
  if (!state || !(phases.includes(state.phase) || isCinematic(state.phase)) || !currentChapter(data, state) ||
    !Number.isInteger(state.lineIndex) || state.lineIndex < 0 ||
    !list(state.owned, id => data.evidence.has(id)) ||
    !list(state.completed, entry => data.chapters.has(entry?.chapterId))) return false;

  const chapterCase = currentCase(data, state);
  const chapter = currentChapter(data, state);
  if (state.storyHistory !== undefined && !list(state.storyHistory, entry => Boolean(storedStoryNode(data, entry)))) {
    return false;
  }
  if (state.storyChoices !== undefined && !list(state.storyChoices, entry =>
    storedStoryNode(data, entry)?.choices?.some(choice => choice.id === entry.choiceId))) {
    return false;
  }
  if (isCinematic(state.phase)) {
    if (!chapterCase || !chapter.cinematic) return false;
    if (state.phase === "case-story" && (!["before", "after"].includes(state.story?.part) || !storyNode(data, state))) return false;
    if (state.phase === "case-title" || state.story?.part === "before") return state.progress === null;
    if (!chapter.cinematic.after) return false;
  }
  if (["investigation", "check-passed", "check-story", "summary", "case-closure"].includes(state.phase) && !chapterCase) {
    return false;
  }
  if (["prologue", "epilogue"].includes(state.phase) && currentChapter(data, state).kind !== state.phase) {
    return false;
  }
  if (["prologue", "epilogue", "check-story", "summary"].includes(state.phase)) {
    if (state.phase === "check-story" && !chapterCase.report.checks
      .some(check => check.id === state.pendingCheckId)) return false;
    if (state.lineIndex >= storyLines(data, state).length) return false;
  }
  if (!chapterCase) return state.progress === null;
  const progress = state.progress;
  if (!progress || !["investigation", "verification"].includes(progress.mode) ||
    !["search", "board"].includes(progress.workspace) ||
    !["detail", "results"].includes(progress.readerView)) return false;

  const visibleIds = new Set(evidenceList(data, state).map(item => item.id));
  const checkIds = new Set(chapterCase.report.checks.map(check => check.id));
  if (!list(progress.read, id => visibleIds.has(id)) || !list(progress.fired, isText) ||
    !list(progress.traceQueue, isText) || !list(progress.hintUses, entry =>
      isText(entry?.id) && Number.isInteger(entry.count) && entry.count >= 0) ||
    !list(progress.passed, entry => checkIds.has(entry?.id)) ||
    !list(progress.slots, id => id === null || visibleIds.has(id)) ||
    progress.slots.length !== 3 || new Set(progress.slots.filter(Boolean)).size !== progress.slots.filter(Boolean).length) {
    return false;
  }
  if (["check-story", "check-passed"].includes(state.phase) &&
    !progress.passed.some(item => item.id === state.pendingCheckId)) return false;
  if (["summary", "case-closure"].includes(state.phase) || isCinematic(state.phase)) {
    if (!caseVerified(data, state)) return false;
  }
  if (state.phase === "case-closure" && (state.pendingCheckId !== null || state.lineIndex !== 0)) return false;
  if (progress.selectedEvidenceId !== null && !visibleIds.has(progress.selectedEvidenceId)) return false;
  return progress.results === null ||
    (list(progress.results.ids, id => visibleIds.has(id)) && isText(progress.results.message));
}

export function createSaves(data, storage) {
  const prefix = `trace:${data.pack.environment}:${data.pack.contentVersion}:`;
  const key = id => prefix + (id === "auto" ? "autoSave" : `manual:${id}`);
  function read(id) {
    if (!slotIds.includes(id)) return null;
    try {
      const record = JSON.parse(storage()?.getItem(key(id)) ?? "null");
      if (record?.saveVersion !== 1 || record.contentVersion !== data.pack.contentVersion ||
        !Number.isFinite(record.savedAt) || !validSnapshot(data, record.state)) return null;
      if (record.tutorial && (!tutorialSteps.includes(record.tutorial.step) || typeof record.tutorial.done !== "boolean")) {
        delete record.tutorial;
      }
      const progress = record.state.progress;
      // Keep the investigation when a report revision has retired a selectable passage.
      if (progress?.selectedSegmentId && !currentCase(data, record.state).report.segments
        .some(segment => segment.selectable && segment.id === progress.selectedSegmentId)) {
        progress.selectedSegmentId = null;
        progress.feedback = null;
      }
      return record;
    } catch {
      return null;
    }
  }
  function write(id, state, playtimeSeconds = 0, tutorial) {
    if (!slotIds.includes(id)) return false;
    try {
      const target = storage();
      if (!target) return false;
      const record = { saveVersion: 1, contentVersion: data.pack.contentVersion,
        savedAt: Date.now(), playtimeSeconds, state, tutorial };
      target.setItem(key(id), JSON.stringify(record));
      return true;
    } catch {
      return false;
    }
  }
  return {
    read,
    write,
    listSlots() {
      return slotIds.map(id => ({ id, kind: id === "auto" ? "auto" : "manual", record: read(id) }));
    },
    latest() {
      return read("auto") ?? manualSlots.map(read).filter(Boolean).sort((a, b) => b.savedAt - a.savedAt)[0] ?? null;
    },
  };
}
