import { availableEvidence, currentCase } from "./game.mjs";

const id = number => "T-01-" + String(number).padStart(3, "0");
export const tutorialUnits = [
  { ids: [1, 2], needs: ["initial"],
    copy: "我们的任务是核实左侧报告中的判断。我已整理了初始证物，点击文件查看具体内容。" },
  { ids: [3, 4], needs: ["phrase", "search"],
    copy: "点击证物中高亮的关键词，将它加入搜索框，再点击「检索」查找相关资料。" },
  { ids: [12, 5], needs: ["readNew"],
    copy: "新证物已收录。点击文件查看内容，线索板会根据阅读进度自动更新。" },
  { ids: [13], needs: ["libraryOpen", "libraryClosed"],
    copy: "遇到陌生的概念？点击「数据库」，可以查阅基础知识和已收录的机制档案。" },
  { ids: [6], needs: ["verifying"],
    copy: "调查用于发现证据，核验用于检查报告。点击「核验」，我们来试一下。" },
  { ids: [7], needs: ["segment"],
    copy: "点击报告中你认为存在问题的表述。" },
  { ids: [8, 9], needs: ["put"],
    copy: "将能够支持你判断的证物拖入核验槽。需要时，可以移除或更换证物。" },
  { ids: [10, 14], needs: [],
    copy: "备齐证物后，点击『核验证据并修订报告』，即可提交核验。本次演示无需提交。" },
  { ids: [11, 15, 16], needs: ["menu"],
    copy: "点击左上角的TRACE图标，可以获取提示、进入设置、保存或读取进度。在设置中选择「退出游戏」时，系统会自动保存进度。" },
  { ids: [17], needs: [],
    copy: "接下来，就交给你了，调查员。" },
].map(unit => ({ ...unit, ids: unit.ids.map(id) }));

export const lastTutorialUnit = tutorialUnits.length - 1;
export const submissionTutorialUnit = 7;
export const autoTutorialUnit = lesson => lesson.unit === lesson.furthest && lesson.unit < submissionTutorialUnit;
const legacyUnits = { open: 0, phrase: 1, switch: 4, verify: 5, helpers: 8 };
const flags = new Set(tutorialUnits.flatMap(unit => unit.needs));
const validUnit = index => Number.isInteger(index) && index >= 0 && index <= lastTutorialUnit;
function legacyIndex(step) {
  return Object.hasOwn(legacyUnits, step) ? legacyUnits[step] :
    tutorialUnits.findIndex(unit => unit.ids.includes(step));
}

export function validTutorialSave(record) {
  return typeof record?.done === "boolean" &&
    (record.done || validUnit(record.unit) || legacyIndex(record.step) >= 0);
}

export function tutorialActive(data, state, lesson) {
  return Boolean(lesson && !lesson.done && state?.phase === "investigation" &&
    currentCase(data, state)?.tutorial?.[id(1)]);
}

export function tutorialReady(lesson) {
  return lesson.unit < lesson.furthest || tutorialUnits[lesson.unit].needs.every(flag => lesson.observed[flag]);
}

export function moveTutorial(lesson, direction) {
  if (direction === -1 && lesson.unit > 0) lesson.unit--;
  else if (direction === 1 && lesson.unit < lastTutorialUnit && tutorialReady(lesson)) {
    lesson.unit++;
    lesson.furthest = Math.max(lesson.unit, lesson.furthest);
  } else return false;
  return true;
}

export function restoreTutorial(data, state, saved, completed = false) {
  const unit = validUnit(saved?.unit) ? saved.unit : Math.max(0, legacyIndex(saved?.step));
  const lesson = {
    done: completed || saved?.done === true,
    unit,
    furthest: validUnit(saved?.furthest) ? Math.max(unit, saved.furthest) : unit,
    observed: Object.fromEntries([...flags].filter(key => saved?.observed?.[key] === true).map(key => [key, true])),
    newEvidence: [],
    draft: null,
    scenes: Array.isArray(saved?.scenes) ? saved.scenes.slice(0, tutorialUnits.length) : [],
  };
  if (!tutorialActive(data, state, lesson)) return lesson;
  const chapter = currentCase(data, state);
  const p = state.progress;
  const observed = lesson.observed;
  const extra = state.owned.filter(evidenceId => data.evidence.get(evidenceId)?.caseId === chapter.id &&
    !chapter.initialEvidenceIds.includes(evidenceId));
  if (Array.isArray(saved?.newEvidence)) lesson.newEvidence = [...new Set(saved.newEvidence.filter(evidenceId => extra.includes(evidenceId)))];
  if (!lesson.newEvidence.length && extra.length) lesson.newEvidence = [extra[0]];
  if (p.read.some(evidenceId => chapter.initialEvidenceIds.includes(evidenceId))) observed.initial = true;
  if (p.phraseId || p.results?.ids.length || extra.length) observed.phrase = true;
  if (p.results?.ids.length || extra.length) observed.search = true;
  if (lesson.newEvidence.some(evidenceId => p.read.includes(evidenceId))) observed.readNew = true;
  if (p.mode === "verification") observed.verifying = true;
  if (p.selectedSegmentId) observed.segment = true;
  if (p.slots.some(Boolean)) observed.put = true;
  if (Array.isArray(saved?.draft?.slots) && saved.draft.slots.length === p.slots.length &&
    p.mode === "verification") lesson.draft = saved.draft;
  return lesson;
}

export function recordTutorialScene(lesson, progress, { library, scroll }, replace = false) {
  if (lesson.unit < lesson.furthest || (lesson.scenes[lesson.unit] && !replace)) return false;
  const { mode, hint, selectedEvidenceId, phraseId, readerView, results, selectedSegmentId, slots } = progress;
  lesson.scenes[lesson.unit] = { mode, hint, selectedEvidenceId, phraseId, readerView, results,
    selectedSegmentId, slots, library, scroll };
  return true;
}

export function tutorialReviewScene(data, state, lesson) {
  const index = lesson.unit;
  const chapter = currentCase(data, state);
  const visible = availableEvidence(data, state);
  const initial = chapter.initialEvidenceIds[0];
  const firstNew = lesson.newEvidence.find(id => visible.has(id));
  const firstSearch = chapter.searchRules.find(rule => rule.sourceEvidenceId === initial &&
    rule.resultEvidenceIds.includes(firstNew));
  const saved = lesson.scenes[index];
  const reader = saved?.selectedEvidenceId === null || visible.has(saved?.selectedEvidenceId) ?
    saved.selectedEvidenceId : index === 0 ? null : index < 3 ? initial : firstNew ?? initial;
  const results = Array.isArray(saved?.results?.ids) ? saved.results.ids.filter(id => visible.has(id)) :
    index === 2 ? firstSearch?.resultEvidenceIds.filter(id => visible.has(id)) ?? [] : [];
  const mode = index >= 5 && index <= 7 ? "verification" : "investigation";
  const used = new Set();
  const slots = [0, 1, 2].map(i => {
    const id = saved?.slots?.[i];
    if (mode !== "verification" || !visible.has(id) || used.has(id)) return null;
    used.add(id);
    return id;
  });
  const selectedSegmentId = mode === "verification" && chapter.report.segments
    .some(segment => segment.selectable && segment.id === saved?.selectedSegmentId) ? saved.selectedSegmentId : null;
  const phrase = saved?.phraseId ?? (index === 2 && reader === initial ? firstSearch?.phraseIds[0] : null);
  const hint = saved?.mode === mode && typeof saved.hint === "string" ? saved.hint :
    mode === "investigation" ? chapter.briefing : "选中表述，再将证物拖入槽位。";
  const progress = { ...state.progress, mode, hint, workspace: "search", selectedEvidenceId: reader,
    phraseId: data.evidence.get(reader)?.phrases.some(part => part.id === phrase) ? phrase : null,
    readerView: results.length && (saved?.readerView === "results" || index === 2) ? "results" : "detail",
    results: results.length ? { ids: results, message: "这些资料已收录。" } : null,
    selectedSegmentId, slots, feedback: null };
  const library = index === 3 ? { ...saved?.library, expanded: true } : { expanded: false };
  const scroll = Array.isArray(saved?.scroll) ? saved.scroll.filter(pair => Array.isArray(pair) &&
    typeof pair[0] === "string" && Number.isFinite(pair[1])) : [];
  return { state: { ...state, progress }, library, menu: index === 8, scroll };
}

export function observeTutorial(data, lesson, before, after, action) {
  if (!tutorialActive(data, after, lesson)) return;
  const observed = lesson.observed;
  const previous = before.progress;
  const next = after.progress;
  switch (action.type) {
    case "open":
      if (currentCase(data, after).initialEvidenceIds.includes(action.id)) observed.initial = true;
      if (lesson.newEvidence.includes(action.id)) observed.readNew = true;
      break;
    case "phrase": observed.phrase = true; break;
    case "search": {
      if (next.results?.ids.length) observed.search = true;
      const added = after.owned.filter(evidenceId => !before.owned.includes(evidenceId));
      if (!lesson.newEvidence.length && added.length) lesson.newEvidence = added;
      break;
    }
    case "library-open": observed.libraryOpen = true; break;
    case "library-close":
      if (observed.libraryOpen) observed.libraryClosed = true;
      break;
    case "mode":
      if (next.mode === "verification") observed.verifying = true;
      if (previous.mode === "verification" && next.mode === "investigation") {
        lesson.draft = null;
      }
      break;
    case "segment":
    case "put":
    case "remove":
      lesson.draft ??= { selectedSegmentId: previous.selectedSegmentId, slots: [...previous.slots], feedback: previous.feedback };
      if (action.type === "segment") observed.segment = true;
      if (action.type === "put") observed.put = true;
      break;
    case "trace-open": observed.menu = true; break;
  }
}
